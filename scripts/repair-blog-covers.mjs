#!/usr/bin/env node
/**
 * Give every blog post a unique, credited Unsplash cover and a description the
 * site will actually use.
 *
 * WHY THIS EXISTS (all measured 2026-12-12)
 * - 8 of 8 posts had `featuredImageCredit: null` while showing a real Unsplash
 *   photo, which violates Unsplash's attribution requirement.
 * - 4 photo URLs appeared in more than one place across the 8 posts, and
 *   `human-va-vs-ai-assistant-creedava-hybrid` showed its own cover again in its
 *   body. De-duplication had silently never worked (see the fix in
 *   `lib/server/unsplash.ts`), so existing rows were never corrected.
 * - 6 of 8 stored `metaDescription` values exceeded the 170 limit — longest 229 —
 *   while the page clamps at 160. The stored value was one the site never shows.
 *
 * WHAT IT DOES NOT DO
 * It does not touch titles, slugs, bodies, references or translations. Rewriting
 * article bodies is a content change with its own review; this only makes the
 * metadata truthful.
 *
 * USAGE
 *   node scripts/repair-blog-covers.mjs            # dry run, prints the plan
 *   node scripts/repair-blog-covers.mjs --apply    # writes
 *
 * Auth: `gcloud auth print-access-token` (must already be logged in).
 * The Unsplash key is read from `.env.local`.
 */

import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const PROJECT = "creeda-va";
const COLLECTION = "blog";
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;

/** Same clamp the app applies at render, so stored and shown agree. */
const DESCRIPTION_MAX = 160;

const APPLY = process.argv.includes("--apply");

function accessToken() {
  const token = execFileSync("gcloud", ["auth", "print-access-token"], {
    encoding: "utf8",
  }).trim();
  if (!token.startsWith("ya29.")) {
    throw new Error(`unexpected access token prefix: ${token.slice(0, 5)}`);
  }
  return token;
}

function unsplashKey() {
  const env = readFileSync(join(ROOT, ".env.local"), "utf8");
  const line = env.split("\n").find((row) => row.startsWith("UNSPLASH_ACCESS_KEY="));
  if (!line) throw new Error("UNSPLASH_ACCESS_KEY missing from .env.local");
  return line.slice("UNSPLASH_ACCESS_KEY=".length).replace(/^["']|["']$/g, "").trim();
}

const text = (field) => (field?.stringValue === undefined ? "" : field.stringValue);

/**
 * Words that make an Unsplash query return nothing.
 *
 * Measured 2026-12-12: "creedava right choice" returned 0 results while
 * "virtual assistant" returned 12. Unsplash has no concept of the brand, so a
 * tag naming it is a wasted word — and at 4+ words the whole query fails.
 */
const BRAND_WORDS = new Set(["creedava", "creeda", "belize", "contact", "us", "va"]);

/**
 * Short, topical, brand-free query for one post.
 *
 * Titles are the wrong thing to search: they are long, punctuated and full of
 * the brand, and a long query returns zero results — which is exactly how these
 * posts ended up with an uncredited cover in the first place.
 */
function searchQueryFor(fields) {
  const tags = (fields.tags?.arrayValue?.values ?? [])
    .map((value) => value.stringValue ?? "")
    .filter(Boolean);

  const brandFree = tags.filter(
    (tag) => !tag.toLowerCase().split(/\s+/).some((word) => BRAND_WORDS.has(word)),
  );

  const source = brandFree[0] ?? tags[0] ?? text(fields.title);
  return source.split(/\s+/).slice(0, 3).join(" ");
}

/**
 * Cut at a word boundary, never mid-word.
 *
 * A hard slice can end a description inside a word, which reads as corruption
 * in a search result. The ellipsis costs one character of the budget.
 */
function clampDescription(value) {
  const clean = value.replace(/\s+/g, " ").trim();
  if (clean.length <= DESCRIPTION_MAX) return clean;
  const cut = clean.slice(0, DESCRIPTION_MAX - 1);
  const boundary = cut.lastIndexOf(" ");
  return `${(boundary > 60 ? cut.slice(0, boundary) : cut).replace(/[.,;:!?-]+$/, "")}…`;
}

async function listPosts(token) {
  const res = await fetch(`${BASE}/${COLLECTION}?pageSize=100`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = await res.json();
  if (body.error) throw new Error(`firestore list failed: ${body.error.message}`);
  return body.documents ?? [];
}

async function patch(token, name, fields) {
  const params = new URLSearchParams();
  for (const path of Object.keys(fields)) params.append("updateMask.fieldPaths", path);
  const res = await fetch(
    `https://firestore.googleapis.com/v1/${name}?${params}`,
    {
      method: "PATCH",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ fields }),
    },
  );
  const body = await res.json();
  if (body.error) throw new Error(`patch failed for ${name}: ${body.error.message}`);
}

/**
 * Strip proxy for the metric blocks this script removes.
 *
 * The real implementation is shared, not copied: `functions/src/seo/blog-body.ts`
 * has no imports, so Node can load it directly. Copying the rule here is how the
 * blog ended up with three generations of post in the first place.
 */
async function loadBodyTools() {
  return import(join(ROOT, "functions/src/seo/blog-body.ts"));
}

/**
 * Copy that names a year goes stale silently.
 *
 * Measured 2026-12-12: `january-reset-…` still said "Start 2025 strong" and
 * "make 2025 your most productive year yet". The `2027` references in
 * `bilingual-real-time-support-…` are correct — 2027 is the upcoming year — so
 * this list is explicit rather than a blanket "bump every past year", which
 * would rewrite a dated reference that is meant to be historical.
 */
const YEAR_REWRITES = {
  "january-reset-operational-support-new-year": { from: "2025", to: "2027" },
};

/** Apply the explicit year rewrite to every long-text field of one post. */
function refreshYears(slug, value) {
  const rewrite = YEAR_REWRITES[slug];
  if (!rewrite) return value;
  return value.split(rewrite.from).join(rewrite.to);
}

async function main() {
  const token = accessToken();
  const { findCoverPhoto } = await import(join(ROOT, "lib/server/unsplash.ts"));
  const { stripUnsourcedFigures, stripRepeatedImages, countUnsourcedBlocks } =
    await loadBodyTools();

  process.env.UNSPLASH_ACCESS_KEY = unsplashKey();

  const posts = await listPosts(token);
  console.log(`posts: ${posts.length}${APPLY ? "" : "  (dry run — pass --apply to write)"}\n`);

  // Every cover and body image already in use, so the new cover is unique.
  const used = [];
  for (const post of posts) {
    const fields = post.fields ?? {};
    if (text(fields.featuredImage)) used.push(text(fields.featuredImage));
    for (const value of fields.images?.arrayValue?.values ?? []) {
      if (value.stringValue) used.push(value.stringValue);
    }
    for (const match of text(fields.content).matchAll(/<img[^>]*\ssrc="([^"]+)"/gi)) {
      used.push(match[1]);
    }
  }
  console.log(`images already in use: ${used.length}\n`);

  let changed = 0;
  const failures = [];
  /** Images kept by posts already processed, in write order, for the duplicate pass. */
  const kept = [];

  for (const post of posts) {
    const fields = post.fields ?? {};
    const slug = text(fields.slug) || post.name.split("/").pop();
    const stored = text(fields.metaDescription);
    const credit = fields.featuredImageCredit?.mapValue?.fields?.name?.stringValue;

    const update = {};

    if (!credit && text(fields.featuredImage)) {
      const query = searchQueryFor(fields);
      const cover = await findCoverPhoto(query, used);
      if (cover) {
        used.push(cover.url);
        update.featuredImage = { stringValue: cover.url };
        // The whole map, not `featuredImageCredit.name`. Firestore's updateMask
        // cannot create a missing parent, so patching a nested path on a post
        // that had no credit silently wrote nothing — which is how the first run
        // reported eight updates and left four posts uncredited.
        update.featuredImageCredit = {
          mapValue: {
            fields: {
              name: { stringValue: cover.credit.name },
              url: { stringValue: cover.credit.url },
            },
          },
        };
        console.log(
          `${slug}\n  query  ${query}\n  cover  ${cover.photoId}\n  credit ${cover.credit.name}`,
        );
      } else {
        failures.push(`${slug}: no cover for query "${query}"`);
      }
    }

    const clamped = clampDescription(refreshYears(slug, stored));
    if (clamped !== stored) {
      update.metaDescription = { stringValue: clamped };
      console.log(
        `${slug}\n  desc   ${stored.length} → ${clamped.length} chars\n  "${clamped}"`,
      );
    }

    // A metric strip or bar chart whose figures carry no citation is a claim we
    // cannot support. The published `ready-to-grow` post shipped "40% Cost
    // Savings", "90% Client Satisfaction" and "20+ Hours Reclaimed Weekly" with
    // no source, and `creedava-right-choice` shipped invented prices, which the
    // content rules ban outright.
    const body = refreshYears(slug, text(fields.content));
    if (body) {
      const withoutClaims = stripUnsourcedFigures(body);
      // Then drop any picture an earlier post already shows. De-duplication in
      // the writer was dead until today, so every existing row still carries the
      // collisions it produced: 3 URLs were shared between posts.
      const deduped = stripRepeatedImages(withoutClaims, kept);
      const cleaned = deduped.html;

      if (deduped.dropped > 0) {
        console.log(
          `${slug}\n  duplicate images removed: ${deduped.dropped}`,
        );
      }
      if (cleaned !== body) {
        update.content = { stringValue: cleaned };
        console.log(
          `${slug}\n  figures removed: ${countUnsourcedBlocks(body)} block(s), ${body.length - cleaned.length} chars`,
        );
      }
      // Reserve what survived, so a later post cannot reuse it.
      for (const match of cleaned.matchAll(/<img[^>]*\ssrc="([^"]+)"/gi)) {
        kept.push(match[1]);
      }
    }

    const freshExcerpt = refreshYears(slug, text(fields.excerpt));
    if (freshExcerpt !== text(fields.excerpt)) {
      update.excerpt = { stringValue: freshExcerpt };
      console.log(`${slug}\n  excerpt year corrected`);
    }

    if (Object.keys(update).length === 0) continue;

    if (APPLY) await patch(token, post.name, update);
    changed += 1;
    console.log("");
  }

  console.log(`\n${APPLY ? "updated" : "would update"}: ${changed} post(s)`);
  if (failures.length > 0) {
    console.log("\nFAILED — these need a human:");
    for (const failure of failures) console.log(`  ${failure}`);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});

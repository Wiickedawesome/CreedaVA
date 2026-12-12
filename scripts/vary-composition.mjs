#!/usr/bin/env node
/**
 * Give each post its own visual architecture.
 *
 * WHY (measured 2026-12-12)
 * Seven of the eight posts were `img + table + flow + mockup`. Each passed the
 * variety gate — the gate asked only for four kinds, never whether the blog
 * already looked like that — and each read like the same article with different
 * words. The images were genuinely unique (32 distinct across 32 slots); the
 * STRUCTURE was the template.
 *
 * WHAT THIS DOES
 * Converts each post's labelled illustrative figure into the mix assigned below,
 * so no two posts share a signature. Nothing is invented and nothing is deleted:
 * an `mk-mockup` becomes an `mk-bars` or an `mk-stats`, which is the same figures
 * in a different frame, and the label line is kept.
 *
 * NOT TOUCHED: prose, tables, images, references, translations' metadata.
 *
 * WRITE PATTERN
 * Maps are written whole. Patching `translations.es.content` with a dotted body
 * key deleted every Spanish body on 2026-12-12; `translations` is sent as one
 * complete map with all siblings carried over.
 *
 * USAGE
 *   node scripts/vary-composition.mjs            # dry run
 *   node scripts/vary-composition.mjs --apply
 */

import { execFileSync } from "node:child_process";

const PROJECT = "creeda-va";
const APPLY = process.argv.includes("--apply");
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;

/**
 * One distinct mix per post.
 *
 * `keep` leaves the figure as a mockup; `bars` and `stats` re-frame it. Only the
 * FRAME changes — every value and every label is the one already in the post, so
 * nothing is invented, and the `mk-mockup-title` line is carried over verbatim so
 * the illustrative-figure gate still recognises it.
 *
 * Measured before: `mock` in 8 of 8 posts, `bars` in 0 of 8.
 */
const PLAN = {
  "true-cost-diy-admin-bad-math": "stats",
  "creedava-right-choice": "keep",
  "boost-growth-integrate-bi-daily-va-dashboard": "bars",
  "stop-being-busy-start-growing-time-audit": "bars",
  "january-reset-operational-support-new-year": "keep",
  "human-va-vs-ai-assistant-creedava-hybrid": "stats",
  "ready-to-grow-contact-creedava-virtual-assistants-today": "keep",
  "bilingual-real-time-support-client-retention": "bars",
};

function accessToken() {
  return execFileSync("gcloud", ["auth", "print-access-token"], { encoding: "utf8" }).trim();
}

async function listPosts(token) {
  const res = await fetch(`${BASE}/blog?pageSize=100`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = await res.json();
  if (body.error) throw new Error(body.error.message);
  return body.documents ?? [];
}

async function patch(token, name, fields) {
  const params = new URLSearchParams();
  for (const path of Object.keys(fields)) params.append("updateMask.fieldPaths", path);
  const res = await fetch(`https://firestore.googleapis.com/v1/${name}?${params}`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ fields }),
  });
  const out = await res.json();
  if (out.error) throw new Error(out.error.message);
}

/**
 * The post's visual architecture: kinds in reading order, repeats kept.
 *
 * Placement counts. `img,tbl,flow,img,mock` and `img,flow,img,tbl,img,mock` use
 * the same kinds but do not read the same, and a sorted set would call them equal.
 */
const KIND_PATTERNS = [
  ["img", /<img[\s>]/gi],
  ["tbl", /<table[\s>]/gi],
  ["stats", /class="mk-stats"/g],
  ["bars", /class="mk-bars"/g],
  ["flow", /class="mk-flow"/g],
  ["mock", /class="mk-mockup"/g],
];

function signature(html) {
  const found = [];
  for (const [kind, pattern] of KIND_PATTERNS) {
    for (const match of html.matchAll(pattern)) found.push({ kind, at: match.index ?? 0 });
  }
  return found
    .sort((a, b) => a.at - b.at)
    .map((entry) => entry.kind)
    .join(",");
}

/**
 * Rewrite the figure block into the assigned frame.
 *
 * `mk-stat` is `<strong>value</strong><span>label</span>`; `mk-bar` is
 * `<span>label</span><strong>value</strong>`. The order is swapped on purpose —
 * it is the same figure, read as a row instead of a tile.
 */
function convert(html, mode) {
  if (mode === "keep") return html;
  const wrapper = mode === "bars" ? "mk-bars" : "mk-stats";

  return html.replace(/<div class="mk-mockup">[\s\S]*?<\/div>\s*<\/div>/g, (block) => {
    const title = (block.match(/<div class="mk-mockup-title">([^<]*)<\/div>/) || [])[1] ?? "";
    const values = [...block.matchAll(/<strong>([^<]*)<\/strong>\s*<span>([^<]*)<\/span>/g)].map(
      (match) => ({ value: match[1], label: match[2] }),
    );
    if (values.length === 0) return block;

    const items = values
      .map(({ value, label }) =>
        wrapper === "mk-bars"
          ? `<div class="mk-bar"><span>${label}</span><strong>${value}</strong></div>`
          : `<div class="mk-stat"><strong>${value}</strong><span>${label}</span></div>`,
      )
      .join("");

    const heading = title ? `<div class="mk-mockup-title">${title}</div>` : "";
    return `<div class="${wrapper}">${heading}${items}</div>`;
  });
}

async function main() {
  const token = accessToken();
  const posts = await listPosts(token);
  console.log(`posts: ${posts.length}${APPLY ? "" : "  (dry run — pass --apply)"}\n`);

  const rows = [];

  for (const post of posts) {
    const fields = post.fields ?? {};
    const slug = fields.slug?.stringValue ?? post.name.split("/").pop();
    const mode = PLAN[slug] ?? "keep";
    const update = {};

    const en = fields.content?.stringValue ?? "";
    const nextEn = convert(en, mode);
    if (nextEn !== en) update.content = { stringValue: nextEn };

    const esFields = fields.translations?.mapValue?.fields?.es?.mapValue?.fields;
    const es = esFields?.content?.stringValue ?? "";
    const nextEs = convert(es, mode);
    if (nextEs !== es && esFields) {
      update.translations = {
        mapValue: {
          fields: {
            es: { mapValue: { fields: { ...esFields, content: { stringValue: nextEs } } } },
          },
        },
      };
    }

    const before = signature(en);
    const after = signature(nextEn || en);
    rows.push({ slug, before, after, written: nextEn !== en });
    console.log(`${slug.slice(0, 44).padEnd(46)} ${mode.padEnd(5)} ${before}  →  ${after}`);

    if (Object.keys(update).length === 0) continue;
    if (APPLY) await patch(token, post.name, update);
  }

  // Uniqueness of the ordered signature is what this script can guarantee. The
  // kind vocabulary is narrower — three of the four-figure posts share a set — so
  // report that honestly instead of implying eight different libraries.
  const distinct = new Set(rows.map((row) => row.after));
  const shared = rows.filter(
    (row, index) => rows.findIndex((other) => other.after === row.after) !== index,
  );

  const tally = (pick) => {
    const counts = {};
    for (const row of rows) {
      const kinds = new Set(pick(row).split(","));
      for (const kind of kinds) counts[kind] = (counts[kind] ?? 0) + 1;
    }
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .map(([kind, n]) => `${kind}=${n}`)
      .join(" ");
  };

  console.log(`\ndistinct signatures: ${distinct.size} of ${rows.length}`);
  console.log(`kind usage before: ${tally((row) => row.before)}`);
  console.log(`kind usage after:  ${tally((row) => row.after)}`);
  if (shared.length > 0) {
    console.log("still sharing a mix:");
    for (const row of shared) console.log(`  ${row.slug} — ${row.after}`);
  }
  console.log(`\n${APPLY ? "updated" : "would update"}: ${rows.filter((row) => row.written).length} post(s)`);
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});

#!/usr/bin/env node
/**
 * Rewrite stored blog posts to the current article contract.
 *
 * WHY THIS EXISTS
 * The only writer path was brief → new draft, so the 8 posts already published
 * could be repaired around the edges but never brought up to the contract. The
 * owner asked for exactly that rewrite; this runs it.
 *
 * WHAT IT PRESERVES
 * slug (the URL), title (the H1, already indexed), status, author, lang,
 * translations and createdAt. A published post stays published.
 *
 * WHAT IT REPLACES
 * The body, its images, the references, the cover, `metaDescription`, and the
 * prompt stamps. Every generated body goes through the same gates as a new
 * draft: uncited figures stripped, repeated images removed, citations linked.
 *
 * USAGE
 *   node scripts/rewrite-blog-posts.mjs --slug <slug>        # one post
 *   node scripts/rewrite-blog-posts.mjs --all                # every post
 *   node scripts/rewrite-blog-posts.mjs --all --dry-run      # list only
 *
 * Requires GOOGLE_APPLICATION_CREDENTIALS and GEMINI_API_KEY in `.env.local`.
 */

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const PROJECT = "creeda-va";
const BACKUP_DIR = join(ROOT, "docs/dev/backups");

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const value = (name) => {
  const index = args.indexOf(`--${name}`);
  return index === -1 ? null : args[index + 1];
};

/** Read `.env.local` without a dependency, into the real process env. */
function loadEnv() {
  const raw = readFileSync(join(ROOT, ".env.local"), "utf8");
  for (const line of raw.split("\n")) {
    if (!line.includes("=") || line.trim().startsWith("#")) continue;
    const index = line.indexOf("=");
    const key = line.slice(0, index).trim();
    const val = line.slice(index + 1).replace(/^["']|["']$/g, "").trim();
    if (key && !process.env[key]) process.env[key] = val;
  }
}

async function listSlugs() {
  const token = execFileSync("gcloud", ["auth", "print-access-token"], {
    encoding: "utf8",
  }).trim();
  const res = await fetch(
    `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/blog?pageSize=100`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  const body = await res.json();
  if (body.error) throw new Error(body.error.message);
  return (body.documents ?? []).map((doc) => ({
    slug: doc.fields?.slug?.stringValue ?? doc.name.split("/").pop(),
    status: doc.fields?.status?.stringValue ?? "unknown",
    doc,
  }));
}

/** Keep a copy before overwriting: a rewrite is destructive. */
function backup(slug, doc) {
  mkdirSync(BACKUP_DIR, { recursive: true });
  const path = join(BACKUP_DIR, `${slug}.json`);
  writeFileSync(path, JSON.stringify(doc, null, 2));
  return path;
}

async function main() {
  loadEnv();

  if (!process.env.GEMINI_API_KEY) throw new Error("GEMINI_API_KEY missing from .env.local");

  const posts = await listSlugs();
  const only = value("slug");
  const targets = only ? posts.filter((post) => post.slug === only) : posts;
  if (targets.length === 0) throw new Error(`no post matched ${only ?? "(empty list)"}`);

  if (flag("dry-run")) {
    for (const post of targets) console.log(`${post.status.padEnd(9)} ${post.slug}`);
    return;
  }

  // Loaded from the compiled output, not the TypeScript source: `functions/` is
  // a CommonJS project with extensionless imports, which Node's own TS loader
  // cannot resolve. `npm --prefix functions run build` produces `functions/lib`.
  const { createRequire } = await import("node:module");
  const require = createRequire(import.meta.url);
  const { rewriteBlogPost } = require(join(ROOT, "functions/lib/seo/content-writer.js"));

  const results = [];
  for (const post of targets) {
    const path = backup(post.slug, post.doc);
    console.log(`\n=== ${post.slug} (was ${post.status}) ===`);
    console.log(`  backup: ${path}`);

    try {
      const result = await rewriteBlogPost(post.slug);
      results.push(result);
      console.log(
        result.written
          ? `  OK  ${result.words} words, ${result.sections} sections, ${result.images} images, ${result.references} refs`
          : `  SKIPPED  ${result.reason}`,
      );
    } catch (err) {
      results.push({ slug: post.slug, written: false, reason: err.message });
      console.log(`  FAILED  ${err.message}`);
    }
  }

  const ok = results.filter((result) => result.written).length;
  console.log(`\nrewritten: ${ok}/${results.length}`);
  for (const result of results.filter((r) => !r.written)) {
    console.log(`  not written: ${result.slug} — ${result.reason}`);
  }
  if (ok < results.length) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});

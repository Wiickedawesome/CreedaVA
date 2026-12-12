#!/usr/bin/env node
/**
 * Remove the last three invented rates from both languages.
 *
 * These survived the earlier sweep because they are prose, not table cells or
 * mockup values:
 *   - "$15-an-hour work"          an invented outsourcing rate
 *   - "80% as good as yours"      an invented quality threshold
 *   - "typically around 2,000 hours"  a claim stated as if measured
 *
 * The two worked examples are deliberately left alone: "$150/hour" and "if your
 * target is $200,000" are assumptions the reader supplies, which the content
 * rules allow, and `$1,500 … [2]` already carries its citation.
 *
 * WRITE PATTERN
 * Maps are written whole. Patching `translations.es.content` with a dotted body
 * key deleted all 8 Spanish bodies earlier today; `translations` is now sent as
 * one complete map.
 *
 * USAGE
 *   node scripts/fix-rate-claims.mjs            # dry run
 *   node scripts/fix-rate-claims.mjs --apply
 */

import { execFileSync } from "node:child_process";

const PROJECT = "creeda-va";
const APPLY = process.argv.includes("--apply");
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;

/** [find, replace, expected hits per language] */
const EN = [
  ["$15-an-hour work at executive prices", "low-value work at executive prices"],
  ["needs to be 80% as good as yours", "needs to be good enough, not identical"],
  ["typically around 2,000 hours", "the hours you actually work"],
];

const ES = [
  ["trabajos de $15 por hora a precios de ejecutivo", "trabajos de bajo valor a precios de ejecutivo"],
  ["debe ser un 80% tan bueno como el tuyo", "debe ser suficientemente bueno, no idéntico"],
  ["típicamente alrededor de 2,000 horas", "las horas que realmente trabajas"],
];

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

async function main() {
  const token = accessToken();
  const posts = await listPosts(token);
  console.log(`posts: ${posts.length}${APPLY ? "" : "  (dry run — pass --apply)"}\n`);

  let updated = 0;
  for (const post of posts) {
    const fields = post.fields ?? {};
    const slug = fields.slug?.stringValue ?? post.name.split("/").pop();
    const update = {};

    const en = fields.content?.stringValue ?? "";
    let nextEn = en;
    for (const [from, to] of EN) if (nextEn.includes(from)) nextEn = nextEn.split(from).join(to);
    if (nextEn !== en) {
      update.content = { stringValue: nextEn };
      console.log(`${slug}\n  en  rate claim removed`);
    }

    const esFields = fields.translations?.mapValue?.fields?.es?.mapValue?.fields;
    const esContent = esFields?.content?.stringValue ?? "";
    if (esContent) {
      let nextEs = esContent;
      for (const [from, to] of ES) if (nextEs.includes(from)) nextEs = nextEs.split(from).join(to);
      if (nextEs !== esContent) {
        // Whole map, every sibling preserved.
        update.translations = {
          mapValue: {
            fields: {
              es: {
                mapValue: { fields: { ...esFields, content: { stringValue: nextEs } } },
              },
            },
          },
        };
        console.log(`${slug}\n  es  rate claim removed`);
      }
    }

    if (Object.keys(update).length === 0) continue;
    if (APPLY) await patch(token, post.name, update);
    updated += 1;
  }

  console.log(`\n${APPLY ? "updated" : "would update"}: ${updated} post(s)`);
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});

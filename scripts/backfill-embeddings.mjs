#!/usr/bin/env node
/**
 * Backfill semantic embeddings for Creeda's knowledge corpus.
 *
 * WHAT IT DOES
 * Reads every knowledge source the assistant can answer from — curated company
 * pages, blog posts, and live SEO passages — splits each into overlapping
 * chunks, embeds each chunk with `text-embedding-004`, and writes the result to
 * the `ai-embeddings` collection.
 *
 * WHY IT IS A SCRIPT AND NOT A FUNCTION
 * Writing is idempotent and bounded, so it belongs on demand, not on a schedule.
 * Re-running only rewrites chunks whose text changed (the vector is compared),
 * which keeps a 1,000-chunk corpus to a handful of API calls on a normal run.
 *
 * USAGE
 *   node scripts/backfill-embeddings.mjs              # dry run, shows the plan
 *   node scripts/backfill-embeddings.mjs --apply
 *   node scripts/backfill-embeddings.mjs --apply --force   # re-embed everything
 *
 * Requires GEMINI_API_KEY (read from the environment or `.env.local`) and a
 * `gcloud auth print-access-token` for the Firestore writes.
 */

import { execFileSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { chunkId, chunkText, htmlToText } from "../lib/utils/text-chunks.ts";

const PROJECT = "creeda-va";
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
const COLLECTION = "ai-embeddings";
/**
 * Measured 2026-12-12: `text-embedding-004` is retired (404), and the current
 * embedders expose `embedContent` only — not `batchEmbedContents`. So this loops
 * with bounded concurrency instead of batching.
 */
const EMBED_MODEL = "gemini-embedding-001";
const EMBED_URL = `https://generativelanguage.googleapis.com/v1beta/models/${EMBED_MODEL}:embedContent`;
const DIMENSIONS = 768;
const CONCURRENCY = 6;

const APPLY = process.argv.includes("--apply");
const FORCE = process.argv.includes("--force");

// ─── Credentials ─────────────────────────────────────

function geminiKey() {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY;
  if (existsSync(".env.local")) {
    const line = readFileSync(".env.local", "utf8")
      .split("\n")
      .find((entry) => entry.startsWith("GEMINI_API_KEY="));
    if (line) return line.slice("GEMINI_API_KEY=".length).trim().replace(/^["']|["']$/g, "");
  }
  throw new Error("GEMINI_API_KEY not found in the environment or .env.local");
}

function accessToken() {
  return execFileSync("gcloud", ["auth", "print-access-token"], { encoding: "utf8" }).trim();
}

// ─── Corpus ──────────────────────────────────────────

/**
 * The curated passages, inlined deliberately.
 *
 * `lib/firebase/ai-knowledge.ts` is client code that imports Firebase; importing
 * it here would drag the browser SDK into Node. These are the claims the site
 * makes, and they change rarely — if they change, re-run this script.
 */
const STATIC_SOURCES = [
  ["company", "CreedaVA — company overview", "/about",
    "Creeda Virtual Assistants (CreedaVA) is a Belize-based virtual assistant agency founded in 2023. Belize is the only English-speaking country in Central America, and the team is professionally bilingual in English and Spanish. Assistants work Central Time, matching US business hours. Creeda's mission is to connect Belize's skilled workforce with global businesses through dedicated, long-term remote roles."],
  ["services", "CreedaVA — services", "/services",
    "CreedaVA provides twelve services: administrative support, executive assistance, HR and recruiting, legal support, customer service, social media management, data entry and research, bookkeeping, web and digital tasks, real estate support, insurance processing, and workflow optimization. Each engagement is staffed by one dedicated bilingual assistant rather than a shared queue."],
  ["pricing", "CreedaVA — pricing and plans", "/pricing",
    "Creeda does not publish prices: every plan is quoted for the business. Plans are built around monthly hours, commonly 80 or 160 hours, with custom hours available. Every plan includes a dedicated assistant, English and Spanish coverage, documented processes, and support for the client's existing tools (Gmail, Outlook, Google Calendar, Shopify, WooCommerce, Salesforce, HubSpot, Slack, Notion, Asana). There is no employer overhead, no per-minute billing, and one plan produces one invoice. Setup work is quoted in writing and approved before it starts; most clients need none."],
  ["process", "CreedaVA — getting started", "/contact",
    "Getting started takes a free consultation, then matching with an assistant, then onboarding. Most clients are fully onboarded within 5–7 business days. Onboarding documents the client's tools, naming habits, approval rules, and workflows once so they do not need to be explained again. After onboarding the assistant works the client's office hours and provides a short weekly review of what moved and what is waiting on the client."],
  ["commitment", "CreedaVA — commitment, billing, and plan changes", "/faq",
    "An initial one-year commitment is required. After the first year the agreement continues with 30 days' written notice to end. Clients can move up or down between plans as volume changes; hours are set by the plan, not adjusted within it. Payment is accepted by major credit card, bank transfer, or recurring billing."],
  ["bilingual", "CreedaVA — bilingual advantage", "/about",
    "Creeda assistants are fluent in English and Spanish, with no translation layer. This matters for Spanish-language inquiries, bilingual customer support, and documents that need to sound natural rather than translated. Belize is on Central Time year-round, so assistants are online during US business hours."],
  ["industries", "CreedaVA — industries served", "/services",
    "Creeda works with agencies, small businesses, HR teams, insurance agencies, real estate teams, and legal practices. Real estate support covers listing administration, lead follow-up, transaction paperwork, deadline tracking, and portal syndication. Insurance support covers policy processing, certificates, renewals, and compliance dates. Legal support covers intake, document filing, and scheduling."],
  ["ai", "CreedaVA — AI-assisted admin", "/services",
    "Creeda pairs dedicated human assistants with an AI-assisted admin dashboard. The AI helps draft content, summarize records, and surface what needs attention, while a named human assistant remains accountable for the work. Creeda does not use AI auto-replies or phone trees for client support."],
];

// ─── Firestore REST ──────────────────────────────────

const toValue = (value) => {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") {
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  if (Array.isArray(value)) {
    return { arrayValue: { values: value.map(toValue) } };
  }
  const fields = {};
  for (const [key, entry] of Object.entries(value)) fields[key] = toValue(entry);
  return { mapValue: { fields } };
};

async function listCollection(token, collection) {
  const res = await fetch(`${BASE}/${collection}?pageSize=300`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = await res.json();
  if (body.error) throw new Error(`${collection}: ${body.error.message}`);
  return body.documents ?? [];
}

async function writeChunk(token, id, fields) {
  const res = await fetch(`${BASE}/${COLLECTION}/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, toValue(v)])) }),
  });
  const out = await res.json();
  if (out.error) throw new Error(`${id}: ${out.error.message}`);
}

// ─── Embedding ───────────────────────────────────────

async function embedOne(key, text) {
  const res = await fetch(EMBED_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      model: `models/${EMBED_MODEL}`,
      content: { parts: [{ text }] },
      taskType: "RETRIEVAL_DOCUMENT",
      outputDimensionality: DIMENSIONS,
    }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`embed failed (${res.status}): ${detail.slice(0, 300)}`);
  }
  const body = await res.json();
  const vector = body.embedding?.values ?? [];
  if (vector.length !== DIMENSIONS) {
    throw new Error(`unexpected embedding size ${vector.length} (expected ${DIMENSIONS})`);
  }
  return vector;
}

/** Embed every text, preserving order, with bounded concurrency. */
async function embedAll(key, texts) {
  const out = new Array(texts.length).fill(null);
  let next = 0;
  async function worker() {
    while (true) {
      const index = next++;
      if (index >= texts.length) return;
      out[index] = await embedOne(key, texts[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, texts.length) }, () => worker()));
  return out;
}

// ─── Main ────────────────────────────────────────────

async function main() {
  const key = geminiKey();
  const token = accessToken();

  // 1. Build the corpus
  const sources = STATIC_SOURCES.map(([id, title, url, text]) => ({
    id, title, url, kind: "page", text,
  }));

  for (const doc of await listCollection(token, "blog")) {
    const fields = doc.fields ?? {};
    const slug = fields.slug?.stringValue;
    if (!slug) continue;
    const title = fields.title?.stringValue ?? slug;
    // The blog document id, not the slug. `syncBlogEmbeddings` re-embeds by this
    // value, so a chunk written without it can never be refreshed by an edit and
    // never pruned by a delete.
    const postDocId = doc.name.split("/").pop();
    for (const [suffix, html] of [
      ["en", fields.content?.stringValue ?? ""],
      ["es", fields.translations?.mapValue?.fields?.es?.mapValue?.fields?.content?.stringValue ?? ""],
    ]) {
      const text = htmlToText(html);
      if (text.length < 200) continue;
      sources.push({
        id: `post_${slug}_${suffix}`,
        title: suffix === "es" ? `${title} (ES)` : title,
        url: suffix === "es" ? `/es/news/${slug}` : `/news/${slug}`,
        kind: "post",
        lang: suffix,
        postDocId,
        text,
        keywords: Array.isArray(fields.tags?.arrayValue?.values)
          ? fields.tags.arrayValue.values.map((entry) => entry.stringValue).filter(Boolean)
          : undefined,
      });
    }
  }

  // 2. Chunk
  const chunks = [];
  for (const source of sources) {
    chunkText(source.text).forEach((text, index) => {
      chunks.push({ ...source, chunkIndex: index, chunkText: text, id: chunkId(source.id, index) });
    });
  }

  console.log(`sources: ${sources.length}   chunks: ${chunks.length}   ${APPLY ? "" : "(dry run — pass --apply)"}\n`);

  // 3. Skip unchanged
  const existing = new Map();
  for (const doc of await listCollection(token, COLLECTION)) {
    const fields = doc.fields ?? {};
    existing.set(doc.name.split("/").pop(), fields.text?.stringValue ?? "");
  }

  const pending = FORCE
    ? chunks
    : chunks.filter((chunk) => existing.get(chunk.id) !== chunk.chunkText);

  console.log(`unchanged: ${chunks.length - pending.length}   to embed: ${pending.length}\n`);

  if (pending.length === 0) {
    console.log("Already up to date.");
    return;
  }

  if (!APPLY) {
    for (const chunk of pending.slice(0, 8)) {
      console.log(`  would embed  ${chunk.id.padEnd(56)} ${chunk.chunkText.length} chars`);
    }
    if (pending.length > 8) console.log(`  … and ${pending.length - 8} more`);
    return;
  }

  // 4. Embed + write
  const vectors = await embedAll(key, pending.map((chunk) => chunk.chunkText));
  let written = 0;

  for (let index = 0; index < pending.length; index++) {
    const chunk = pending[index];
    await writeChunk(token, chunk.id, {
      sourceId: chunk.id,
      // Present on post chunks only. `syncBlogEmbeddings` finds and prunes by
      // this value, so a post chunk written without it can never be refreshed.
      ...(chunk.postDocId ? { postDocId: chunk.postDocId } : {}),
      ...(chunk.lang ? { lang: chunk.lang } : {}),
      title: chunk.title,
      url: chunk.url,
      kind: chunk.kind,
      text: chunk.chunkText,
      keywords: chunk.keywords ?? [],
      chunkIndex: chunk.chunkIndex,
      model: EMBED_MODEL,
      dimensions: vectors[index].length,
      vector: vectors[index],
      updatedAt: new Date().toISOString(),
    });
    written++;
    if (written % 25 === 0 || written === pending.length) {
      process.stdout.write(`\rembedded ${written}/${pending.length}`);
    }
  }

  console.log(`\n\nDone. ${written} chunks written to ${COLLECTION}.`);
}

main().catch((err) => {
  console.error("\n" + err.message);
  process.exitCode = 1;
});

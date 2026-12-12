#!/usr/bin/env node
/**
 * Fill the two remaining content gaps on the blog: FAQ blocks and Spanish.
 *
 * WHY
 * The article rules ask for `<details>`/`<summary>` FAQ blocks, and CreedaVA is
 * a bilingual agency — but 5 of 8 posts had no FAQ and 7 of 8 were English-only
 * when this was written. Both are content the site promises and did not have.
 *
 * GROUNDING RULE
 * The model may only answer from the article body it is given. A FAQ answer that
 * introduces a new number or claim would re-create the fabricated-statistics
 * problem that was just removed, so figures are forbidden and anything the body
 * does not say is not asked.
 *
 * USAGE
 *   node scripts/fill-blog-faq-and-spanish.mjs            # dry run
 *   node scripts/fill-blog-faq-and-spanish.mjs --apply
 *   node scripts/fill-blog-faq-and-spanish.mjs --only faq
 *   node scripts/fill-blog-faq-and-spanish.mjs --only es
 */

import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const { GoogleGenerativeAI } = require(join(ROOT, "functions/node_modules/@google/generative-ai"));

const PROJECT = "creeda-va";
const APPLY = process.argv.includes("--apply");
const onlyIndex = process.argv.indexOf("--only");
const ONLY = onlyIndex === -1 ? "both" : process.argv[onlyIndex + 1];

function loadEnv() {
  for (const line of readFileSync(join(ROOT, ".env.local"), "utf8").split("\n")) {
    if (!line.includes("=") || line.trim().startsWith("#")) continue;
    const index = line.indexOf("=");
    const key = line.slice(0, index).trim();
    if (key && !process.env[key]) {
      process.env[key] = line.slice(index + 1).replace(/^["']|["']$/g, "").trim();
    }
  }
}

const model = () =>
  new GoogleGenerativeAI(process.env.GEMINI_API_KEY).getGenerativeModel({
    model: "gemini-2.5-flash",
    generationConfig: {
      maxOutputTokens: 32768,
      temperature: 0.4,
      thinkingConfig: { thinkingBudget: 0 },
    },
  });

/** The plain text of a body, so the model reasons over prose rather than markup. */
function textOf(html) {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|h2|h3|li|blockquote)>/gi, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/[ \t]+/g, " ")
    .trim();
}

function parseJson(raw) {
  const cleaned = raw.replace(/```(?:json)?\s*/g, "").replace(/```\s*$/g, "").trim();
  return JSON.parse(cleaned);
}

async function buildFaq(post) {
  const body = textOf(post.content);
  const prompt = `You are writing the FAQ section of a published article for CreedaVA, a bilingual virtual assistant agency in Belize.

ARTICLE TITLE: ${post.title}

ARTICLE TEXT:
${body.slice(0, 12000)}

Write 3 questions a reader of THIS article would still have, and answer each
using ONLY facts stated in the text above.

HARD RULES
- Every answer must be true of the article. If the text does not say it, do not write it.
- No numbers, percentages, prices, statistics or timeframes that are not in the text.
- No claims about CreedaVA clients, results or guarantees.
- Questions must be the kind a person types into a search box.
- Each answer is one or two sentences, plain prose, no lists.

Return ONLY JSON: {"faq":[{"q":"...","a":"..."}]}`;

  const result = await model().generateContent(prompt);
  const parsed = parseJson(result.response.text());
  const items = (parsed.faq ?? []).filter((item) => item?.q && item?.a).slice(0, 3);
  if (items.length === 0) throw new Error("no FAQ returned");

  const html = [
    "<h2>Frequently asked questions</h2>",
    ...items.map(
      (item) =>
        `<details><summary>${item.q}</summary><p>${item.a}</p></details>`,
    ),
  ].join("\n");

  return { html, items };
}

/**
 * Translate the body and the metadata in two calls.
 *
 * Asking for the whole body inside a JSON envelope failed repeatedly: an
 * article is full of `"` inside attributes, and the model does not escape them,
 * so the envelope came back unparseable (measured: "Expected ',' or '}' after
 * property value" at the second post). Markup goes back as raw text; the four
 * short strings go back as JSON where the risk is trivial.
 */
async function buildSpanish(post) {
  const bodyPrompt = `Translate this article body into Spanish for a business audience in Latin America.

Rules:
- Natural Spanish, not literal. Keep the tone calm and professional.
- Do NOT change any tag, attribute, class name, href, src or URL. Translate only the human-readable text.
- Keep every number exactly as written.
- Return ONLY the translated HTML. No explanation, no code fences, no JSON.

HTML:
${post.content}`;

  const metaPrompt = `Translate these three fields into Spanish for a business audience in Latin America.
Keep the description under 160 characters. Return ONLY JSON:
{"title":"...","excerpt":"...","metaDescription":"..."}

title: ${post.title}
excerpt: ${post.excerpt}
metaDescription: ${post.metaDescription}`;

  const [bodyResult, metaResult] = await Promise.all([
    model().generateContent(bodyPrompt),
    model().generateContent(metaPrompt),
  ]);

  const content = bodyResult.response
    .text()
    .replace(/```(?:html|json)?\s*/g, "")
    .replace(/```\s*$/g, "")
    .trim();

  if (content.length < 500) throw new Error("translation too short");
  if (!/<h2[\s>]/i.test(content)) throw new Error("translation lost the section headings");

  const meta = parseJson(metaResult.response.text());

  return {
    title: String(meta.title ?? "").trim(),
    excerpt: String(meta.excerpt ?? "").trim(),
    metaDescription: String(meta.metaDescription ?? "").slice(0, 160).trim(),
    content,
    lang: "es",
  };
}

function token() {
  return execFileSync("gcloud", ["auth", "print-access-token"], { encoding: "utf8" }).trim();
}

async function patch(auth, name, fields, mask) {
  const params = new URLSearchParams();
  for (const field of mask) params.append("updateMask.fieldPaths", field);
  const res = await fetch(`https://firestore.googleapis.com/v1/${name}?${params}`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${auth}`, "Content-Type": "application/json" },
    body: JSON.stringify({ fields }),
  });
  const body = await res.json();
  if (body.error) throw new Error(body.error.message);
}

async function main() {
  loadEnv();
  if (!process.env.GEMINI_API_KEY) throw new Error("GEMINI_API_KEY missing");
  const auth = token();

  const res = await fetch(
    `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/blog?pageSize=100`,
    { headers: { Authorization: `Bearer ${auth}` } },
  );
  const data = await res.json();
  if (data.error) throw new Error(data.error.message);

  for (const doc of data.documents ?? []) {
    const fields = doc.fields ?? {};
    const slug = fields.slug?.stringValue;
    const post = {
      title: fields.title?.stringValue ?? "",
      excerpt: fields.excerpt?.stringValue ?? "",
      metaDescription: fields.metaDescription?.stringValue ?? "",
      content: fields.content?.stringValue ?? "",
    };
    console.log(`\n=== ${slug}`);

    if (ONLY !== "es") {
      const hasFaq = /<details/.test(post.content);
      if (hasFaq) {
        console.log("  faq: already present");
      } else {
        const faq = await buildFaq(post);
        console.log(`  faq: ${faq.items.length} questions`);
        faq.items.forEach((item) => console.log(`    ? ${item.q}`));
        if (APPLY) {
          await patch(
            auth,
            doc.name,
            { content: { stringValue: `${post.content}\n${faq.html}` } },
            ["content"],
          );
        }
      }
    }

    if (ONLY !== "faq") {
      const translations = fields.translations?.mapValue?.fields ?? {};
      if (translations.es) {
        console.log("  es: already present");
      } else {
        const es = await buildSpanish(post);
        console.log(`  es: ${es.content.length} chars, title "${es.title.slice(0, 50)}"`);
        if (APPLY) {
          await patch(
            auth,
            doc.name,
            { translations: { mapValue: { fields: { es: { mapValue: { fields: {
              title: { stringValue: es.title },
              excerpt: { stringValue: es.excerpt },
              metaDescription: { stringValue: es.metaDescription },
              content: { stringValue: es.content },
              lang: { stringValue: es.lang },
            } } } } } } },
            ["translations"],
          );
        }
      }
    }
  }

  console.log(`\n${APPLY ? "written" : "dry run — pass --apply to write"}`);
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});

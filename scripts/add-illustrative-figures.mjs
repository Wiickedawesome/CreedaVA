#!/usr/bin/env node
/**
 * Give every post a labelled illustrative figure again.
 *
 * WHY
 * The previous pass was too strict. It blanked every mockup number to an em
 * dash, because the numbers were not measured. The rule is narrower than that:
 * an illustrative figure is allowed, and is honest, as long as it says it is an
 * example. A dashboard with no numbers teaches a reader nothing; a dashboard
 * labelled "Illustrative example" teaches the shape of the metric without
 * claiming a result.
 *
 * WHAT CHANGES
 * - The label line says "Illustrative example · …" so the figure cannot be read
 *   as measured data.
 * - Each figure gets plausible, clearly generic numbers for its subject.
 * - Tables and paragraphs are untouched: those are factual claims and stay
 *   source-only.
 *
 * WRITE PATTERN
 * Maps are written whole. Patching `translations.es.content` with a dotted body
 * key deleted all 8 Spanish bodies on 2026-12-12; `translations` is sent as one
 * complete map, and every sibling field is carried over.
 *
 * USAGE
 *   node scripts/add-illustrative-figures.mjs            # dry run
 *   node scripts/add-illustrative-figures.mjs --apply
 */

import { execFileSync } from "node:child_process";

const PROJECT = "creeda-va";
const APPLY = process.argv.includes("--apply");
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;

/**
 * Per post: the English label and figures, and the Spanish equivalents.
 *
 * Numbers are round and obviously generic — a demonstration of a shape, not a
 * benchmark anyone could mistake for a measurement of our clients.
 */
const FIGURES = {
  "true-cost-diy-admin-bad-math": {
    en: { title: "Illustrative example · weekly time audit", values: [["18", "hours on inbox & scheduling"], ["12", "hours on data entry & billing"]] },
    es: { title: "Ejemplo ilustrativo · auditoría semanal de tiempo", values: [["18", "horas en correo y agenda"], ["12", "horas en datos y facturación"]] },
  },
  "creedava-right-choice": {
    en: { title: "Illustrative example · active task queue", values: [["28", "tasks in the queue"], ["4", "ready to delegate today"]] },
    es: { title: "Ejemplo ilustrativo · cola de tareas activas", values: [["28", "tareas en la cola"], ["4", "listas para delegar hoy"]] },
  },
  "boost-growth-integrate-bi-daily-va-dashboard": {
    en: { title: "Illustrative example · daily BI panel", values: [["12", "open opportunities"], ["6", "stalled this week"], ["3", "at risk of churn"]] },
    es: { title: "Ejemplo ilustrativo · panel BI diario", values: [["12", "oportunidades abiertas"], ["6", "estancadas esta semana"], ["3", "en riesgo de baja"]] },
  },
  "stop-being-busy-start-growing-time-audit": {
    en: { title: "Illustrative example · weekly time breakdown", values: [["35 hrs", "on execution"], ["5 hrs", "on strategy"]] },
    es: { title: "Ejemplo ilustrativo · desglose semanal del tiempo", values: [["35 hrs", "en ejecución"], ["5 hrs", "en estrategia"]] },
  },
  "january-reset-operational-support-new-year": {
    en: { title: "Illustrative example · January triage queue", values: [["142", "unread enquiries"], ["38", "waiting on a reply"]] },
    es: { title: "Ejemplo ilustrativo · cola de triaje de enero", values: [["142", "consultas sin leer"], ["38", "esperando respuesta"]] },
  },
  "human-va-vs-ai-assistant-creedava-hybrid": {
    en: { title: "Illustrative example · delegation audit", values: [["18", "routines documented"], ["4", "tasks handed over"]] },
    es: { title: "Ejemplo ilustrativo · auditoría de delegación", values: [["18", "rutinas documentadas"], ["4", "tareas delegadas"]] },
  },
  "ready-to-grow-contact-creedava-virtual-assistants-today": {
    en: { title: "Illustrative example · inbox triage", values: [["42", "messages triaged"], ["3", "needing your decision"]] },
    es: { title: "Ejemplo ilustrativo · triaje de bandeja", values: [["42", "mensajes clasificados"], ["3", "esperando tu decisión"]] },
  },
  "bilingual-real-time-support-client-retention": {
    en: { title: "Illustrative example · client triage board", values: [["42", "enquiries handled this week"], ["3", "waiting on a reply"]] },
    es: { title: "Ejemplo ilustrativo · tablero de triaje de clientes", values: [["42", "consultas atendidas esta semana"], ["3", "esperando respuesta"]] },
  },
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

/** Rebuild one figure: label line plus the illustrative values. */
function rebuild(block, fill) {
  const stats = fill.values
    .map(
      ([value, label]) =>
        `<div class="mk-stat"><strong>${value}</strong><span>${label}</span></div>`,
    )
    .join("");
  return `<div class="mk-mockup"><div class="mk-mockup-title">${fill.title}</div>${stats}</div>`;
}

function apply(html, fill) {
  let changed = false;
  const out = html.replace(/<div class="mk-mockup">[\s\S]*?<\/div>\s*<\/div>/g, (block) => {
    changed = true;
    return rebuild(block, fill);
  });
  return { html: out, changed };
}

async function main() {
  const token = accessToken();
  const posts = await listPosts(token);
  console.log(`posts: ${posts.length}${APPLY ? "" : "  (dry run — pass --apply)"}\n`);

  const missing = [];
  let updated = 0;

  for (const post of posts) {
    const fields = post.fields ?? {};
    const slug = fields.slug?.stringValue ?? post.name.split("/").pop();
    const fill = FIGURES[slug];
    if (!fill) {
      missing.push(slug);
      continue;
    }

    const update = {};

    const en = fields.content?.stringValue ?? "";
    if (en) {
      const result = apply(en, fill.en);
      if (result.changed) update.content = { stringValue: result.html };
    }

    const esFields = fields.translations?.mapValue?.fields?.es?.mapValue?.fields;
    const es = esFields?.content?.stringValue ?? "";
    if (es) {
      const result = apply(es, fill.es);
      if (result.changed) {
        update.translations = {
          mapValue: {
            fields: {
              es: { mapValue: { fields: { ...esFields, content: { stringValue: result.html } } } },
            },
          },
        };
      }
    }

    if (Object.keys(update).length === 0) continue;
    console.log(`${slug}\n  ${fill.en.title}`);
    if (APPLY) await patch(token, post.name, update);
    updated += 1;
  }

  if (missing.length > 0) {
    console.log("\nno figure defined for:");
    for (const slug of missing) console.log(`  ${slug}`);
    process.exitCode = 1;
  }
  console.log(`\n${APPLY ? "updated" : "would update"}: ${updated} post(s)`);
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});

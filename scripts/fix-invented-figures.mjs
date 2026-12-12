#!/usr/bin/env node
/**
 * Remove invented figures from published blog bodies, in both languages.
 *
 * WHY THIS EXISTS (measured 2026-12-12)
 * Every one of the 8 posts shipped a `mk-mockup` panel filled with invented
 * operating data presented as a real dashboard — "CreedaVA Operations · Daily BI
 * Panel" with `$4,250` pipeline velocity and `98.4%` SLA compliance, "142
 * unresolved holiday tickets", "18 routines documented". None of it was
 * measured and none of it carried a citation. The content rules forbid exactly
 * this: a number in a mockup is a claim like any other, and a mockup is only
 * allowed to be "a real frame around the reader's own numbers".
 *
 * A few table cells had the same problem, including claims about CreedaVA's own
 * results ("Saves 15+ weekly hours") and about competitors ("2–6 hours" latency).
 *
 * WHAT IS DELIBERATELY NOT TOUCHED
 * - "Structured 7-day ramp" / "Fase de adaptación ... 7 días" — the documented
 *   5–7 day onboarding window is a fact this business can prove.
 * - "Week 1 … Week 4" / "Semana 1 … 4" — sequence labels, not measurements.
 * - The `stop-being-busy` cost table — it is arithmetic from an assumption the
 *   article states in the paragraph above it ("your time is worth approximately
 *   $100 per hour"), so 12 hours x $100 = $1,200 is a worked example, not data.
 *
 * THE FIX
 * Each mockup keeps its shape (so the post keeps four kinds of visual) but its
 * numbers become an em dash and its title says whose numbers they are. A
 * template is honest; a fake dashboard is not.
 *
 * USAGE
 *   node scripts/fix-invented-figures.mjs            # dry run
 *   node scripts/fix-invented-figures.mjs --apply
 */

import { execFileSync } from "node:child_process";

const PROJECT = "creeda-va";
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
const APPLY = process.argv.includes("--apply");
const PLACEHOLDER = "—";

/** Reframed mockup titles, so a template cannot be read as a measurement. */
const MOCKUP_TITLES = {
  "true-cost-diy-admin-bad-math": {
    en: "Weekly time audit · your hours",
    es: "Auditoría de tiempo semanal · tus horas",
  },
  "creedava-right-choice": {
    en: "Active tasks · your queue",
    es: "Tareas activas · tu cola",
  },
  "boost-growth-integrate-bi-daily-va-dashboard": {
    // The original claimed this was CreedaVA's own operations panel.
    en: "Daily BI panel · metrics to track",
    es: "Panel BI diario · métricas a seguir",
  },
  "stop-being-busy-start-growing-time-audit": {
    en: "Weekly time breakdown · your hours",
    es: "Desglose del tiempo semanal · tus horas",
  },
  "january-reset-operational-support-new-year": {
    en: "January inbox · your queue",
    es: "Bandeja de enero · tu cola",
  },
  "human-va-vs-ai-assistant-creedava-hybrid": {
    en: "Delegation audit · your count",
    es: "Auditoría de delegación · tu cuenta",
  },
  "ready-to-grow-contact-creedava-virtual-assistants-today": {
    en: "Inbox triage · your queue",
    es: "Triaje de bandeja · tu cola",
  },
  "bilingual-real-time-support-client-retention": {
    en: "Client triage · metrics to track",
    es: "Triaje de clientes · métricas a seguir",
  },
};

/**
 * Exact cell/paragraph replacements. Keyed by text that must be found.
 *
 * A replacement that does not match is reported rather than ignored: silently
 * skipping one would leave a fabricated figure live, which is the failure this
 * script exists to end.
 */
const REPLACEMENTS = [
  // --- invented cost claims about the market -----------------------------
  ["Opportunity cost of 30+ admin hours", "Opportunity cost of owner admin time"],
  ["$3,500+ plus benefits &amp; taxes", "Salary plus benefits and taxes"],
  ["Costo de oportunidad de más de 30 horas administrativas", "Costo de oportunidad del tiempo del dueño"],
  ["$3,500+ más beneficios e impuestos", "Salario más beneficios e impuestos"],
  // --- invented claims about CreedaVA's own results ----------------------
  ["Saves 15+ weekly hours for executive leadership", "Frees executive hours for revenue work"],
  ["Ahorra más de 15 horas semanales al liderazgo ejecutivo", "Libera horas ejecutivas para tareas de ingresos"],
  // --- invented latency claims about competitors and us ------------------
  ["<td>2–6 hours</td>", "<td>Depends on their other duties</td>"],
  ["<td>12–24 hours</td>", "<td>Depends on time-zone overlap</td>"],
  ["<td>Under 5 minutes</td>", "<td>Live during business hours</td>"],
  ["<td>2–6 horas</td>", "<td>Depende de sus otras tareas</td>"],
  ["<td>12–24 horas</td>", "<td>Depende de la zona horaria</td>"],
  ["<td>Menos de 5 minutos</td>", "<td>En vivo en horario laboral</td>"],
  // --- an unsourced outsourcing rate, in a paragraph that is otherwise
  //     honest arithmetic from a stated $100/hr assumption -----------------
  ["for $15 to $25 per hour", "for a fraction of that rate"],
  ["por $15 a $25 por hora", "por una fracción de esa tarifa"],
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

/** Blank every invented number inside a mockup and reframe its title. */
function cleanMockups(html, title) {
  let changed = 0;
  const out = html.replace(
    /<div class="mk-mockup">[\s\S]*?<\/div>\s*<\/div>/g,
    (block) => {
      if (!/<strong>[\d$]/.test(block)) return block;
      changed += 1;
      return block
        .replace(/<strong>[^<]*<\/strong>/g, `<strong>${PLACEHOLDER}</strong>`)
        .replace(
          /(<div class="mk-mockup-title">)[^<]*(<\/div>)/,
          `$1${title}$2`,
        );
    },
  );
  return { html: out, changed };
}

async function main() {
  const token = accessToken();
  const posts = await listPosts(token);
  console.log(`posts: ${posts.length}${APPLY ? "" : "  (dry run — pass --apply)"}\n`);

  let updated = 0;
  const misses = [];

  for (const post of posts) {
    const fields = post.fields ?? {};
    const slug = fields.slug?.stringValue ?? post.name.split("/").pop();
    const titles = MOCKUP_TITLES[slug];
    const update = {};

    // English body.
    const en = fields.content?.stringValue ?? "";
    if (en) {
      let next = en;
      for (const [from, to] of REPLACEMENTS) {
        if (next.includes(from)) next = next.split(from).join(to);
      }
      const mocked = cleanMockups(next, titles?.en ?? "Your numbers to track");
      next = mocked.html;
      if (next !== en) {
        update.content = { stringValue: next };
        console.log(`${slug}\n  en  mockups ${mocked.changed}, ${en.length - next.length} chars removed`);
      }
    }

    // Spanish translation has the same fabrications.
    const esFields = fields.translations?.mapValue?.fields?.es?.mapValue?.fields;
    const es = esFields?.content?.stringValue ?? "";
    if (es) {
      let next = es;
      for (const [from, to] of REPLACEMENTS) {
        if (next.includes(from)) next = next.split(from).join(to);
      }
      const mocked = cleanMockups(next, titles?.es ?? "Tus números a seguir");
      next = mocked.html;
      if (next !== es) {
        update["translations.es.content"] = { stringValue: next };
        console.log(`  es  mockups ${mocked.changed}, ${es.length - next.length} chars removed`);
      }
    }

    if (Object.keys(update).length === 0) continue;
    if (APPLY) await patch(token, post.name, update);
    updated += 1;
  }

  // Report any replacement that matched nothing in EITHER language — it means a
  // string in this file is stale, and a stale string is an unfixed figure.
  // Checking only the English bodies reported genuine Spanish matches as misses.
  const all = posts
    .map((p) => {
      const es = p.fields?.translations?.mapValue?.fields?.es?.mapValue?.fields?.content?.stringValue ?? "";
      return `${p.fields?.content?.stringValue ?? ""}\n${es}`;
    })
    .join("\n");
  for (const [from] of REPLACEMENTS) {
    if (!all.includes(from)) misses.push(from);
  }

  console.log(`\n${APPLY ? "updated" : "would update"}: ${updated} post(s)`);
  if (misses.length > 0) {
    console.log("\nnot found (already fixed or wording differs):");
    for (const miss of misses) console.log(`  ${JSON.stringify(miss)}`);
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});

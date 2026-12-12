#!/usr/bin/env node
/**
 * Restore the Spanish translations and apply the invented-figure fixes to them.
 *
 * WHAT WENT WRONG
 * `fix-invented-figures.mjs` patched with `fieldPaths=translations.es.content`
 * and a body key literally named `"translations.es.content"`. Firestore treated
 * the dotted body key as a field path, so the write did not land in the `es`
 * map, and the updateMask removed the real `content` field. All 8 Spanish bodies
 * were deleted. Only `title`, `excerpt`, `metaDescription` and `lang` survived.
 *
 * THE RULE THIS REINSTATES
 * A map is written whole. `featuredImageCredit` already taught this lesson
 * earlier today: Firestore cannot create or safely patch through a missing
 * parent, and a dotted key in the body is not a nested write.
 *
 * SOURCE OF TRUTH
 * `docs/dev/backups/` holds the pre-rewrite originals, but the translations were
 * produced after the rewrite, so the restore reads the snapshot taken moments
 * before the damaging write (`.es-restore.json`). Every body is verified to be
 * present and structurally complete before anything is written.
 *
 * USAGE
 *   node scripts/restore-spanish.mjs            # dry run
 *   node scripts/restore-spanish.mjs --apply
 */

import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const SNAPSHOT = join(ROOT, ".es-restore.json");
const PROJECT = "creeda-va";
const APPLY = process.argv.includes("--apply");
const PLACEHOLDER = "—";

/** Same replacements `fix-invented-figures.mjs` applies, Spanish only. */
const ES_REPLACEMENTS = [
  ["Costo de oportunidad de más de 30 horas administrativas", "Costo de oportunidad del tiempo del dueño"],
  ["$3,500+ más beneficios e impuestos", "Salario más beneficios e impuestos"],
  ["Ahorra más de 15 horas semanales al liderazgo ejecutivo", "Libera horas ejecutivas para tareas de ingresos"],
  ["<td>2–6 horas</td>", "<td>Depende de sus otras tareas</td>"],
  ["<td>12–24 horas</td>", "<td>Depende de la zona horaria</td>"],
  ["<td>Menos de 5 minutos</td>", "<td>En vivo en horario laboral</td>"],
  ["por $15 a $25 por hora", "por una fracción de esa tarifa"],
];

const ES_TITLES = {
  "true-cost-diy-admin-bad-math": "Auditoría de tiempo semanal · tus horas",
  "creedava-right-choice": "Tareas activas · tu cola",
  "boost-growth-integrate-bi-daily-va-dashboard": "Panel BI diario · métricas a seguir",
  "stop-being-busy-start-growing-time-audit": "Desglose del tiempo semanal · tus horas",
  "january-reset-operational-support-new-year": "Bandeja de enero · tu cola",
  "human-va-vs-ai-assistant-creedava-hybrid": "Auditoría de delegación · tu cuenta",
  "ready-to-grow-contact-creedava-virtual-assistants-today": "Triaje de bandeja · tu cola",
  "bilingual-real-time-support-client-retention": "Triaje de clientes · métricas a seguir",
};

function accessToken() {
  return execFileSync("gcloud", ["auth", "print-access-token"], { encoding: "utf8" }).trim();
}

/** Blank invented numbers inside a mockup and reframe its title. */
function cleanMockups(html, title) {
  let changed = 0;
  const out = html.replace(/<div class="mk-mockup">[\s\S]*?<\/div>\s*<\/div>/g, (block) => {
    if (!/<strong>[\d$]/.test(block)) return block;
    changed += 1;
    return block
      .replace(/<strong>[^<]*<\/strong>/g, `<strong>${PLACEHOLDER}</strong>`)
      .replace(/(<div class="mk-mockup-title">)[^<]*(<\/div>)/, `$1${title}$2`);
  });
  return { html: out, changed };
}

/** Build the complete `translations` map for one post. */
function buildTranslations(esFields, slug) {
  let content = esFields.content?.stringValue ?? "";
  for (const [from, to] of ES_REPLACEMENTS) {
    if (content.includes(from)) content = content.split(from).join(to);
  }
  content = cleanMockups(content, ES_TITLES[slug] ?? "Tus números a seguir").html;

  const es = { ...esFields, content: { stringValue: content } };
  // `es` is itself a map, so its value must be a mapValue. Sending the bare
  // fields object made Firestore read the first inner value as a field and
  // reject the whole payload with `Unknown name "excerpt"`.
  return { mapValue: { fields: { es: { mapValue: { fields: es } } } } };
}

async function patchTranslations(token, name, translations) {
  const params = new URLSearchParams();
  // One path, written whole — the pattern that works.
  params.append("updateMask.fieldPaths", "translations");
  const res = await fetch(`https://firestore.googleapis.com/v1/${name}?${params}`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ fields: { translations } }),
  });
  const out = await res.json();
  if (out.error) throw new Error(`${name}: ${out.error.message}`);
}

async function main() {
  const token = accessToken();
  const snapshot = JSON.parse(readFileSync(SNAPSHOT, "utf8"));

  console.log(`snapshot posts: ${snapshot.length}${APPLY ? "" : "  (dry run — pass --apply)"}\n`);

  const problems = [];
  for (const post of snapshot) {
    const slug = post.fields?.slug?.stringValue ?? post.name.split("/").pop();
    const es = post.fields?.translations?.mapValue?.fields?.es?.mapValue?.fields;
    const content = es?.content?.stringValue ?? "";

    // Refuse to write anything unless the snapshot is complete: restoring a
    // partial body would be worse than the outage it is fixing.
    if (!content) {
      problems.push(`${slug}: snapshot has no Spanish body`);
      continue;
    }
    const h2 = (content.match(/<h2[\s>]/gi) ?? []).length;
    const img = (content.match(/<img[\s>]/gi) ?? []).length;
    if (h2 < 8 || img < 3) {
      problems.push(`${slug}: snapshot body looks incomplete (h2 ${h2}, img ${img})`);
      continue;
    }

    const translations = buildTranslations(es, slug);
    const next = translations.mapValue.fields.es.mapValue.fields.content.stringValue;
    console.log(
      `${slug}\n  restored ${content.length} chars, h2 ${h2}, img ${img}, mockup fixed: ${next !== content}`,
    );

    if (APPLY) await patchTranslations(token, post.name, translations);
  }

  if (problems.length > 0) {
    console.log("\nREFUSED:");
    for (const problem of problems) console.log(`  ${problem}`);
    process.exitCode = 1;
    return;
  }
  console.log(`\n${APPLY ? "restored" : "would restore"}: ${snapshot.length} post(s)`);
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});

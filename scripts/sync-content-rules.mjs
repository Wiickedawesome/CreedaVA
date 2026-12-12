#!/usr/bin/env node
/**
 * Keeps the generated-content rules in one place.
 *
 * `lib/utils/ai-design-2026.ts` is the source of truth: the admin app imports
 * it directly. `functions/` is a separate TypeScript project (`rootDir: "src"`)
 * so it cannot import from `lib/`, and the agent's blog writer had been
 * restating the same rules by hand — which is how the two surfaces drifted.
 *
 * The functions copy is therefore **generated**, the same way
 * `scripts/sync-blog-thumbnails.mjs` generates `functions/src/seo/thumbnails.ts`.
 *
 * Usage:
 *   node scripts/sync-content-rules.mjs           # regenerate the functions copy
 *   node scripts/sync-content-rules.mjs --check   # fail if the copy has drifted
 *
 * Exit codes: 0 ok, 1 drift (with --check) or unusable source, 2 script problem.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = process.cwd();
const SOURCE_FILE = join(ROOT, "lib/utils/ai-design-2026.ts");
const TARGET_FILE = join(ROOT, "functions/src/seo/content-rules.ts");
const CHECK_ONLY = process.argv.includes("--check");

const HEADER = `/**
 * GENERATED FILE — do not edit.
 *
 * Source: lib/utils/ai-design-2026.ts
 * Regenerate: npm run sync:content-rules
 * Verify:     npm run sync:content-rules:check
 *
 * Copied verbatim because functions/ is a separate TypeScript project and
 * cannot import from lib/. The rules the agent writes blog drafts with are the
 * same rules the admin generator uses, so the two surfaces cannot drift.
 */
`;

/**
 * The source must stay copyable.
 *
 * A verbatim copy is only safe while the module is self-contained: no imports,
 * no path aliases, no interpolation. Any of those would either fail the
 * functions build or silently change meaning in the copy, so refuse to generate
 * and say what to fix.
 */
function assertCopyable(source) {
  if (/^\s*import\s/m.test(source)) {
    throw new Error(
      `${relative(ROOT, SOURCE_FILE)} has an import — it can no longer be copied verbatim. ` +
        "Split the importable part out first.",
    );
  }
  if (source.includes("@/")) {
    throw new Error(
      `${relative(ROOT, SOURCE_FILE)} references the "@/"" path alias — the functions build cannot resolve it.`,
    );
  }
  if (source.includes("${")) {
    throw new Error(
      `${relative(ROOT, SOURCE_FILE)} contains template interpolation — a verbatim copy would not evaluate it.`,
    );
  }
}

function main() {
  const source = readFileSync(SOURCE_FILE, "utf8");
  assertCopyable(source);
  const generated = `${HEADER}\n${source}`;

  if (CHECK_ONLY) {
    let current = "";
    try {
      current = readFileSync(TARGET_FILE, "utf8");
    } catch {
      current = "";
    }
    if (current !== generated) {
      console.error(
        `${relative(ROOT, TARGET_FILE)} has drifted from ${relative(ROOT, SOURCE_FILE)}.\n` +
          "Run: npm run sync:content-rules",
      );
      process.exit(1);
    }
    console.log("content rules in sync");
    return;
  }

  writeFileSync(TARGET_FILE, generated);
  console.log(`${relative(ROOT, TARGET_FILE)} regenerated`);
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(2);
}

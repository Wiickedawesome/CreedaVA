/**
 * The generated content rules must stay identical to their source.
 *
 * `functions/src/seo/content-rules.ts` is a verbatim copy of
 * `lib/utils/ai-design-2026.ts` (see `scripts/sync-content-rules.mjs`). The
 * copy exists because `functions/` is a separate TypeScript project that cannot
 * import from `lib/`.
 *
 * This test is the second guard: `npm run sync:content-rules:check` catches a
 * stale copy, and these assertions catch a copy that regenerated to the wrong
 * thing — for example, a source that stopped exporting a rule.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import {
  BLOG_BODY_RULES_2026,
  DESIGN_SYSTEM_2026,
  HTML_CONTENT_RULES_2026,
  LANDING_PAGE_RULES_2026,
  PROMPT_VERSION,
  promptFingerprint,
} from "../src/seo/content-rules";

describe("generated content rules", () => {
  test("carries every rule the app pushes", () => {
    expect(DESIGN_SYSTEM_2026).toContain("--mk-ink");
    expect(HTML_CONTENT_RULES_2026).toContain("NEVER emit a <style> tag");
    expect(LANDING_PAGE_RULES_2026).toContain("LANDING PAGE BODY RULES");
    expect(BLOG_BODY_RULES_2026).toContain("BLOG BODY RULES");
  });

  test("asks for the same article shape as the admin generator", () => {
    expect(BLOG_BODY_RULES_2026).toContain("1,500–3,000 words");
    expect(BLOG_BODY_RULES_2026).toContain("<h1> in the body");
    expect(BLOG_BODY_RULES_2026).toContain("VARY THE COMPOSITION");
    expect(BLOG_BODY_RULES_2026).toContain("#source-1");
  });

  test("is a verbatim copy of the source file", () => {
    const root = join(__dirname, "../..");
    const source = readFileSync(join(root, "lib/utils/ai-design-2026.ts"), "utf8");
    const copy = readFileSync(join(root, "functions/src/seo/content-rules.ts"), "utf8");

    // The generated file is a header followed by the source, unchanged.
    expect(copy.startsWith("/**\n * GENERATED FILE")).toBe(true);
    expect(copy.endsWith(source)).toBe(true);
  });

  test("version and fingerprint come across with the copy", () => {
    expect(PROMPT_VERSION).toMatch(/^\d{4}\.\d{2}\.\d{2}$/);
    expect(promptFingerprint()).toMatch(/^[0-9a-f]{8}$/);
  });
});

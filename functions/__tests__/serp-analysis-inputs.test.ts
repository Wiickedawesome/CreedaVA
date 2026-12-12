import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Guards the two ways this skill failed silently, both measured 2026-12-12.
 *
 * The behaviour cannot be exercised without Firestore, and the failure was not
 * a logic error in the usual sense — it was a query that quietly returned
 * nothing, and a status that quietly looked fine. A source-level assertion is
 * the honest way to keep both from coming back.
 */

const SOURCE = readFileSync(
  join(__dirname, "..", "src", "seo", "serp-analysis.ts"),
  "utf8",
);

describe("serp-analysis keyword loading", () => {
  it("does not order by a field the keyword documents may not carry", () => {
    // Firestore EXCLUDES documents missing the `orderBy` field, so ordering on
    // `impressions` when no document has it returns zero rows. Measured: 0 of
    // 30 `keywords` docs had the field, and two consecutive Wednesday runs
    // reported "no tracked keywords" while the collection held 30.
    expect(SOURCE).not.toMatch(/\.orderBy\(\s*["']impressions["']/);
  });

  it("sorts in memory, where a missing number cannot drop the row", () => {
    expect(SOURCE).toMatch(/\.sort\(/);
    expect(SOURCE).toMatch(/impressions:\s*Number\(/);
  });
});

describe("serp-analysis inputs", () => {
  it("falls back to the measured rank history for our own page", () => {
    // `keywords` documents carry neither `rankingPage` nor `impressions`;
    // `rank-history` carries both. Without this the competitor comparison ran
    // against a word count of zero, inflating every priority.
    expect(SOURCE).toMatch(/collection\(\s*["']rank-history["']\s*\)/);
    expect(SOURCE).toMatch(/rankingPage:.*measured\?\.page/s);
  });
});

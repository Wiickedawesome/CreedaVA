import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * A skill that could not run must not be recorded as a completed run.
 *
 * Measured 2026-12-12: two consecutive Wednesday SERP runs were stored as
 * `completed` with zero keywords analysed, because the orchestrator folded
 * `skipped` into `completed`. Nobody could tell a green run from a run that did
 * nothing, and the input store stayed empty for a fortnight.
 *
 * Asserted at the source because the mapping lives inside the run orchestration,
 * which needs Firestore, a lock document and a live model to execute.
 */

const SOURCE = readFileSync(
  join(__dirname, "..", "src", "seo-agent.ts"),
  "utf8",
);

const MAPPER = SOURCE.slice(
  SOURCE.indexOf("await runRef.set("),
  SOURCE.indexOf("findings: result.findings"),
);

describe("run status mapping", () => {
  it("keeps skipped as its own status", () => {
    expect(MAPPER).toMatch(/skipped/);
  });

  it("still promotes a successful result to completed", () => {
    expect(MAPPER).toMatch(/completed/);
  });

  it("does not collapse every non-error status into completed", () => {
    // The old shape was a single ternary ending in "completed", which is what
    // made a skip indistinguishable from a run.
    expect(MAPPER).not.toMatch(
      /result\.status === "error" \? "error" : result\.status === "partial" \? "partial" : "completed"/,
    );
  });
});

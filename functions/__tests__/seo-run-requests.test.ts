/**
 * Background run requests speak to the operator in the chat.
 *
 * The message is the only thing most admins will ever read about a run, so it
 * must state what happened without inventing a result and without claiming
 * that a skipped run did anything.
 */

import { describe, expect, test, vi } from "vitest";

vi.mock("../src/admin", () => ({ db: {} }));

const { buildRunResultMessage, TERMINAL_REQUEST_STATUSES } = await import(
  "../src/seo-run-requests"
);

describe("buildRunResultMessage", () => {
  test("reports counters for a completed audit", () => {
    const message = buildRunResultMessage({
      skill: "onpage-audit",
      status: "ok",
      findings: 4,
      summary: {
        processedThisRun: 15,
        averageScore: 94,
        highSeverityCount: 0,
        cursor: null,
      },
    });

    expect(message).toContain("On-page audit finished");
    expect(message).toContain("4 findings written");
    expect(message).toContain("processed this run 15");
    expect(message).toContain("average score 94");
    // Nested objects are not readable counters.
    expect(message).not.toContain("cursor");
  });

  test("uses the singular when one finding was written", () => {
    const message = buildRunResultMessage({
      skill: "keyword-gaps",
      status: "ok",
      findings: 1,
    });

    expect(message).toContain("1 finding written");
  });

  test("explains a lock instead of inventing results", () => {
    const message = buildRunResultMessage({
      skill: "onpage-audit",
      status: "locked",
      findings: 0,
    });

    expect(message).toContain("did not start");
    expect(message).toContain("already running");
  });

  test("explains the kill switch", () => {
    const message = buildRunResultMessage({
      skill: "onpage-audit",
      status: "killswitch",
      findings: 0,
    });

    expect(message).toContain("switched off");
  });

  test("surfaces the error message", () => {
    const message = buildRunResultMessage({
      skill: "rank-history",
      status: "error",
      findings: 0,
      error: "Search Console refused the token",
    });

    expect(message).toContain("Rank history failed");
    expect(message).toContain("Search Console refused the token");
  });

  test("says when a run only covered part of the site", () => {
    const message = buildRunResultMessage({
      skill: "onpage-audit",
      status: "partial",
      findings: 2,
      summary: { processedThisRun: 80 },
    });

    expect(message).toContain("part of the site");
  });

  test("every request status is terminal", () => {
    for (const status of ["completed", "partial", "skipped", "error", "locked", "disabled"]) {
      expect(TERMINAL_REQUEST_STATUSES.has(status)).toBe(true);
    }
  });
});

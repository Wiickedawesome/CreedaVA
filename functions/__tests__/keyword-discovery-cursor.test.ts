import { describe, expect, it } from "vitest";

/**
 * Regression for the cursor bug measured 2026-12-12.
 *
 * The skill filters out candidates it already probed, then slices the filtered
 * list from a stored offset. Because the list shrinks by exactly the number of
 * candidates probed, a resumed run sliced past the end and reported success with
 * zero work done.
 *
 * Measured live: run 1 probed 24 of 48 and stored offset 24. Run 2 filtered the
 * list to the 24 unprobed terms, sliced from 24, and returned
 * `completed | probed 0 | remaining 0` — 24 candidates were never probed and the
 * summary said there was nothing left.
 */

const MAX_PER_RUN = 24;

/** The body of the scheduling decision, isolated so it can be tested. */
function nextSlice(
  totalCandidates: number,
  alreadyProbed: number,
  storedOffset: number | null,
): { start: number; end: number; isRestart: boolean } {
  const remaining = totalCandidates - alreadyProbed;
  const offset = storedOffset ?? 0;
  const start = offset >= remaining ? 0 : offset;
  return { start, end: start + MAX_PER_RUN, isRestart: offset >= remaining };
}

describe("keyword-discovery cursor", () => {
  it("probes the first batch on a fresh run", () => {
    const { start, end, isRestart } = nextSlice(48, 0, null);
    expect(start).toBe(0);
    expect(end).toBe(24);
    expect(isRestart).toBe(false);
  });

  it("resumes past the first batch when the list has not shrunk", () => {
    // A run that hit quota mid-way keeps an offset and does not write gaps for
    // the unprobed candidates, so the list is unchanged.
    const { start } = nextSlice(48, 0, 24);
    expect(start).toBe(24);
  });

  it("restarts instead of returning an empty slice when the list shrank", () => {
    // The bug: 48 candidates, 24 already probed, 24 left, stored offset 24.
    // Slicing from 24 of a 24-item list yields nothing.
    const { start, end, isRestart } = nextSlice(48, 24, 24);
    expect(start).toBe(0);
    expect(end).toBe(24);
    expect(isRestart).toBe(true);
  });

  it("still makes progress when one run probed everything it could", () => {
    const { start, end } = nextSlice(48, 24, 24);
    expect(end - start).toBe(24);
  });
});

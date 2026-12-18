// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  data: null as { windowStart: number; count: number } | null,
  set: vi.fn(),
  update: vi.fn(),
}));

vi.mock("@/lib/firebase-admin", () => ({
  adminDb: {
    collection: () => ({ doc: () => ({}) }),
    runTransaction: async (fn: (t: unknown) => unknown) =>
      fn({
        get: async () => ({ data: () => state.data }),
        set: state.set,
        update: state.update,
      }),
  },
}));

import { checkImageGenerationLimit } from "@/app/api/ai/rate-limit";

const HOUR_MS = 3_600_000;
const windowStart = Math.floor(Date.now() / HOUR_MS) * HOUR_MS;

describe("checkImageGenerationLimit", () => {
  beforeEach(() => {
    state.data = null;
    vi.clearAllMocks();
  });

  it("charges two units for a two-concept click", async () => {
    const result = await checkImageGenerationLimit("u1", 2);
    expect(state.set).toHaveBeenCalledWith(expect.anything(), {
      windowStart,
      count: 2,
    });
    expect(result).toEqual({ allowed: true, remaining: 18 });
  });

  it("refuses when the concepts left cannot cover the request", async () => {
    state.data = { windowStart, count: 19 };
    const result = await checkImageGenerationLimit("u1", 2);
    expect(result).toEqual({ allowed: false, remaining: 1 });
    expect(state.update).not.toHaveBeenCalled();
  });

  it("counts one unit by default", async () => {
    state.data = { windowStart, count: 5 };
    const result = await checkImageGenerationLimit("u1");
    expect(result).toEqual({ allowed: true, remaining: 14 });
    expect(state.update).toHaveBeenCalled();
  });
});

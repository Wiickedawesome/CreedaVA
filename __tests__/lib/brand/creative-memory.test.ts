// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  get: vi.fn(),
  add: vi.fn(),
  update: vi.fn(),
}));

vi.mock("@/lib/firebase-admin", () => {
  const items = {
    orderBy: () => ({ limit: () => ({ get: db.get }) }),
    add: db.add,
    doc: () => ({ update: db.update }),
  };
  return {
    canUseAdminDb: true,
    adminDb: {
      collection: () => ({
        doc: () => ({ collection: () => items }),
      }),
    },
  };
});

import {
  readDesignMemory,
  rememberDesign,
  setDesignVerdict,
} from "@/lib/brand/creative-memory";

function doc(id: string, data: Record<string, unknown>) {
  return { id, data: () => data };
}

describe("creative memory", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("splits approved, rejected and recent designs", async () => {
    db.get.mockResolvedValue({
      docs: [
        doc("a", { brief: "A", composition: "Approved layout", verdict: "approved" }),
        doc("b", { brief: "B", composition: "Rejected layout", verdict: "rejected" }),
        doc("c", { brief: "C", composition: "Fresh layout", verdict: null }),
      ],
    });
    const memory = await readDesignMemory("feed");
    expect(memory.approved.map((item) => item.composition)).toEqual(["Approved layout"]);
    expect(memory.rejected.map((item) => item.composition)).toEqual(["Rejected layout"]);
    expect(memory.recent.map((item) => item.composition)).toEqual([
      "Approved layout",
      "Rejected layout",
      "Fresh layout",
    ]);
  });

  it("returns an empty memory when Firestore fails", async () => {
    db.get.mockRejectedValue(new Error("offline"));
    const memory = await readDesignMemory("feed");
    expect(memory).toEqual({ approved: [], rejected: [], recent: [] });
  });

  it("remembers a generation and returns its id", async () => {
    db.add.mockResolvedValue({ id: "doc-1" });
    const id = await rememberDesign({
      format: "feed",
      brief: "A brief",
      plan: { composition: "c", caption: "cap", hashtags: [] },
      design: { background: { type: "solid", color: "#06211d" }, elements: [] },
    });
    expect(id).toBe("doc-1");
    expect(db.add).toHaveBeenCalledWith(
      expect.objectContaining({
        brief: "A brief",
        composition: "c",
        verdict: null,
      }),
    );
  });

  it("returns null when saving fails", async () => {
    db.add.mockRejectedValue(new Error("offline"));
    const id = await rememberDesign({
      format: "feed",
      brief: "A brief",
      plan: { composition: "c", caption: "cap", hashtags: [] },
      design: { background: { type: "solid", color: "#06211d" }, elements: [] },
    });
    expect(id).toBeNull();
  });

  it("records a verdict on a saved design", async () => {
    db.update.mockResolvedValue(undefined);
    expect(await setDesignVerdict("feed", "doc-1", "approved")).toBe(true);
    expect(db.update).toHaveBeenCalledWith(
      expect.objectContaining({ verdict: "approved" }),
    );
  });

  it("returns false when the verdict write fails", async () => {
    db.update.mockRejectedValue(new Error("offline"));
    expect(await setDesignVerdict("feed", "doc-1", "rejected")).toBe(false);
  });
});

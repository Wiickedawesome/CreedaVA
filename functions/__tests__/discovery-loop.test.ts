/**
 * Discovery has two ends, and both were untested.
 *
 * The selection end decides which discovered keywords earn a draft slot; the
 * feedback end records the only signal a zero-impression bet can produce, which
 * is that a Search Console row appeared at all. A silent break in either one
 * looks exactly like "discovery found nothing", so both are pinned here.
 */

import { describe, expect, test, vi } from "vitest";

vi.mock("../src/admin", () => ({
  db: {},
  getIntegrationConfig: vi.fn(),
}));

const { selectDiscoveryBriefs } = await import("../src/seo/synthesizer");
const { firstRankingByKeyword } = await import("../src/seo/rank-history");

type Gap = Parameters<typeof selectDiscoveryBriefs>[0][number];

function gap(overrides: Partial<Gap>): Gap {
  return {
    id: "gap-1",
    keyword: "virtual assistants without an accent",
    type: "discovery",
    winnability: { band: "winnable", score: 82, reason: "top 10 is 8 agency" },
    priority: 80,
    ...overrides,
  };
}

describe("selectDiscoveryBriefs", () => {
  test("takes a winnable discovery gap", () => {
    const selected = selectDiscoveryBriefs([gap({})]);
    expect(selected).toHaveLength(1);
    expect(selected[0].keyword).toBe("virtual assistants without an accent");
  });

  test("ignores every other gap type", () => {
    const selected = selectDiscoveryBriefs([
      gap({ id: "a", type: "striking-distance" }),
      gap({ id: "b", type: "low-ctr" }),
      gap({ id: "c", type: "competitor-only" }),
    ]);
    expect(selected).toEqual([]);
  });

  test("ignores a term that already started ranking", () => {
    const selected = selectDiscoveryBriefs([gap({ status: "started-ranking" })]);
    expect(selected).toEqual([]);
  });

  test("ignores contested and unwinnable SERPs", () => {
    const selected = selectDiscoveryBriefs([
      gap({ id: "a", winnability: { band: "contested", score: 45 } }),
      gap({ id: "b", winnability: { band: "unwinnable", score: 12 } }),
      gap({ id: "c", winnability: null }),
    ]);
    expect(selected).toEqual([]);
  });

  test("ignores a keyword that is not a usable topic", () => {
    // A route path is the shape the topic gate exists to reject.
    const selected = selectDiscoveryBriefs([gap({ keyword: "/contact" })]);
    expect(selected).toEqual([]);
  });

  test("orders by priority and caps the week's slots", () => {
    const selected = selectDiscoveryBriefs([
      gap({ id: "a", keyword: "low one", priority: 60 }),
      gap({ id: "b", keyword: "high one", priority: 90 }),
      gap({ id: "c", keyword: "mid one", priority: 75 }),
    ]);

    expect(selected.map((entry) => entry.keyword)).toEqual(["high one", "mid one", "low one"]);
    expect(selectDiscoveryBriefs([gap({ id: "x" })], 0)).toEqual([]);
  });
});

function row(keyword: string, position: number, page = "/news/example") {
  return { keyword, page, clicks: 0, impressions: 1, ctr: 0, position };
}

describe("firstRankingByKeyword", () => {
  test("records a discovered keyword once a row exists", () => {
    const discovered = new Map([["virtual assistants without an accent", { id: "gap-1" }]]);
    const found = firstRankingByKeyword(
      [row("virtual assistants without an accent", 42)],
      discovered,
    );

    expect(found).toHaveLength(1);
    expect(found[0].gapId).toBe("gap-1");
    expect(found[0].row.position).toBe(42);
  });

  test("matches case-insensitively and trims", () => {
    const discovered = new Map([["bilingual virtual assistant", { id: "gap-2" }]]);
    const found = firstRankingByKeyword([row("  Bilingual Virtual Assistant ", 33)], discovered);

    expect(found).toHaveLength(1);
  });

  test("keeps the best position when a keyword appears on several pages", () => {
    const discovered = new Map([["nearshore virtual assistant", { id: "gap-3" }]]);
    const found = firstRankingByKeyword(
      [
        row("nearshore virtual assistant", 58, "/a"),
        row("nearshore virtual assistant", 21, "/b"),
        row("nearshore virtual assistant", 44, "/c"),
      ],
      discovered,
    );

    expect(found[0].row.position).toBe(21);
    expect(found[0].row.page).toBe("/b");
  });

  test("never rewrites a gap already marked as ranking", () => {
    const discovered = new Map([
      ["nearshore virtual assistant", { id: "gap-3", status: "started-ranking" }],
    ]);
    expect(firstRankingByKeyword([row("nearshore virtual assistant", 10)], discovered)).toEqual([]);
  });

  test("ignores keywords that were never discovered", () => {
    const discovered = new Map([["something else", { id: "gap-4" }]]);
    expect(firstRankingByKeyword([row("virtual assistant", 5)], discovered)).toEqual([]);
  });

  test("ignores rows with no keyword", () => {
    const discovered = new Map([["", { id: "gap-5" }]]);
    expect(firstRankingByKeyword([row("   ", 5)], discovered)).toEqual([]);
  });
});

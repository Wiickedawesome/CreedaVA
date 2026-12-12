import { describe, expect, it } from "vitest";
import {
  dedupeByCluster,
  opportunityReason,
  opportunityScore,
  rankOpportunities,
  topicRelevance,
  type KeywordGapRecord,
} from "@/lib/utils/keyword-intelligence";

const gap = (over: Partial<KeywordGapRecord> = {}): KeywordGapRecord => ({
  keyword: "bilingual virtual assistant services",
  type: "discovery",
  priority: 80,
  volume: null,
  volumeSource: "unavailable",
  winnability: { score: 90, band: "winnable", reason: "top 10 is 10 agency" },
  cluster: "bilingual_virtual_assistant",
  seed: "virtual assistant services",
  modifier: "bilingual",
  status: null,
  currentPosition: null,
  ...over,
});

describe("opportunityScore", () => {
  it("ranks a higher winnability score above a lower one", () => {
    // Regression: the first version added a per-band constant, so two `winnable`
    // terms at 70 and 67 scored by band + priority and 67 came out on top.
    const seventy = gap({ winnability: { score: 70, band: "winnable", reason: "" } });
    const sixtySeven = gap({ winnability: { score: 67, band: "winnable", reason: "" } });
    expect(opportunityScore(seventy)).toBeGreaterThan(opportunityScore(sixtySeven));
  });

  it("ranks a winnable term above an unwinnable one with more volume", () => {
    const winnable = gap({ winnability: { score: 80, band: "winnable", reason: "" }, volume: 100 });
    const unwinnable = gap({
      winnability: { score: 10, band: "unwinnable", reason: "" },
      volume: 9_000,
    });
    expect(opportunityScore(winnable)).toBeGreaterThan(opportunityScore(unwinnable));
  });

  it("caps the value of volume so a head term cannot dominate", () => {
    const atCeiling = gap({ volume: 10_000 });
    const aboveCeiling = gap({ volume: 500_000 });
    expect(opportunityScore(atCeiling)).toBeCloseTo(opportunityScore(aboveCeiling), 5);
  });

  it("penalises a term that is already ranking", () => {
    expect(opportunityScore(gap({ status: "started-ranking" }))).toBeLessThan(
      opportunityScore(gap()),
    );
  });

  it("scores a term with no winnability and no volume without throwing", () => {
    expect(
      opportunityScore(gap({ winnability: null, volume: null, priority: null })),
    ).toBe(0);
  });
});

describe("topicRelevance", () => {
  it("matches a seed even when the topic is not the keyword", () => {
    // "real estate" is a seed, not a modifier, so the keyword alone would miss.
    const record = gap({ keyword: "real estate virtual assistant nearshore", seed: "real estate virtual assistant" });
    expect(topicRelevance(record, "real estate")).toBe(1);
  });

  it("returns 0 when no token is shared", () => {
    expect(topicRelevance(gap({ keyword: "insurance virtual assistant", seed: null, modifier: null, cluster: null }), "real estate")).toBe(0);
  });

  it("treats an empty topic as matching everything", () => {
    expect(topicRelevance(gap(), "")).toBe(1);
  });
});

describe("dedupeByCluster", () => {
  it("keeps only the best term when two share a SERP", () => {
    const strong = gap({ keyword: "bilingual virtual assistant services", cluster: "bilingual" });
    const weak = gap({
      keyword: "bilingual virtual assistant",
      cluster: "bilingual",
      winnability: { score: 20, band: "unwinnable", reason: "" },
    });
    const { kept, merged } = dedupeByCluster([strong, weak]);
    expect(merged).toBe(1);
    expect(kept).toHaveLength(1);
    expect(kept[0].keyword).toBe("bilingual virtual assistant services");
  });

  it("does not merge terms that were never compared", () => {
    const { kept, merged } = dedupeByCluster([
      gap({ keyword: "a one", cluster: null }),
      gap({ keyword: "b two", cluster: null }),
    ]);
    expect(merged).toBe(0);
    expect(kept).toHaveLength(2);
  });
});

describe("rankOpportunities", () => {
  it("filters by topic and sorts best first", () => {
    // Distinct clusters on purpose: two terms in one cluster collapse to the
    // better of the two (covered in `dedupeByCluster`), so asserting an order
    // across a shared cluster would test the wrong rule.
    const { opportunities } = rankOpportunities(
      [
        gap({ keyword: "bilingual virtual assistant", cluster: "cluster_a", winnability: { score: 40, band: "contested", reason: "" } }),
        gap({ keyword: "bilingual virtual assistant services", cluster: "cluster_b", winnability: { score: 90, band: "winnable", reason: "" } }),
        gap({ keyword: "insurance virtual assistant", seed: "insurance virtual assistant", modifier: "insurance", cluster: "insurance" }),
      ],
      "bilingual",
      5,
    );
    expect(opportunities.map((entry) => entry.keyword)).toEqual([
      "bilingual virtual assistant services",
      "bilingual virtual assistant",
    ]);
  });

  it("marks a row measured only when a real number exists", () => {
    const { opportunities } = rankOpportunities(
      [gap({ volume: null, winnability: null })],
      "",
      1,
    );
    expect(opportunities[0].measured).toBe(false);
  });

  it("returns an empty list for an unmatched topic instead of inventing one", () => {
    const { opportunities } = rankOpportunities([gap()], "sourdough", 5);
    expect(opportunities).toEqual([]);
  });
});

describe("opportunityReason", () => {
  it("says volume is unmeasured rather than showing a zero", () => {
    // A zero reads as a measurement; `null` does not. This is the whole point of
    // removing the invented keyword path.
    expect(opportunityReason(gap({ volume: null }))).toContain("volume not measured");
  });

  it("includes the measured volume when one exists", () => {
    expect(opportunityReason(gap({ volume: 1200 }))).toContain("1,200 searches/mo");
  });
});

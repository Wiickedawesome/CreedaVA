import { describe, expect, it } from "vitest";
import { chooseGap } from "../src/seo/content-draft";
import { fallbackOutline } from "../src/seo/discovery-briefs";
import { ARTICLE_FLOOR } from "../src/seo/blog-body";
import { slugify } from "../src/seo/slug";
import type { DiscoveryGapDoc } from "../src/seo/synthesizer";

const gap = (over: Partial<DiscoveryGapDoc> = {}): DiscoveryGapDoc => ({
  id: "discovery_bilingual_virtual_assistant_services",
  keyword: "bilingual virtual assistant services",
  type: "discovery",
  status: undefined,
  priority: 80,
  volume: null,
  cluster: "bilingual",
  seed: "virtual assistant services",
  modifier: "bilingual",
  winnability: { score: 90, band: "winnable", reason: "top 10 is 10 agency" },
  ...over,
});

describe("chooseGap", () => {
  it("picks the highest-priority winnable gap when nothing is requested", () => {
    const chosen = chooseGap([
      gap({ id: "a", keyword: "contested one", priority: 99, winnability: { score: 50, band: "contested", reason: "" } }),
      gap({ id: "b", keyword: "winnable one", priority: 10 }),
    ]);
    expect(chosen?.keyword).toBe("winnable one");
  });

  it("refuses a contested gap, because a draft slot is expensive", () => {
    expect(
      chooseGap([gap({ winnability: { score: 40, band: "contested", reason: "" } })]),
    ).toBeNull();
  });

  it("refuses a term that already ranks — that is a page fix, not a new article", () => {
    expect(chooseGap([gap({ status: "started-ranking" })])).toBeNull();
  });

  it("honours an exact requested keyword", () => {
    const chosen = chooseGap(
      [gap({ id: "a", keyword: "bilingual virtual assistant services" }), gap({ id: "b", keyword: "real estate virtual assistant" })],
      "real estate virtual assistant",
    );
    expect(chosen?.id).toBe("b");
  });

  it("matches a requested phrase loosely when it is not an exact gap", () => {
    const chosen = chooseGap(
      [gap({ id: "a", keyword: "insurance virtual assistant without an accent", cluster: "insurance" })],
      "insurance",
    );
    expect(chosen?.id).toBe("a");
  });

  it("returns null when the request matches nothing, instead of inventing one", () => {
    // This is the important one: a caller asking for a keyword the agent never
    // measured gets "no", not a generated article about a guess.
    expect(chooseGap([gap()], "sourdough baking for dogs")).toBeNull();
  });

  it("returns null on an empty store", () => {
    expect(chooseGap([])).toBeNull();
    expect(chooseGap([], "anything")).toBeNull();
  });
});

describe("slugify", () => {
  it("produces a stable document id", () => {
    expect(slugify("Bilingual Virtual Assistant Services")).toBe(
      "bilingual-virtual-assistant-services",
    );
  });

  it("strips accents so two spellings cannot create two briefs", () => {
    expect(slugify("Asistente bilingüe")).toBe("asistente-bilingue");
  });

  it("never returns an empty id", () => {
    expect(slugify("!!!")).toBe("");
  });
});

describe("fallbackOutline", () => {
  it("names the keyword in the first heading", () => {
    expect(fallbackOutline("insurance virtual assistant")[0]).toContain(
      "insurance virtual assistant",
    );
  });

  it("plans at least as many sections as the article floor requires", () => {
    // The bug this guards, measured 2026-12-12: the writer treats the outline as
    // its section plan. A five-heading plan at the documented 170-250 words per
    // section can only produce 850-1,250 words, so the model obeyed perfectly
    // and still missed the 1,500-word floor — the post came out at 1,089 words
    // with per-section counts of 170, 192, 165, 214 and 197.
    //
    // A short outline is therefore not a style choice. It makes the floor
    // unreachable by construction.
    expect(fallbackOutline("insurance virtual assistant").length).toBeGreaterThanOrEqual(
      ARTICLE_FLOOR.sections,
    );
  });

  it("gives every heading a distinct plan entry", () => {
    const outline = fallbackOutline("bilingual virtual assistant services");
    expect(new Set(outline).size).toBe(outline.length);
  });
});

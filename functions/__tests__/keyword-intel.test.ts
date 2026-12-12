/**
 * Keyword intelligence — the decision logic behind discovery.
 *
 * These tests pin the two things that would silently produce bad advice:
 * mis-classifying the pages that hold the top 10, and calling a SERP winnable
 * when aggregators own it.
 */

import { describe, expect, test } from "vitest";
import {
  classifySerpPage,
  clusterBySerpOverlap,
  composition,
  discoveryPriority,
  EMPTY_SERP_FEATURES,
  winnability,
  type SerpPage,
} from "../src/seo/keyword-intel";

const page = (url: string, title = "", snippet = ""): SerpPage => ({ url, title, snippet });

describe("classifySerpPage", () => {
  test("an aggregator keeps its own kind even with a listicle title", () => {
    expect(
      classifySerpPage(page("https://clutch.co/va/best-companies", "Best virtual assistant agencies")),
    ).toBe("directory");
  });

  test("a freelance job board is a marketplace, not an agency", () => {
    expect(
      classifySerpPage(page("https://www.upwork.com/hire/virtual-assistants/", "Hire a virtual assistant")),
    ).toBe("marketplace");
  });

  test("a subdomain of a forum host is still a forum", () => {
    expect(classifySerpPage(page("https://old.reddit.com/r/smallbusiness/abc"))).toBe("forum");
  });

  test("an agency blog post competes as a guide", () => {
    expect(
      classifySerpPage(
        page("https://someagency.com/blog/how-to-hire-a-virtual-assistant", "How to hire a virtual assistant"),
      ),
    ).toBe("guide");
  });

  test("a service page with no editorial path is an agency", () => {
    expect(
      classifySerpPage(page("https://someagency.com/virtual-assistant-services", "Virtual assistant services")),
    ).toBe("agency");
  });

  test("a root page is treated as a service page", () => {
    expect(classifySerpPage(page("https://someagency.com/", "Creeda-like agency"))).toBe("agency");
  });

  test("an unclassifiable deep page falls through to other", () => {
    expect(classifySerpPage(page("https://example.com/x/y/z", "Q3 notes"))).toBe("other");
  });
});

describe("composition", () => {
  test("counts every result and records the total", () => {
    const counts = composition([
      page("https://clutch.co/va"),
      page("https://upwork.com/hire/va"),
      page("https://a.com/services", "Virtual assistant services"),
      page("https://a.com/blog/how-to", "How to delegate"),
    ]);

    expect(counts.total).toBe(4);
    expect(counts.directory).toBe(1);
    expect(counts.marketplace).toBe(1);
    expect(counts.agency).toBe(1);
    expect(counts.guide).toBe(1);
  });
});

describe("winnability", () => {
  const counts = (overrides: Partial<Record<string, number>>) => {
    const base = {
      agency: 0,
      guide: 0,
      directory: 0,
      marketplace: 0,
      forum: 0,
      news: 0,
      other: 0,
      total: 0,
    };
    const merged = { ...base, ...overrides };
    merged.total = Object.entries(merged)
      .filter(([key]) => key !== "total")
      .reduce((sum, [, value]) => sum + value, 0);
    return merged as ReturnType<typeof composition>;
  };

  test("agency-led SERP is winnable", () => {
    const result = winnability(counts({ agency: 7, guide: 2, directory: 1 }));
    expect(result.band).toBe("winnable");
    expect(result.score).toBe(73);
    expect(result.reason).toContain("7 agency");
  });

  test("aggregator-led SERP is unwinnable", () => {
    const result = winnability(counts({ agency: 1, guide: 1, directory: 5, marketplace: 3 }));
    expect(result.band).toBe("unwinnable");
    expect(result.score).toBe(12);
  });

  test("a mixed SERP is contested", () => {
    const result = winnability(counts({ agency: 4, guide: 3, directory: 2, forum: 1 }));
    expect(result.band).toBe("contested");
    expect(result.score).toBe(45);
  });

  test("an owned entity panel lowers the score and says so", () => {
    const plain = winnability(counts({ agency: 7, guide: 3 }));
    const withInfo = winnability(counts({ agency: 7, guide: 3 }), {
      ...EMPTY_SERP_FEATURES,
      infobox: 1,
    });

    expect(withInfo.score).toBe(plain.score - 10);
    expect(withInfo.reason).toContain("entity panel");
  });

  test("an unreadable SERP is not called winnable", () => {
    const result = winnability(counts({}));
    expect(result.band).toBe("contested");
    expect(result.reason).toContain("not judged");
  });
});

describe("discoveryPriority", () => {
  test("winnable beats contested beats unwinnable", () => {
    const winnable = discoveryPriority({ score: 90, band: "winnable", reason: "" });
    const contested = discoveryPriority({ score: 50, band: "contested", reason: "" });
    const unwinnable = discoveryPriority({ score: 10, band: "unwinnable", reason: "" });

    expect(winnable).toBeGreaterThan(contested);
    expect(contested).toBeGreaterThan(unwinnable);
    expect(winnable).toBeLessThanOrEqual(100);
  });
});

describe("clusterBySerpOverlap", () => {
  test("keywords sharing a SERP become one cluster", () => {
    const clusters = clusterBySerpOverlap([
      { keyword: "virtual assistant", domains: ["a.com", "b.com", "c.com", "d.com"] },
      { keyword: "virtual assistant services", domains: ["a.com", "b.com", "c.com", "e.com"] },
      { keyword: "bookkeeping", domains: ["x.com", "y.com", "z.com"] },
    ]);

    expect(clusters).toHaveLength(2);
    const byId = Object.fromEntries(clusters.map((cluster) => [cluster.id, cluster.keywords]));
    expect(byId.virtual_assistant).toEqual([
      "virtual assistant",
      "virtual assistant services",
    ]);
    expect(byId.bookkeeping).toEqual(["bookkeeping"]);
  });

  test("output is deterministic regardless of input order", () => {
    const a = clusterBySerpOverlap([
      { keyword: "b term", domains: ["a.com", "b.com"] },
      { keyword: "a term", domains: ["a.com", "b.com"] },
    ]);
    const b = clusterBySerpOverlap([
      { keyword: "a term", domains: ["a.com", "b.com"] },
      { keyword: "b term", domains: ["a.com", "b.com"] },
    ]);

    expect(a).toEqual(b);
    expect(a[0].id).toBe("a_term");
  });

  test("unrelated keyword sets stay separate", () => {
    const clusters = clusterBySerpOverlap([
      { keyword: "one", domains: ["a.com", "b.com"] },
      { keyword: "two", domains: ["c.com", "d.com"] },
    ]);

    expect(clusters).toHaveLength(2);
  });

  test("an empty SERP never joins a cluster", () => {
    const clusters = clusterBySerpOverlap([
      { keyword: "one", domains: [] },
      { keyword: "two", domains: [] },
    ]);

    expect(clusters).toHaveLength(2);
  });
});

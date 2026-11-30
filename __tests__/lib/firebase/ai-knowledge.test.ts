import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockFetchAll } = vi.hoisted(() => ({ mockFetchAll: vi.fn() }));

vi.mock("@/lib/firebase/firestore", () => ({
  fetchAll: (...args: unknown[]) => mockFetchAll(...args),
  where: vi.fn(() => ({ type: "where" })),
  limit: vi.fn(() => ({ type: "limit" })),
}));

import {
  clearKnowledgeCache,
  citedSources,
  formatKnowledgeForPrompt,
  rankKnowledge,
  retrieveKnowledge,
  type KnowledgeSource,
} from "@/lib/firebase/ai-knowledge";

const servicesSource: KnowledgeSource = {
  id: "services",
  title: "CreedaVA — services",
  url: "/services",
  text: "CreedaVA provides bookkeeping, legal support, and customer service.",
  kind: "page",
};

const pricingSource: KnowledgeSource = {
  id: "pricing",
  title: "CreedaVA — pricing",
  url: "/pricing",
  text: "Plans are quoted around monthly hours.",
  kind: "page",
};

beforeEach(() => {
  mockFetchAll.mockReset();
  mockFetchAll.mockResolvedValue([]);
  clearKnowledgeCache();
});

describe("rankKnowledge", () => {
  it("ranks the passage that shares the query's keywords first", () => {
    const results = rankKnowledge(
      [pricingSource, servicesSource],
      "Do you offer bookkeeping?",
    );

    expect(results[0].id).toBe("services");
  });

  it("falls back to core company pages when nothing matches", () => {
    const results = rankKnowledge([], "zzzz");

    expect(results.length).toBeGreaterThan(0);
    expect(results[0].kind).toBe("page");
  });
});

describe("retrieveKnowledge", () => {
  it("indexes published blog posts alongside page passages", async () => {
    mockFetchAll.mockResolvedValue([
      {
        id: "post-1",
        title: "How bilingual VAs handle Spanish support",
        slug: "bilingual-va-spanish-support",
        excerpt: "Why native Spanish coverage matters for US customers.",
        content: "<p>Support in Spanish without a translation layer.</p>",
        tags: [],
        metaDescription: "",
        status: "published",
      },
    ]);

    const results = await retrieveKnowledge("spanish support");

    expect(mockFetchAll).toHaveBeenCalled();
    expect(results[0]).toMatchObject({
      url: "/news/bilingual-va-spanish-support",
      kind: "post",
    });
  });

  it("keeps the blog index cached across calls", async () => {
    await retrieveKnowledge("bookkeeping");
    await retrieveKnowledge("pricing");

    expect(mockFetchAll).toHaveBeenCalledTimes(1);
  });
});

describe("formatKnowledgeForPrompt", () => {
  it("numbers passages and includes their URL", () => {
    const block = formatKnowledgeForPrompt([servicesSource, pricingSource]);

    expect(block).toContain("[1] CreedaVA — services (/services)");
    expect(block).toContain("[2] CreedaVA — pricing (/pricing)");
  });

  it("returns an empty string when there is nothing to cite", () => {
    expect(formatKnowledgeForPrompt([])).toBe("");
  });
});

describe("citedSources", () => {
  it("keeps only the sources the answer cited", () => {
    const sources = citedSources("We do bookkeeping [1].", [
      servicesSource,
      pricingSource,
    ]);

    expect(sources).toEqual([
      { title: servicesSource.title, url: "/services", index: 1 },
    ]);
  });

  it("returns no sources when the answer cited nothing", () => {
    const sources = citedSources("We do bookkeeping.", [
      servicesSource,
      pricingSource,
    ]);

    expect(sources).toEqual([]);
  });
});

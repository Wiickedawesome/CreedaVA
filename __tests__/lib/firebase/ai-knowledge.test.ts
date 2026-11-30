import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockFetchAll } = vi.hoisted(() => ({ mockFetchAll: vi.fn() }));

vi.mock("@/lib/firebase/firestore", () => ({
  fetchAll: (...args: unknown[]) => mockFetchAll(...args),
  where: vi.fn(() => ({ type: "where" })),
  orderBy: vi.fn(() => ({ type: "orderBy" })),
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

let blogPosts: unknown[] = [];
let seoDocs: Record<string, unknown[]> = {};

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
  blogPosts = [];
  seoDocs = {};
  mockFetchAll.mockReset();
  mockFetchAll.mockImplementation(async (collectionName: string) => {
    if (collectionName === "blog") return blogPosts;
    return seoDocs[collectionName] ?? [];
  });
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
    blogPosts = [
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
    ];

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

    const blogCalls = mockFetchAll.mock.calls.filter(
      ([collectionName]) => collectionName === "blog",
    );
    expect(blogCalls).toHaveLength(1);
  });

  it("indexes live SEO findings, reports, runs, and keyword gaps", async () => {
    seoDocs = {
      findings: [
        {
          id: "finding-1",
          skill: "onpage-audit",
          scope: "page",
          target: "/pricing",
          code: "meta-title-missing",
          severity: "high",
          message: "Title tag is missing",
          evidence: "Title is 0 chars (target 30-60)",
          status: "open",
          detectedAt: "2026-11-20T00:00:00.000Z",
          lastSeenAt: "2026-11-30T00:00:00.000Z",
        },
        {
          id: "finding-2",
          skill: "onpage-audit",
          scope: "page",
          target: "/services/real-estate",
          code: "alt-missing",
          severity: "medium",
          message: "Two images are missing alt text",
          status: "resolved",
          resolvedBy: "admin",
          resolvedAt: "2026-11-29T00:00:00.000Z",
        },
      ],
      reports: [
        {
          id: "seo-weekly-2026-11-30",
          kind: "seo-weekly",
          generatedAt: "2026-11-30T00:00:00.000Z",
          summary: {
            audits: 120,
            findingsWritten: 4,
            briefsWritten: 2,
            blogDrafts: { draftsWritten: 1, skipped: 0 },
            lessons: { written: 1, improved: 1, declined: 0, flat: 0 },
          },
        },
      ],
      "agent-runs": [
        {
          id: "run-1",
          skill: "onpage-audit",
          status: "completed",
          findings: 4,
          queriesUsed: 0,
          finishedAt: "2026-11-30T00:00:00.000Z",
        },
      ],
      "seo-lessons": [
        {
          id: "lesson_finding-2",
          code: "alt-missing",
          target: "/services/real-estate",
          outcome: "improved",
          confidence: "medium",
          summary:
            "Fixing alt-missing on /services/real-estate was followed by improvement: position 14.2 → 9.8, clicks 12 → 31 (+158%).",
          evidence:
            "6 days before vs 7 days after resolution; 210 impressions after.",
          measuredAt: "2026-12-06T00:00:00.000Z",
          windowDays: 14,
        },
      ],
      "keyword-gaps": [
        {
          id: "gap-1",
          type: "striking-distance",
          keyword: "bilingual virtual assistant",
          currentPosition: 11,
          impressions: 420,
          rankingPage: "/services",
          priority: 70,
        },
      ],
    };

    const findings = await retrieveKnowledge("SEO finding on pricing");
    expect(findings[0]).toMatchObject({
      kind: "seo",
      url: "/admin/metadata?section=findings",
    });
    expect(findings[0].text).toContain("Title tag is missing");

    const gaps = await retrieveKnowledge("striking distance keyword gap");
    expect(gaps[0].url).toBe("/admin/keywords?tab=gaps");
    expect(gaps[0].text).toContain("bilingual virtual assistant");

    const digest = await retrieveKnowledge("weekly SEO digest");
    expect(digest[0].url).toBe("/admin/seo?section=agent&tab=digest");
    expect(digest[0].text).toContain("lessons written 1");

    const runs = await retrieveKnowledge("SEO agent last run");
    expect(runs[0].url).toBe("/admin/seo?section=agent");

    const resolved = await retrieveKnowledge("resolved SEO findings");
    expect(resolved[0].title).toContain("Resolved SEO finding");
    expect(resolved[0].text).toContain("Two images are missing alt text");

    const lessons = await retrieveKnowledge("what worked lesson improved outcome");
    const lesson = lessons.find((source) => source.id === "seo-lesson:lesson_finding-2");
    expect(lesson).toBeDefined();
    expect(lesson?.url).toBe("/admin/seo?section=agent");
    expect(lesson?.text).toContain("position 14.2 → 9.8");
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

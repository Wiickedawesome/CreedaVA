/**
 * Outcome review turns a resolved finding into a measured lesson.
 *
 * These tests pin the two things that could silently break the loop:
 * matching Search Console rows to the finding's target, and refusing to write
 * a lesson when there is not enough data on either side of the fix.
 */

import { beforeEach, describe, expect, test, vi } from "vitest";

interface Finding {
  id: string;
  [key: string]: unknown;
}

interface RankRow {
  id: string;
  keyword: string;
  page: string;
  position: number;
  clicks: number;
  impressions: number;
  dayKey: string;
}

interface LessonWrite {
  id: string;
  data: Record<string, unknown>;
}

const DAY = 86_400_000;
const state = {
  findings: [] as Finding[],
  lessons: new Map<string, Record<string, unknown>>(),
  ranks: [] as RankRow[],
  writes: [] as LessonWrite[],
};

function snapshot(docs: { id: string }[]) {
  return {
    docs: docs.map((doc) => ({ id: doc.id, data: () => doc })),
  };
}

vi.mock("../src/admin", () => ({
  db: {
    collection(name: string) {
      if (name === "findings") {
        return {
          where: () => ({
            limit: () => ({
              get: async () => snapshot(state.findings),
            }),
          }),
        };
      }
      if (name === "seo-lessons") {
        return {
          limit: () => ({
            get: async () => snapshot([...state.lessons.values()] as { id: string }[]),
          }),
          doc: (id: string) => ({
            set: async (data: Record<string, unknown>) => {
              state.lessons.set(id, { ...data, id });
              state.writes.push({ id, data });
            },
          }),
        };
      }
      if (name === "rank-history") {
        return {
          where: () => ({
            limit: () => ({
              get: async () => snapshot(state.ranks),
            }),
          }),
        };
      }
      throw new Error(`Unexpected collection ${name}`);
    },
  },
}));

const { runOutcomeReview } = await import("../src/seo/outcome-review");

function dayKey(daysAgo: number): string {
  return new Date(Date.now() - daysAgo * DAY).toISOString().slice(0, 10);
}

function finding(overrides: Partial<Finding> = {}): Finding {
  return {
    id: "page-seo:meta-title-missing",
    status: "resolved",
    resolvedBy: "fix-applied",
    resolvedAt: new Date(Date.now() - 20 * DAY).toISOString(),
    scope: "page",
    target: "/pricing",
    code: "meta-title-missing",
    skill: "onpage-audit",
    severity: "high",
    ...overrides,
  };
}

function ranks(position: number, daysAgo: number[]): RankRow[] {
  return daysAgo.map((days, index) => ({
    id: `rank-${days}-${index}`,
    keyword: "bookkeeping services",
    // Full URL and trailing slash: must normalize to the finding's "/pricing".
    page: "https://creedava.com/pricing/",
    position,
    clicks: 10,
    impressions: 100,
    dayKey: dayKey(days),
  }));
}

beforeEach(() => {
  state.findings = [];
  state.lessons.clear();
  state.ranks = [];
  state.writes = [];
});

describe("runOutcomeReview", () => {
  test("writes an improved lesson after enough data on both sides", async () => {
    state.findings = [finding()];
    state.ranks = [...ranks(12, [32, 31, 30, 29]), ...ranks(6, [19, 18, 17, 16])];

    const result = await runOutcomeReview();

    expect(result).toMatchObject({ written: 1, improved: 1, skipped: 0 });
    expect(state.writes).toHaveLength(1);

    const [lesson] = state.writes;
    expect(lesson.id).toBe("lesson_page-seo:meta-title-missing");
    expect(lesson.data).toMatchObject({
      findingId: "page-seo:meta-title-missing",
      outcome: "improved",
      scope: "page",
      target: "/pricing",
      windowDays: 14,
    });
    expect(lesson.data.summary).toContain("position 12.0 → 6.0");
  });

  test("writes a declined lesson when the position drops", async () => {
    state.findings = [finding()];
    state.ranks = [...ranks(5, [32, 31, 30, 29]), ...ranks(9, [19, 18, 17, 16])];

    const result = await runOutcomeReview();

    expect(result).toMatchObject({ written: 1, declined: 1 });
    expect(state.writes[0].data.outcome).toBe("declined");
  });

  test("skips a finding with too little data after the fix", async () => {
    state.findings = [finding()];
    state.ranks = [...ranks(12, [32, 31, 30, 29]), ...ranks(6, [19, 18])];

    const result = await runOutcomeReview();

    expect(result).toMatchObject({ written: 0, skipped: 1 });
    expect(state.writes).toHaveLength(0);
  });

  test("skips findings that are too recent to measure", async () => {
    state.findings = [finding({ resolvedAt: new Date(Date.now() - 3 * DAY).toISOString() })];
    state.ranks = ranks(6, [2, 1]);

    const result = await runOutcomeReview();

    expect(result.written).toBe(0);
    expect(result.skipped).toBe(0);
    expect(state.writes).toHaveLength(0);
  });

  test("never measures dismissed findings", async () => {
    state.findings = [finding({ resolvedBy: "dismissed" })];
    state.ranks = [...ranks(12, [32, 31, 30, 29]), ...ranks(6, [19, 18, 17, 16])];

    const result = await runOutcomeReview();

    expect(result.written).toBe(0);
    expect(state.writes).toHaveLength(0);
  });

  test("does not write the same lesson twice", async () => {
    state.findings = [finding()];
    state.lessons.set("lesson_page-seo:meta-title-missing", {
      id: "lesson_page-seo:meta-title-missing",
    });
    state.ranks = [...ranks(12, [32, 31, 30, 29]), ...ranks(6, [19, 18, 17, 16])];

    const result = await runOutcomeReview();

    expect(result.written).toBe(0);
    expect(state.writes).toHaveLength(0);
  });
});

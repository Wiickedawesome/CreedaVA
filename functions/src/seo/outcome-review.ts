/**
 * Outcome review — turn resolved findings into lessons.
 *
 * The other skills answer "what is wrong". This one answers "did fixing it
 * help". It takes findings resolved at least a week ago, compares Search
 * Console rank history in the 14 days before and after the resolution, and
 * writes one `seo-lessons` document per finding.
 *
 * Zero Custom Search quota. Uses only data the rank-history skill already
 * stored, so it can run inside the Sunday synthesizer without a new schedule.
 *
 * This is measurement, not magic: a lesson says "the metric moved after the
 * fix", not "the fix caused the metric to move". The summary and evidence are
 * written that way on purpose.
 */

import { db } from "../admin";

const DAY_MS = 86_400_000;
const WINDOW_DAYS = 14;
const MIN_DAYS = 3;
const MEASURE_AFTER_MS = 7 * DAY_MS;
const MAX_CANDIDATES = 50;
const MAX_LESSONS = 500;
const gscLagMs = 2 * DAY_MS;

export type LessonOutcome = "improved" | "declined" | "flat";
export type LessonConfidence = "low" | "medium" | "high";

export interface OutcomeReviewResult {
  written: number;
  improved: number;
  declined: number;
  flat: number;
  skipped: number;
  summaries: string[];
}

interface RankRow {
  keyword: string;
  page: string;
  position: number;
  clicks: number;
  impressions: number;
  dayKey: string;
}

interface Metrics {
  days: number;
  clicks: number;
  impressions: number;
  position: number | null;
}

function asMs(value: unknown): number {
  if (!value) return 0;
  if (value instanceof Date) return value.getTime();
  if (typeof value === "string") {
    const parsed = new Date(value).getTime();
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (
    typeof value === "object" &&
    "toMillis" in value &&
    typeof (value as { toMillis: unknown }).toMillis === "function"
  ) {
    return (value as { toMillis: () => number }).toMillis();
  }
  return 0;
}

function dayKeyOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function normalizePath(value: string): string {
  const path = value.startsWith("http")
    ? (() => {
        try {
          return new URL(value).pathname;
        } catch {
          return value;
        }
      })()
    : value;

  const clean = path.split("?")[0].split("#")[0].replace(/\/+$/, "");
  return clean || "/";
}

function aggregate(rows: RankRow[]): Metrics {
  const days = new Set(rows.map((row) => row.dayKey));
  const impressions = rows.reduce((sum, row) => sum + row.impressions, 0);
  const clicks = rows.reduce((sum, row) => sum + row.clicks, 0);
  const weightedPosition = rows.reduce(
    (sum, row) => sum + row.position * row.impressions,
    0,
  );
  const position = impressions > 0
    ? weightedPosition / impressions
    : rows.length > 0
      ? rows.reduce((sum, row) => sum + row.position, 0) / rows.length
      : null;

  return { days: days.size, clicks, impressions, position };
}

function confidenceFor(before: Metrics, after: Metrics): LessonConfidence {
  const minDays = Math.min(before.days, after.days);
  const minImpressions = Math.min(before.impressions, after.impressions);
  if (minDays >= 10 && minImpressions >= 100) return "high";
  if (minDays >= 5) return "medium";
  return "low";
}

function formatPosition(value: number | null): string {
  return value === null ? "no position" : value.toFixed(1);
}

function buildSummary(
  action: string,
  target: string,
  outcome: LessonOutcome,
  before: Metrics,
  after: Metrics,
  positionDelta: number | null,
  clicksPct: number | null,
): string {
  const move = `position ${formatPosition(before.position)} → ${formatPosition(after.position)}`;
  const clicks = `clicks ${before.clicks} → ${after.clicks}${
    clicksPct === null ? "" : ` (${clicksPct > 0 ? "+" : ""}${clicksPct.toFixed(0)}%)`
  }`;

  if (outcome === "improved") {
    return `${action} on ${target} was followed by improvement: ${move}, ${clicks}.`;
  }
  if (outcome === "declined") {
    return `${action} on ${target} did not hold: ${move}, ${clicks}.`;
  }
  if (positionDelta !== null && Math.abs(positionDelta) < 1.5) {
    return `${action} on ${target} shows no clear change yet: ${move}, ${clicks}.`;
  }
  return `${action} on ${target} has mixed signals: ${move}, ${clicks}.`;
}

export async function runOutcomeReview(): Promise<OutcomeReviewResult> {
  const now = Date.now();
  const empty: OutcomeReviewResult = {
    written: 0,
    improved: 0,
    declined: 0,
    flat: 0,
    skipped: 0,
    summaries: [],
  };

  const [findingsSnap, lessonsSnap] = await Promise.all([
    db.collection("findings").where("status", "==", "resolved").limit(MAX_CANDIDATES * 4).get(),
    db.collection("seo-lessons").limit(MAX_LESSONS).get(),
  ]);

  const existing = new Set(lessonsSnap.docs.map((doc) => doc.id));
  const candidates = findingsSnap.docs
    .filter((doc) => {
      const data = doc.data();
      if (existing.has(`lesson_${doc.id}`)) return false;
      if (data.resolvedBy === "dismissed") return false;
      if (data.scope !== "page" && data.scope !== "keyword") return false;
      const resolvedAt = asMs(data.resolvedAt);
      return resolvedAt > 0 && now - resolvedAt >= MEASURE_AFTER_MS;
    })
    .slice(0, MAX_CANDIDATES);

  if (candidates.length === 0) return empty;

  const cutoffKey = dayKeyOf(now - 120 * DAY_MS);
  const rankSnap = await db
    .collection("rank-history")
    .where("dayKey", ">=", cutoffKey)
    .limit(8000)
    .get();

  const rows: RankRow[] = rankSnap.docs
    .map((doc) => doc.data() as Partial<RankRow>)
    .filter(
      (row): row is RankRow =>
        typeof row.keyword === "string" &&
        typeof row.page === "string" &&
        typeof row.position === "number" &&
        row.position > 0 &&
        typeof row.dayKey === "string",
    )
    .map((row) => ({
      keyword: row.keyword,
      page: row.page,
      position: row.position,
      clicks: typeof row.clicks === "number" ? row.clicks : 0,
      impressions: typeof row.impressions === "number" ? row.impressions : 0,
      dayKey: row.dayKey,
    }));

  const result: OutcomeReviewResult = { ...empty };

  for (const doc of candidates) {
    const finding = doc.data();
    const resolvedAt = asMs(finding.resolvedAt);
    const scope = finding.scope as "page" | "keyword";
    const target = String(finding.target ?? "");
    if (!target) {
      result.skipped++;
      continue;
    }

    const matches = rows.filter((row) =>
      scope === "page"
        ? normalizePath(row.page) === normalizePath(target)
        : row.keyword.toLowerCase() === target.toLowerCase(),
    );

    const beforeStart = dayKeyOf(resolvedAt - WINDOW_DAYS * DAY_MS);
    const beforeEnd = dayKeyOf(resolvedAt);
    const afterStart = dayKeyOf(resolvedAt);
    const afterEnd = dayKeyOf(Math.min(resolvedAt + WINDOW_DAYS * DAY_MS, now - gscLagMs));

    const before = aggregate(
      matches.filter((row) => row.dayKey >= beforeStart && row.dayKey < beforeEnd),
    );
    const after = aggregate(
      matches.filter((row) => row.dayKey > afterStart && row.dayKey <= afterEnd),
    );

    if (before.days < MIN_DAYS || after.days < MIN_DAYS) {
      result.skipped++;
      continue;
    }

    const positionDelta = before.position !== null && after.position !== null
      ? before.position - after.position
      : null;
    const clicksPct = before.clicks > 0
      ? ((after.clicks - before.clicks) / before.clicks) * 100
      : null;

    let outcome: LessonOutcome = "flat";
    if (positionDelta !== null && positionDelta >= 1.5) {
      outcome = "improved";
    } else if (positionDelta !== null && positionDelta <= -1.5) {
      outcome = "declined";
    } else if (clicksPct !== null && clicksPct >= 15) {
      outcome = "improved";
    } else if (clicksPct !== null && clicksPct <= -15) {
      outcome = "declined";
    }

    const action = finding.resolvedBy === "fix-applied"
      ? `Fixing ${finding.code}`
      : `The ${finding.code} issue clearing`;
    const summary = buildSummary(
      action,
      target,
      outcome,
      before,
      after,
      positionDelta,
      clicksPct,
    );
    const evidence = `${before.days} days before vs ${after.days} days after resolution; ${after.impressions} impressions after; impressions-weighted average position.`;

    await db.collection("seo-lessons").doc(`lesson_${doc.id}`).set(
      {
        findingId: doc.id,
        skill: finding.skill ?? null,
        code: finding.code ?? null,
        scope,
        target,
        severity: finding.severity ?? null,
        action: finding.resolvedBy ?? "resolved",
        resolvedAt: new Date(resolvedAt).toISOString(),
        measuredAt: new Date().toISOString(),
        windowDays: WINDOW_DAYS,
        outcome,
        confidence: confidenceFor(before, after),
        before,
        after,
        delta: {
          position: positionDelta,
          clicks: after.clicks - before.clicks,
          impressions: after.impressions - before.impressions,
          clicksPct,
        },
        summary,
        evidence,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      { merge: true },
    );

    result.written++;
    result[outcome]++;
    if (result.summaries.length < 3) result.summaries.push(summary);
  }

  return result;
}

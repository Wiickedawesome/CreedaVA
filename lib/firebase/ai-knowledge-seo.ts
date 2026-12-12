/**
 * Live SEO knowledge — the SEO agent's current findings and trends.
 *
 * The scheduled SEO agent is the writer: it records findings, keyword gaps,
 * runs, and a weekly digest. This module is the reader. It turns those records
 * into retrieval passages so Creeda AI can answer from current site health
 * instead of only published marketing copy.
 *
 * Kept separate from the static/blog index because the data changes weekly (or
 * daily) and deserves a much shorter cache.
 */

import { fetchAll, where, orderBy, limit } from "@/lib/firebase/firestore";
import { ADMIN_ROUTE_ALIASES } from "@/lib/utils/admin-route-aliases";
import type { KnowledgeSource } from "@/lib/types/ai";

const SEO_CACHE_TTL_MS = 2 * 60 * 1000;
const MAX_OPEN_FINDINGS = 30;
const MAX_RESOLVED_FINDINGS = 20;
const MAX_REPORT_DOCS = 10;
const MAX_SEO_REPORTS = 3;
const MAX_AGENT_RUNS = 12;
const MAX_KEYWORD_GAPS = 15;
const MAX_LESSONS = 15;

let seoCache: { fetchedAt: number; sources: KnowledgeSource[] } | null = null;

function toMillis(value: unknown): number {
  if (!value) return 0;
  if (value instanceof Date) return value.getTime();
  if (typeof value === "string") {
    const parsed = new Date(value).getTime();
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof value === "object" && "toMillis" in value) {
    return (value as { toMillis: () => number }).toMillis();
  }
  if (typeof value === "object" && "seconds" in value) {
    return (value as { seconds: number }).seconds * 1000;
  }
  return 0;
}

function shortDate(value: unknown): string {
  const ms = toMillis(value);
  return ms ? new Date(ms).toISOString().slice(0, 10) : "unknown date";
}

function textField(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  return typeof value === "string" ? value.trim() : "";
}

function numberField(record: Record<string, unknown>, key: string): number {
  const value = record[key];
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function severityScore(severity: string): number {
  if (severity === "high") return 3;
  if (severity === "medium") return 2;
  return 1;
}

const SUMMARY_KEYS = [
  "audits",
  "gaps",
  "citations",
  "prospects",
  "ranks",
  "schemaInjected",
  "findingsWritten",
  "briefsWritten",
  "outreachWritten",
  "lessons",
] as const;

/** Flatten the weekly digest's nested counters into one readable line. */
function summarizeCounters(summary: Record<string, unknown>): string {
  return SUMMARY_KEYS.map((key) => {
    const value = summary[key];
    if (typeof value === "number") return `${key} ${value}`;
    if (value && typeof value === "object") {
      const nested = Object.entries(value as Record<string, unknown>)
        .filter((entry): entry is [string, number] => typeof entry[1] === "number")
        .map(([name, count]) => `${name} ${count}`)
        .join(", ");
      if (nested) return `${key} ${nested}`;
    }
    return "";
  })
    .filter(Boolean)
    .join("; ");
}

/** Compare two digests so the assistant can describe momentum, not just totals. */
function counterDelta(
  current: Record<string, unknown>,
  previous: Record<string, unknown>,
): string {
  return SUMMARY_KEYS.map((key) => {
    const now = current[key];
    const before = previous[key];
    if (typeof now !== "number" || typeof before !== "number" || now === before) {
      return "";
    }
    const change = now - before;
    return `${key} ${change > 0 ? "+" : ""}${change}`;
  })
    .filter(Boolean)
    .join("; ");
}

function buildSeoInsightSources(
  findings: (Record<string, unknown> & { id: string })[],
  resolvedFindings: (Record<string, unknown> & { id: string })[],
  reports: (Record<string, unknown> & { id: string })[],
  runs: (Record<string, unknown> & { id: string })[],
  gaps: (Record<string, unknown> & { id: string })[],
  lessons: (Record<string, unknown> & { id: string })[],
): KnowledgeSource[] {
  const sources: KnowledgeSource[] = [];

  for (const finding of findings
    .filter((finding) => textField(finding, "message"))
    .sort(
      (a, b) =>
        severityScore(textField(b, "severity")) -
          severityScore(textField(a, "severity")) ||
        toMillis(b.lastSeenAt) - toMillis(a.lastSeenAt),
    )) {
    const severity = textField(finding, "severity") || "medium";
    const skill = textField(finding, "skill");
    const code = textField(finding, "code");
    const target = textField(finding, "target");
    const evidence = textField(finding, "evidence");

    sources.push({
      id: `seo-finding:${finding.id}`,
      title: `SEO ${severity} finding — ${code || skill || "issue"}${target ? ` on ${target}` : ""}`,
      url: ADMIN_ROUTE_ALIASES.seoAudits,
      kind: "seo",
      text: `${textField(finding, "message")} Target: ${target || "site-wide"}. Skill: ${skill || "unknown"}.${
        evidence ? ` Evidence: ${evidence}.` : ""
      } First detected ${shortDate(finding.detectedAt ?? finding.lastSeenAt)}.`,
      keywords: [
        "seo",
        "audit",
        "finding",
        "findings",
        "issue",
        "issues",
        "problem",
        "problems",
        "fix",
        "technical",
        "on-page",
        "metadata",
        skill,
        code,
        target,
      ].filter(Boolean),
    });
  }

  for (const finding of resolvedFindings
    .filter((finding) => textField(finding, "message"))
    .sort((a, b) => toMillis(b.resolvedAt) - toMillis(a.resolvedAt))) {
    const skill = textField(finding, "skill");
    const code = textField(finding, "code");
    const target = textField(finding, "target");

    sources.push({
      id: `seo-resolved:${finding.id}`,
      title: `Resolved SEO finding — ${code || skill || "issue"}${target ? ` on ${target}` : ""}`,
      url: ADMIN_ROUTE_ALIASES.seoAudits,
      kind: "seo",
      text: `${textField(finding, "message")} This was resolved on ${shortDate(
        finding.resolvedAt ?? finding.lastSeenAt,
      )} by ${textField(finding, "resolvedBy") || "the agent or an admin"}. Target: ${
        target || "site-wide"
      }.`,
      keywords: [
        "seo",
        "resolved",
        "fixed",
        "done",
        "history",
        "past",
        "improved",
        "audit",
        skill,
        code,
        target,
      ].filter(Boolean),
    });
  }

  for (const lesson of lessons) {
    const summary = textField(lesson, "summary");
    if (!summary) continue;
    const outcome = textField(lesson, "outcome") || "flat";
    const target = textField(lesson, "target");
    const code = textField(lesson, "code");
    const confidence = textField(lesson, "confidence") || "low";
    const evidence = textField(lesson, "evidence");

    sources.push({
      id: `seo-lesson:${lesson.id}`,
      title: `SEO lesson — ${outcome} after ${code || "a fix"} on ${target || "the site"}`,
      url: ADMIN_ROUTE_ALIASES.seoAgent,
      kind: "seo",
      text: `${summary} Confidence: ${confidence}.${evidence ? ` ${evidence}` : ""}`,
      keywords: [
        "seo",
        "lesson",
        "lessons",
        "learn",
        "learned",
        "outcome",
        "result",
        "results",
        "worked",
        "improved",
        "declined",
        "flat",
        "remember",
        code,
        target,
      ].filter(Boolean),
    });
  }

  const sortedReports = reports
    .slice()
    .sort((a, b) => toMillis(b.generatedAt) - toMillis(a.generatedAt))
    .slice(0, MAX_SEO_REPORTS);

  for (const [index, report] of sortedReports.entries()) {
    const summary = report.summary;
    const counters =
      summary && typeof summary === "object"
        ? summarizeCounters(summary as Record<string, unknown>)
        : "";
    const previous = sortedReports[index + 1]?.summary;
    const delta =
      summary && typeof summary === "object" && previous && typeof previous === "object"
        ? counterDelta(
            summary as Record<string, unknown>,
            previous as Record<string, unknown>,
          )
        : "";

    sources.push({
      id: `seo-report:${report.id}`,
      title: `SEO weekly digest — ${shortDate(report.generatedAt)}`,
      url: ADMIN_ROUTE_ALIASES.seoAgent,
      kind: "seo",
      text: `Creeda's SEO agent synthesizer ran for the week ending ${shortDate(
        report.generatedAt,
      )}. Results: ${counters || "no counters recorded"}.${
        delta ? ` Change vs the previous digest: ${delta}.` : ""
      } The synthesizer turns findings into content briefs, outreach drafts, schema fixes, internal links, and a weekly report.`,
      keywords: [
        "seo",
        "weekly",
        "digest",
        "report",
        "reports",
        "agent",
        "progress",
        "summary",
        "work",
        "synthesizer",
      ],
    });
  }

  const latestRunBySkill = new Map<string, Record<string, unknown> & { id: string }>();
  for (const run of runs) {
    const skill = textField(run, "skill");
    if (!skill) continue;
    const prior = latestRunBySkill.get(skill);
    if (
      !prior ||
      toMillis(run.finishedAt ?? run.startedAt) >
        toMillis(prior.finishedAt ?? prior.startedAt)
    ) {
      latestRunBySkill.set(skill, run);
    }
  }

  for (const [skill, run] of latestRunBySkill) {
    const status = textField(run, "status") || "unknown";
    if (status === "in-progress") continue;
    const summary = run.summary;
    const counters =
      summary && typeof summary === "object"
        ? summarizeCounters(summary as Record<string, unknown>)
        : "";

    sources.push({
      id: `seo-run:${run.id}`,
      title: `SEO agent — ${skill} last run`,
      url: ADMIN_ROUTE_ALIASES.seoAgent,
      kind: "seo",
      text: `The ${skill} skill last finished ${status} on ${shortDate(
        run.finishedAt ?? run.startedAt,
      )}, producing ${numberField(run, "findings")} findings across ${numberField(
        run,
        "queriesUsed",
      )} search queries.${counters ? ` ${counters}.` : ""}`,
      keywords: [
        "seo",
        "agent",
        "automation",
        "run",
        "runs",
        "status",
        "last",
        "schedule",
        "skill",
        skill,
      ],
    });
  }

  for (const gap of gaps
    .slice()
    .sort((a, b) => numberField(b, "priority") - numberField(a, "priority"))
    .slice(0, MAX_KEYWORD_GAPS)) {
    const keyword = textField(gap, "keyword");
    if (!keyword) continue;
    const type = textField(gap, "type");
    const priority = numberField(gap, "priority");
    const cluster = textField(gap, "cluster");
    const volume = gap.volume;
    const volumeNote =
      typeof volume === "number" ? ` Roughly ${volume} searches a month.` : "";
    const clusterNote = cluster ? ` Shares a SERP with other terms in cluster ${cluster}.` : "";

    // Discovery gaps come from the SERP, not from Search Console: the site ranks
    // for nothing here yet, which is exactly why they are worth answering.
    if (type === "discovery") {
      const winnability = (gap.winnability ?? {}) as Record<string, unknown>;
      const band = textField(winnability, "band") || "unjudged";
      const reason = textField(winnability, "reason");

      sources.push({
        id: `seo-discovered:${gap.id}`,
        title: `SEO discovered keyword — "${keyword}" (${band})`,
        url: ADMIN_ROUTE_ALIASES.seoOpportunities,
        kind: "seo",
        text: `"${keyword}" was found by zero-impression discovery, not by Search Console, so the site does not rank for it yet. The SERP looks ${band}${
          reason ? `: ${reason}` : ""
        }.${volumeNote}${clusterNote} Priority ${priority || 50}.`,
        keywords: [
          "seo",
          "keyword",
          "discovery",
          "discovered",
          "opportunity",
          "opportunities",
          "long",
          "tail",
          "zero",
          "impressions",
          "winnable",
          "competition",
          "cluster",
          "volume",
          keyword,
        ],
      });
      continue;
    }

    const position = numberField(gap, "currentPosition");
    const impressions = numberField(gap, "impressions");
    const rankingPage = textField(gap, "rankingPage");

    sources.push({
      id: `seo-gap:${gap.id}`,
      title: `SEO keyword opportunity — "${keyword}"${position ? ` at #${position}` : ""}`,
      url: ADMIN_ROUTE_ALIASES.seoOpportunities,
      kind: "seo",
      text: `"${keyword}" is a striking-distance opportunity${
        position ? ` at position ${position}` : ""
      } with ${impressions} Search Console impressions${
        rankingPage ? `, ranking page ${rankingPage}` : ""
      }. Priority ${priority || 50}.`,
      keywords: [
        "seo",
        "keyword",
        "opportunity",
        "opportunities",
        "ranking",
        "position",
        "striking",
        "gap",
        "content",
        keyword,
      ],
    });
  }

  return sources;
}

export async function loadSeoInsightSources(): Promise<KnowledgeSource[]> {
  if (seoCache && Date.now() - seoCache.fetchedAt < SEO_CACHE_TTL_MS) {
    return seoCache.sources;
  }

  const [findings, resolvedFindings, reports, runs, gaps, lessons] = await Promise.all([
    fetchAll<Record<string, unknown>>(
      "findings",
      where("status", "==", "open"),
      limit(MAX_OPEN_FINDINGS),
    ).catch(() => []),
    fetchAll<Record<string, unknown>>(
      "findings",
      where("status", "==", "resolved"),
      limit(MAX_RESOLVED_FINDINGS),
    ).catch(() => []),
    fetchAll<Record<string, unknown>>(
      "reports",
      where("kind", "==", "seo-weekly"),
      limit(MAX_REPORT_DOCS),
    ).catch(() => []),
    fetchAll<Record<string, unknown>>(
      "agent-runs",
      orderBy("startedAt", "desc"),
      limit(MAX_AGENT_RUNS),
    ).catch(() => []),
    fetchAll<Record<string, unknown>>(
      "keyword-gaps",
      // Both measured kinds, newest-priority first. Filtering by type in memory
      // avoids a (type, priority) composite index, same pattern as the rest of
      // this file.
      orderBy("priority", "desc"),
      limit(MAX_KEYWORD_GAPS * 3),
    ).catch(() => []),
    fetchAll<Record<string, unknown>>(
      "seo-lessons",
      orderBy("measuredAt", "desc"),
      limit(MAX_LESSONS),
    ).catch(() => []),
  ]);

  const sources = buildSeoInsightSources(
    findings,
    resolvedFindings,
    reports,
    runs,
    gaps,
    lessons,
  );
  seoCache = { fetchedAt: Date.now(), sources };
  return sources;
}

/** Drop the cached SEO index. Used by tests and after an agent run. */
export function clearSeoCache(): void {
  seoCache = null;
}

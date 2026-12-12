"use client";

import React, { useMemo, useState } from "react";
import { useCollection } from "@/hooks/useCollection";
import { DashboardSection, StatCard, StatusBadge, useToast, LoadError } from "@/components/admin";
import { Button } from "@/components/ui";
import type { LessonOutcome, SeoLesson } from "@/lib/types/seo-agent";
import { cloudSeoAgentRun, type SeoAgentSkill } from "@/lib/firebase/cloud-functions";

interface AgentRun {
  id: string;
  skill: SeoAgentSkill;
  source: "scheduled" | "manual" | "chat";
  status: "in-progress" | "completed" | "partial" | "error" | "skipped";
  startedAt?: { seconds: number } | string;
  finishedAt?: { seconds: number } | string;
  queriesUsed?: number;
  findings?: number;
  summary?: Record<string, unknown>;
  error?: string;
}

const SKILLS: { skill: SeoAgentSkill; label: string; weekday: string; cost: string }[] = [
  { skill: "onpage-audit", label: "On-page audit", weekday: "Mon", cost: "0 search queries" },
  { skill: "rank-history", label: "Rank history snapshot", weekday: "Mon", cost: "0 search queries" },
  { skill: "keyword-gaps", label: "Keyword gaps", weekday: "Tue", cost: "~80 search queries" },
  { skill: "citation-audit", label: "Citation audit (AIO/GEO)", weekday: "Wed", cost: "~80 search queries" },
  // Runs on schedule (seoAgentWedSerp) but was missing from this list, so the
  // rotation claimed eight skills while nine were firing.
  { skill: "serp-analysis", label: "SERP analysis", weekday: "Wed", cost: "~11 search queries" },
  { skill: "backlinks-resources", label: "Backlink prospects (resources)", weekday: "Thu", cost: "~80 search queries" },
  { skill: "backlinks-competitor", label: "Competitor mentions", weekday: "Fri", cost: "~80 search queries" },
  { skill: "brand-mentions", label: "Unlinked brand mentions", weekday: "Sat", cost: "~4 search queries" },
  { skill: "keyword-discovery", label: "Keyword discovery (zero-impression)", weekday: "Tue", cost: "~24 search queries" },
  { skill: "synthesizer", label: "Weekly synthesizer + email", weekday: "Sun", cost: "0 search queries (Gemini-only)" },
];

/**
 * A run left `in-progress` past the lock window is not running — the instance
 * was killed before it could write a terminal status. Without this, a dead run
 * reads as "working right now" indefinitely (measured: 42 hours on 2026-12-01).
 */
const STALE_RUN_MS = 60 * 60 * 1000;

function displayStatus(run: AgentRun): AgentRun["status"] | "stalled" {
  if (run.status !== "in-progress") return run.status;
  const started =
    typeof run.startedAt === "object" && run.startedAt?.seconds
      ? run.startedAt.seconds * 1000
      : new Date((run.startedAt as string) ?? 0).getTime();
  return Date.now() - started > STALE_RUN_MS ? "stalled" : "in-progress";
}

const lessonVariant: Record<LessonOutcome, "success" | "warning" | "default"> = {
  improved: "success",
  declined: "warning",
  flat: "default",
};

const statusVariant: Record<string, "default" | "success" | "warning" | "error" | "info"> = {
  completed: "success",
  ok: "success",
  partial: "warning",
  "in-progress": "info",
  skipped: "default",
  error: "error",
  locked: "warning",
  killswitch: "error",
  stalled: "error",
};

function fmtDate(v: AgentRun["startedAt"]): string {
  if (!v) return "—";
  if (typeof v === "string") return new Date(v).toLocaleString();
  if (typeof v === "object" && v.seconds) return new Date(v.seconds * 1000).toLocaleString();
  return "—";
}

function AgentLessons() {
  const { data: lessons, loading, error } = useCollection<SeoLesson>("seo-lessons", {
    orderByField: "measuredAt",
    orderDirection: "desc",
  });

  return (
    <DashboardSection title="What worked">
      {loading ? (
        <p className="text-sm text-gray-60">Loading lessons…</p>
      ) : error ? (
        <p className="text-sm text-gray-60">Lessons are unavailable right now.</p>
      ) : lessons.length === 0 ? (
        <p className="text-sm text-gray-60">
          Lessons appear about a week after a finding is fixed, once Search Console has enough data to compare.
        </p>
      ) : (
        <div className="space-y-3">
          {lessons.slice(0, 5).map((lesson) => (
            <div key={lesson.id} className="p-4 rounded-lg border border-border bg-card">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge
                  status={lesson.outcome}
                  variant={lessonVariant[lesson.outcome] ?? "default"}
                />
                <span className="text-xs text-gray-50">
                  {lesson.confidence} confidence • {lesson.windowDays}-day window •{" "}
                  {new Date(lesson.measuredAt).toLocaleDateString()}
                </span>
              </div>
              <p className="mt-2 text-sm text-foreground">{lesson.summary}</p>
            </div>
          ))}
        </div>
      )}
    </DashboardSection>
  );
}

export function SeoAgentDashboard({ view = "agent" }: { view?: "agent" | "runs" }) {
  const { data: runs, loading, error, refetch } = useCollection<AgentRun>("agent-runs", {
    orderByField: "startedAt",
    orderDirection: "desc",
  });
  const { toast } = useToast();
  const [running, setRunning] = useState<SeoAgentSkill | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [cutoff] = useState<number>(() => Date.now() - 7 * 86_400_000);

  const stats = useMemo(() => {
    const last7 = runs.filter((r) => {
      const d =
        typeof r.startedAt === "object" && r.startedAt?.seconds
          ? r.startedAt.seconds * 1000
          : new Date((r.startedAt as string) ?? 0).getTime();
      return d > cutoff;
    });
    return {
      total: last7.length,
      completed: last7.filter((r) => r.status === "completed").length,
      partial: last7.filter((r) => r.status === "partial").length,
      errors: last7.filter((r) => r.status === "error").length,
      findings: last7.reduce((s, r) => s + (r.findings ?? 0), 0),
      queriesUsed: last7.reduce((s, r) => s + (r.queriesUsed ?? 0), 0),
    };
  }, [runs, cutoff]);

  async function handleRun(skill: SeoAgentSkill, force = false) {
    setRunning(skill);
    try {
      const result = await cloudSeoAgentRun(skill, { force });
      if (result.status === "locked") {
        toast(`${skill} is already running. Use Force to override.`, "info");
      } else if (result.status === "killswitch") {
        toast("Kill switch is enabled \u2014 toggle it off in Settings.", "error");
      } else if (result.status === "error") {
        toast(result.error ?? "Run failed.", "error");
      } else {
        toast(
          `${skill}: ${result.status} \u2014 ${result.result?.findings ?? 0} findings, ${result.result?.queriesUsed ?? 0} queries used.`,
          "success",
        );
      }
      // The callable writes run docs server-side; refresh to reflect new stats/runs immediately.
      refetch();
      setTimeout(() => refetch(), 1200);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Run failed.", "error");
    } finally {
      setRunning(null);
    }
  }

  async function handleRefresh() {
    setRefreshing(true);
    try {
      refetch();
      // Brief delay so the spinner is visible and the fetch can land.
      await new Promise((r) => setTimeout(r, 600));
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <div>
      {error && (
        <div className="mb-4">
          <LoadError
            message={
              view === "agent"
                ? `${error} — run history is unavailable, so the figures below do not reflect the agent.`
                : `${error} — run history is unavailable.`
            }
            onRetry={refetch}
          />
        </div>
      )}
      {view === "agent" && (
        <>
          <DashboardSection title="Last 7 days">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
              <StatCard label="Runs" value={error ? "—" : stats.total} />
              <StatCard label="Completed" value={error ? "—" : stats.completed} />
              <StatCard label="Findings" value={error ? "—" : stats.findings} />
              <StatCard label="Search queries used" value={error ? "—" : stats.queriesUsed} />
            </div>
          </DashboardSection>

          <DashboardSection title="Skill rotation">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {SKILLS.map((s) => (
                <div key={s.skill} className="p-4 rounded-lg border border-border bg-card flex items-center justify-between">
                  <div>
                    <div className="text-sm font-medium text-foreground">{s.label}</div>
                    <div className="text-xs text-gray-50">
                      {s.weekday} • {s.cost}
                    </div>
                  </div>
                  <Button onClick={() => handleRun(s.skill)} disabled={running !== null}>
                    {running === s.skill ? "Running…" : "Run now"}
                  </Button>
                </div>
              ))}
            </div>
          </DashboardSection>

          <AgentLessons />
        </>
      )}
      {view === "runs" && (
        <DashboardSection
          title="Last 30 runs"
          action={
            <Button variant="outline" onClick={handleRefresh} disabled={refreshing}>
              {refreshing ? "Refreshing…" : "Refresh"}
            </Button>
          }
        >
          {loading ? (
            <p className="text-sm text-gray-60">Loading…</p>
          ) : runs.length === 0 ? (
            <p className="text-sm text-gray-60">No runs yet. Start a skill from the Agent tab.</p>
          ) : (
            <div className="overflow-x-auto bg-card rounded-lg border border-border">
              <table className="min-w-full text-sm">
                <thead className="bg-gray-10 text-left text-gray-70">
                  <tr>
                    <th className="px-3 py-2">Skill</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">Source</th>
                    <th className="px-3 py-2">Started</th>
                    <th className="px-3 py-2">Findings</th>
                    <th className="px-3 py-2">Queries</th>
                  </tr>
                </thead>
                <tbody>
                  {runs.slice(0, 30).map((r) => (
                    <tr key={r.id} className="border-t border-border">
                      <td className="px-3 py-2 font-mono text-xs">{r.skill}</td>
                      <td className="px-3 py-2">
                        <StatusBadge status={displayStatus(r)} variant={statusVariant[displayStatus(r)] ?? "default"} />
                      </td>
                      <td className="px-3 py-2">{r.source}</td>
                      <td className="px-3 py-2">{fmtDate(r.startedAt)}</td>
                      <td className="px-3 py-2">{r.findings ?? 0}</td>
                      <td className="px-3 py-2">{r.queriesUsed ?? 0}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </DashboardSection>
      )}
    </div>
  );
}

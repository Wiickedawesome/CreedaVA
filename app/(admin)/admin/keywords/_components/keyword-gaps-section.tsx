"use client";

import React, { useMemo, useState } from "react";
import { useCollection } from "@/hooks/useCollection";
import { useFindings } from "@/hooks/useFindings";
import { PageHeader, DashboardSection, StatusBadge, useToast, StatCard, LoadError } from "@/components/admin";
import { InlineFinding } from "@/components/admin/inline-finding";
import { Button } from "@/components/ui";
import { setFindingStatus } from "@/lib/firebase/findings";
import { mapFindingsByTarget, targetKey } from "@/lib/types/findings";
import type { SEOKeyword } from "@/lib/types/content";

type GapType = "striking-distance" | "low-ctr" | "competitor-only" | "discovery";

interface KeywordWinnability {
  score: number;
  band: "winnable" | "contested" | "unwinnable";
  reason: string;
}

interface KeywordGap {
  id: string;
  keyword: string;
  type: GapType;
  priority?: number;
  // striking-distance / low-ctr
  currentPosition?: number;
  impressions?: number;
  clicks?: number;
  ctr?: number;
  rankingPage?: string;
  // competitor-only
  competitorPages?: { domain: string; url: string }[];
  // discovery
  seed?: string;
  modifier?: string;
  winnability?: KeywordWinnability;
  volume?: number | null;
  volumeSource?: "ads" | "unavailable";
  cluster?: string | null;
  serpFeatures?: { faq?: number; infobox?: number; videos?: number; discussions?: number; news?: number };
  /** `rank-history` writes `started-ranking`; absent means still discovered. */
  status?: "started-ranking";
  firstRankedAt?: string;
  firstPosition?: number;
  firstRankedPage?: string;
  capturedAt?: string;
  updatedAt?: string;
}

const TYPE_LABEL: Record<GapType, string> = {
  "striking-distance": "Striking distance",
  "low-ctr": "Low CTR",
  "competitor-only": "Competitor-only",
  discovery: "Discovered",
};

const TYPE_DESCRIPTION: Record<GapType, string> = {
  "striking-distance": "Already ranking on page 2 (positions 11–30) — small content lifts could push them to page 1.",
  "low-ctr": "Getting impressions but few clicks — usually a title or meta description problem.",
  "competitor-only": "Known competitor pages rank for these queries but CreedaVA doesn't appear at all.",
  discovery:
    "Found by probing the SERP, not by Search Console — the site does not rank for these yet. That is exactly why they exist.",
};

const BAND_VARIANT: Record<KeywordWinnability["band"], "success" | "warning" | "error"> = {
  winnable: "success",
  contested: "warning",
  unwinnable: "error",
};

const TYPE_VARIANT: Record<GapType, "info" | "warning" | "default"> = {
  "striking-distance": "info",
  "low-ctr": "warning",
  "competitor-only": "default",
  discovery: "info",
};

export default function KeywordGapsSection() {
  const { data: gaps, loading, error, refetch } = useCollection<KeywordGap>("keyword-gaps", {
    orderByField: "priority",
    orderDirection: "desc",
  });
  const { data: existingKeywords, add: addKeyword } = useCollection<SEOKeyword>("keywords");
  // The finding is the agent's verdict on a gap that already exists here; it is
  // joined by keyword rather than rendered as a second, parallel list.
  const { findings, refetch: refetchFindings } = useFindings({
    scope: "keyword",
    skills: ["keyword-gaps"],
  });
  const findingsByKeyword = useMemo(() => mapFindingsByTarget(findings, "keyword"), [findings]);
  const { toast } = useToast();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [filter, setFilter] = useState<GapType | "all">("all");

  const tracked = useMemo(
    () => new Set(existingKeywords.map((k) => k.keyword.toLowerCase())),
    [existingKeywords],
  );

  const counts = useMemo(() => {
    const c = {
      all: gaps.length,
      "striking-distance": 0,
      "low-ctr": 0,
      "competitor-only": 0,
      discovery: 0,
    } as Record<string, number>;
    for (const g of gaps) c[g.type] = (c[g.type] ?? 0) + 1;
    return c;
  }, [gaps]);

  const filtered = useMemo(() => {
    if (filter === "all") return gaps;
    return gaps.filter((g) => g.type === filter);
  }, [gaps, filter]);

  async function trackKeyword(gap: KeywordGap) {
    if (tracked.has(gap.keyword.toLowerCase())) {
      toast("Already tracked");
      return;
    }
    setBusyId(gap.id);
    try {
      await addKeyword({
        keyword: gap.keyword,
        searchIntent: "informational",
        // A discovered keyword was never measured, and a striking-distance one
        // was measured by position, not by difficulty. Only Search Console
        // position may claim low/medium/high, so neither of these guesses.
        difficulty:
          gap.type === "striking-distance" ? "low" : "unverified",
        suggestedTitle: gap.rankingPage
          ? `Improve "${gap.keyword}" on ${gap.rankingPage}`
          : `Target keyword: ${gap.keyword}`,
        tracked: true,
      });
      toast(`Now tracking "${gap.keyword}"`);

      // Tracking is the fix for this gap, so close the agent's finding too.
      // If this fails the keyword is still tracked — say so rather than throwing.
      const openFinding = (findingsByKeyword.get(targetKey(gap.keyword)) ?? []).find(
        (finding) => finding.status === "open",
      );
      if (openFinding) {
        try {
          await setFindingStatus(openFinding.id, "resolved", "tracked");
          refetchFindings();
        } catch (err) {
          console.warn("[keyword-gaps] could not close the finding:", err);
        }
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to track", "error");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        as="h2"
        title="Keyword gaps"
        description="Written by the agent's keyword skills: real Search Console queries (striking distance, low CTR, competitor-only) and zero-impression discovery, which probes the SERP for terms the site does not rank for yet. Track a gap to add it to the keyword list, which the agent then reads on every run."
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="Striking distance" value={counts["striking-distance"] ?? 0} />
        <StatCard label="Low CTR" value={counts["low-ctr"] ?? 0} />
        <StatCard label="Competitor-only" value={counts["competitor-only"] ?? 0} />
        <StatCard label="Discovered" value={counts.discovery ?? 0} />
      </div>

      <div className="flex flex-wrap gap-2">
        {(["all", "striking-distance", "low-ctr", "competitor-only", "discovery"] as const).map((t) => (
          <Button
            key={t}
            size="sm"
            variant={filter === t ? "primary" : "outline"}
            onClick={() => setFilter(t)}
          >
            {t === "all" ? `All (${counts.all})` : `${TYPE_LABEL[t]} (${counts[t] ?? 0})`}
          </Button>
        ))}
      </div>

      <DashboardSection title="Findings">
        {loading ? (
          <p className="text-sm text-gray-60">Loading…</p>
        ) : error ? (
          <LoadError message={error} onRetry={refetch} />
        ) : filtered.length === 0 ? (
          <p className="text-sm text-gray-60">
            No gaps yet. The <strong>keyword-gaps</strong> skill runs Tuesdays and needs tracked
            keywords plus Search Console data; <strong>keyword-discovery</strong> runs right after
            it and needs neither. Run either from the SEO Hub → Agent tab.
          </p>
        ) : (
          <div className="space-y-3">
            {filtered.map((g) => {
              const alreadyTracked = tracked.has(g.keyword.toLowerCase());
              return (
                <div key={g.id} className="bg-card rounded-lg border border-border p-4">
                  <div className="flex items-start justify-between gap-3 mb-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <h3 className="text-base font-semibold text-foreground truncate">{g.keyword}</h3>
                        <StatusBadge
                          status={TYPE_LABEL[g.type]}
                          variant={TYPE_VARIANT[g.type]}
                        />
                        {g.type === "discovery" && g.winnability && (
                          <StatusBadge
                            status={g.winnability.band}
                            variant={BAND_VARIANT[g.winnability.band]}
                          />
                        )}
                      </div>
                      <div className="text-xs text-gray-50">{TYPE_DESCRIPTION[g.type]}</div>
                    </div>
                    {typeof g.priority === "number" && (
                      <StatusBadge
                        status={`P${g.priority}`}
                        variant={g.priority > 70 ? "error" : g.priority > 40 ? "warning" : "default"}
                      />
                    )}
                  </div>

                  {(g.type === "striking-distance" || g.type === "low-ctr") && (
                    <div className="text-xs text-gray-60 mb-2">
                      pos {g.currentPosition?.toFixed(1) ?? "—"} • {g.impressions ?? 0} impressions
                      {typeof g.clicks === "number" && ` • ${g.clicks} clicks`}
                      {typeof g.ctr === "number" && ` • CTR ${(g.ctr * 100).toFixed(1)}%`}
                      {g.rankingPage && (
                        <>
                          {" • page "}
                          <code>{g.rankingPage}</code>
                        </>
                      )}
                    </div>
                  )}

                  {g.type === "discovery" && (
                    <div className="text-xs text-gray-60 mb-2 space-y-1">
                      {g.winnability && <p>{g.winnability.reason}</p>}
                      <p>
                        {typeof g.volume === "number"
                          ? `~${g.volume} searches/mo`
                          : g.volumeSource === "unavailable"
                            ? "Volume unavailable (Ads lookup failed)"
                            : "Volume not looked up"}
                        {g.cluster ? ` • cluster ${g.cluster}` : ""}
                        {g.seed ? ` • ${g.modifier} of "${g.seed}"` : ""}
                      </p>
                      {g.status === "started-ranking" && (
                        <p className="text-success-text">
                          Started ranking{g.firstRankedAt ? ` on ${new Date(g.firstRankedAt).toLocaleDateString()}` : ""}
                          {typeof g.firstPosition === "number" ? ` at position ${g.firstPosition.toFixed(1)}` : ""}
                          {g.firstRankedPage ? ` (${g.firstRankedPage})` : ""} — this bet paid off.
                        </p>
                      )}
                    </div>
                  )}

                  {g.type === "competitor-only" && g.competitorPages && g.competitorPages.length > 0 && (
                    <ul className="text-xs text-gray-60 mb-2 space-y-0.5">
                      {g.competitorPages.slice(0, 5).map((p, i) => (
                        <li key={i}>
                          <span className="font-mono">{p.domain}</span>{" "}
                          <a
                            href={p.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-info-text hover:underline"
                          >
                            view
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      onClick={() => trackKeyword(g)}
                      disabled={busyId === g.id || alreadyTracked}
                    >
                      {alreadyTracked ? "Already tracked" : "Track this keyword"}
                    </Button>
                    <InlineFinding
                      findings={findingsByKeyword.get(targetKey(g.keyword)) ?? []}
                      onChanged={refetchFindings}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </DashboardSection>
    </div>
  );
}

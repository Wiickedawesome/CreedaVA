"use client";

import React, { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useCollection } from "@/hooks/useCollection";
import {
  PageHeader,
  DataTable,
  StatusBadge,
  DashboardSection,
  StatCard,
  Modal,
  AdminTabs,
  useToast,
} from "@/components/admin";
import type { Column } from "@/components/admin";
import { Button, Input } from "@/components/ui";
import { cloudFetchSearchConsoleData } from "@/lib/firebase/cloud-functions";
import { createWithId, fetchAll } from "@/lib/firebase/firestore";
import type { DocumentData } from "firebase/firestore";
import type { SEOKeyword } from "@/lib/types/content";
import {
  rankOpportunities,
  type KeywordGapType,
  type KeywordOpportunity,
  type KeywordSerpFeatures,
  type KeywordWinnability,
} from "@/lib/utils/keyword-intelligence";
import {
  rankDayKey,
  rankHistoryId,
} from "@/lib/utils/rank-history";
import { RankingsTable } from "./rankings-table";
// The agent's `keyword-gaps` skill output. It renders as a sub-tab here because
// gaps are keyword data — they were a separate hub tab, which split one subject
// across two screens.
import KeywordGapsSection from "./keyword-gaps-section";

const intentVariant: Record<string, "default" | "success" | "warning" | "error" | "info"> = {
  informational: "info",
  commercial: "warning",
  transactional: "success",
  navigational: "default",
};

const difficultyVariant: Record<string, "default" | "success" | "warning" | "error"> = {
  low: "success",
  medium: "warning",
  high: "error",
  // An AI suggestion, not a measurement. Showing it as "low" was the reason
  // two screens disagreed about the same keyword.
  unverified: "default",
};

/**
 * Turn a measured winnability band into the tracked keyword's difficulty.
 *
 * This is not a vendor difficulty score and must not be presented as one — it is
 * SERP composition (who holds the top 10), which is the honest proxy available
 * without a paid keyword index. `unverified` stays for rows where even that is
 * missing.
 */
function difficultyFromBand(band: string | undefined): SEOKeyword["difficulty"] {
  if (band === "winnable") return "low";
  if (band === "contested") return "medium";
  if (band === "unwinnable") return "high";
  return "unverified";
}

export default function KeywordsSection() {
  const { data: keywords, loading, error, refetch, add, edit, del } = useCollection<SEOKeyword>("keywords", {
    orderByField: "createdAt",
  });
  // Measurements live on the Rankings tab. This page used to subscribe to
  // `rank-history` as well and render Clicks / Impr. / CTR / Pos. inline — the
  // same four numbers, from the same collection, on two tabs. The Search Console
  // button below still WRITES here; it just no longer reads back.
  const { toast } = useToast();

  const [search, setSearch] = useState("");
  const searchParams = useSearchParams();
  const initialTab = searchParams?.get("tab") ?? "keywords";
  const [tab, setTab] = useState(initialTab);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [selected, setSelected] = useState<SEOKeyword | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState({ keyword: "", searchIntent: "informational" as string, difficulty: "medium" as string, suggestedTitle: "" });
  const [saving, setSaving] = useState(false);
  const [addingAll, setAddingAll] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({ keyword: "", searchIntent: "informational", difficulty: "medium", suggestedTitle: "" });

  // AI generation
  // Measured opportunities, ranked from `keyword-gaps`. This replaced a Gemini
  // prompt that invented 8–10 keywords per click: the chat, this page and the
  // agent each had their own answer, and only the agent's was measured.
  const [opportunities, setOpportunities] = useState<KeywordOpportunity[]>([]);
  const [ranking, setRanking] = useState(false);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [opportunityNote, setOpportunityNote] = useState<string | null>(null);
  const [fetchingConsole, setFetchingConsole] = useState(false);
  const [consoleData, setConsoleData] = useState<{
    queries: { query: string; clicks: number; impressions: number; ctr: number; position: number }[];
    summary: { totalClicks: number; totalImpressions: number; avgCTR: number; avgPosition: number };
  } | null>(null);
  const [consoleOpen, setConsoleOpen] = useState(false);

  async function handleFetchConsole() {
    setFetchingConsole(true);
    try {
      const result = await cloudFetchSearchConsoleData(28);
      if (!result.success) {
        toast("Fetch failed — check Search Console integration", "error");
        return;
      }

      setConsoleData({ queries: result.queries, summary: result.summary });
      setConsoleOpen(true);

      // Persist as rank-history rows, not onto the keyword docs.
      //
      // The agent's `rank-history` skill already writes this collection as a
      // time series. Flattening the same numbers onto `keywords` meant two
      // stores of one measurement, with this button silently overwriting the
      // agent's. Same shape, same id format, so both upsert the same rows.
      const dayKey = rankDayKey();
      const trackedByKeyword = new Map(
        keywords.map((k) => [k.keyword.toLowerCase(), k] as const),
      );

      let synced = 0;

      // Prefer the (query, page) rows: they carry the landing page, so each
      // measurement maps to the agent's rank-history key exactly. Older cloud
      // deployments return no `queryPages`, so fall back to the aggregated
      // `queries` rows with an empty page rather than dropping the sync.
      const measurements = result.queryPages?.length
        ? result.queryPages.map((row) => ({
            keyword: row.query,
            page: row.page,
            clicks: row.clicks,
            impressions: row.impressions,
            ctr: row.ctr,
            position: row.position,
          }))
        : result.queries.map((row) => ({
            keyword: row.query,
            page: "",
            clicks: row.clicks,
            impressions: row.impressions,
            ctr: row.ctr,
            position: row.position,
          }));

      for (const measurement of measurements) {
        if (!trackedByKeyword.has(measurement.keyword.toLowerCase())) continue;
        // `createWithId` merges on a stable id — `add()` would use addDoc and
        // mint a random id, appending a duplicate row on every sync.
        await createWithId<DocumentData>(
          "rank-history",
          rankHistoryId(dayKey, measurement.keyword, measurement.page),
          {
            keyword: measurement.keyword,
            page: measurement.page,
            position: measurement.position,
            clicks: measurement.clicks,
            impressions: measurement.impressions,
            ctr: measurement.ctr,
            dayKey,
            capturedAt: new Date().toISOString(),
          },
        );
        synced++;
      }
      toast(
        synced > 0
          ? `Fetched ${measurements.length} rows · saved ${synced} measurements — see them on the Rankings tab`
          : `Fetched ${measurements.length} rows — none match a tracked keyword yet`,
        "success",
      );
    } catch {
      toast("Failed to fetch — ensure Search Console is configured in Settings → Integrations", "error");
    } finally {
      setFetchingConsole(false);
    }
  }

  async function handleAddConsoleKeyword(q: { query: string; clicks: number; impressions: number; ctr: number; position: number }) {
    try {
      await add({
        keyword: q.query,
        searchIntent: q.ctr > 0.05 ? "transactional" as const : "informational" as const,
        difficulty: q.position < 10 ? "low" as const : q.position < 30 ? "medium" as const : "high" as const,
        suggestedTitle: `Optimize for "${q.query}" — ${q.clicks} clicks, position ${q.position.toFixed(1)}`,
        tracked: true,
      });
      toast(`Added "${q.query}" from Search Console`);
      setConsoleData((prev) =>
        prev ? { ...prev, queries: prev.queries.filter((x) => x.query !== q.query) } : null,
      );
    } catch {
      toast("Failed to add keyword", "error");
    }
  }

  const filtered = keywords.filter((k) => {
    if (!search) return true;
    const q = search.toLowerCase();
    return k.keyword.toLowerCase().includes(q) || k.suggestedTitle?.toLowerCase().includes(q);
  });

  /** Rank the measured store. Never invents a row — an empty store says so. */
  async function handleRankOpportunities() {
    setRanking(true);
    try {
      const gaps = await fetchAll<Record<string, unknown>>("keyword-gaps");
      const { opportunities: ranked, considered, merged } = rankOpportunities(
        gaps.map((gap) => ({
          id: typeof gap.id === "string" ? gap.id : undefined,
          keyword: typeof gap.keyword === "string" ? gap.keyword : "",
          type: (gap.type ?? "competitor-only") as KeywordGapType,
          priority: typeof gap.priority === "number" ? gap.priority : null,
          volume: typeof gap.volume === "number" ? gap.volume : null,
          volumeSource: typeof gap.volumeSource === "string" ? gap.volumeSource : null,
          winnability: (gap.winnability ?? null) as KeywordWinnability | null,
          serpFeatures: (gap.serpFeatures ?? null) as KeywordSerpFeatures | null,
          cluster: typeof gap.cluster === "string" ? gap.cluster : null,
          seed: typeof gap.seed === "string" ? gap.seed : null,
          modifier: typeof gap.modifier === "string" ? gap.modifier : null,
          status: typeof gap.status === "string" ? gap.status : null,
          currentPosition: typeof gap.currentPosition === "number" ? gap.currentPosition : null,
        })),
        "",
        10,
      );

      const tracked = new Set(keywords.map((k) => k.keyword.toLowerCase()));
      const untracked = ranked.filter((row) => !tracked.has(row.keyword.toLowerCase()));
      setOpportunities(untracked);
      setOpportunityNote(
        considered === 0
          ? "No measured keyword opportunities are stored yet. The SEO agent's keyword-discovery skill populates them; nothing was invented here."
          : `${considered} measured terms ranked${merged > 0 ? `, ${merged} merged as the same SERP` : ""}.`,
      );
      setSuggestOpen(true);
    } catch {
      toast("Could not read keyword opportunities", "error");
    } finally {
      setRanking(false);
    }
  }

  async function handleAddKeyword(opportunity: KeywordOpportunity) {
    try {
      await add({
        keyword: opportunity.keyword,
        searchIntent: "commercial",
        difficulty: difficultyFromBand(opportunity.winnability?.band),
        suggestedTitle: opportunity.keyword,
        tracked: true,
      });
      toast(`Added "${opportunity.keyword}"`);
      setOpportunities((prev) => prev.filter((s) => s.keyword !== opportunity.keyword));
    } catch {
      toast("Failed to add keyword", "error");
    }
  }

  /**
   * Accept every remaining opportunity at once.
   *
   * One click each made a good set of ten ten round trips, usually abandoned
   * halfway — which left the agent's gap and SERP skills with a thinner keyword
   * list than the operator intended.
   */
  async function handleAddAllSuggestions() {
    if (opportunities.length === 0) return;
    setAddingAll(true);
    try {
      const tracked = new Set(keywords.map((k) => k.keyword.toLowerCase()));
      let added = 0;

      for (const opportunity of opportunities) {
        if (tracked.has(opportunity.keyword.toLowerCase())) continue;
        await add({
          keyword: opportunity.keyword,
          searchIntent: "commercial",
          difficulty: difficultyFromBand(opportunity.winnability?.band),
          suggestedTitle: opportunity.keyword,
          tracked: true,
        });
        tracked.add(opportunity.keyword.toLowerCase());
        added++;
      }

      setOpportunities([]);
      toast(added > 0 ? `Added ${added} keywords` : "All of those are already tracked");
    } catch {
      toast("Failed to add keywords", "error");
    } finally {
      setAddingAll(false);
    }
  }

  async function handleDelete() {
    if (!selected) return;
    setDeleting(true);
    try {
      await del(selected.id);
      toast("Keyword removed");
      setDeleteOpen(false);
      setEditOpen(false);
      setSelected(null);
    } catch {
      toast("Failed to delete keyword", "error");
    } finally {
      setDeleting(false);
    }
  }

  function openEdit(kw: SEOKeyword) {
    setSelected(kw);
    setEditForm({
      keyword: kw.keyword,
      searchIntent: kw.searchIntent,
      difficulty: kw.difficulty,
      suggestedTitle: kw.suggestedTitle || "",
    });
    setEditOpen(true);
  }

  async function handleUpdateKeyword() {
    if (!selected) return;
    setSaving(true);
    try {
      await edit(selected.id, {
        keyword: editForm.keyword,
        searchIntent: editForm.searchIntent as SEOKeyword["searchIntent"],
        difficulty: editForm.difficulty as SEOKeyword["difficulty"],
        suggestedTitle: editForm.suggestedTitle,
      });
      toast("Keyword updated");
      setEditOpen(false);
    } catch {
      toast("Failed to update", "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateKeyword() {
    if (!createForm.keyword.trim()) return;
    setSaving(true);
    try {
      await add({
        keyword: createForm.keyword,
        searchIntent: createForm.searchIntent as SEOKeyword["searchIntent"],
        difficulty: createForm.difficulty as SEOKeyword["difficulty"],
        suggestedTitle: createForm.suggestedTitle,
        tracked: true,
      });
      toast(`Added "${createForm.keyword}"`);
      setCreateOpen(false);
      setCreateForm({ keyword: "", searchIntent: "informational", difficulty: "medium", suggestedTitle: "" });
    } catch {
      toast("Failed to add keyword", "error");
    } finally {
      setSaving(false);
    }
  }

  // Latest measured position/clicks per keyword, from the shared store.
  const columns: Column<SEOKeyword>[] = [
    {
      key: "keyword",
      header: "Keyword",
      render: (k) => <span className="font-medium text-gray-90">{k.keyword}</span>,
    },
    {
      key: "searchIntent",
      header: "Intent",
      render: (k) => (
        <StatusBadge status={k.searchIntent} variant={intentVariant[k.searchIntent]} />
      ),
    },
    {
      key: "difficulty",
      header: "Difficulty",
      render: (k) => (
        <StatusBadge status={k.difficulty} variant={difficultyVariant[k.difficulty]} />
      ),
    },
    {
      key: "suggestedTitle",
      header: "Suggested Title",
      render: (k) => <span className="text-sm text-gray-70 truncate max-w-xs block">{k.suggestedTitle}</span>,
    },
    // No Clicks / Impr. / CTR / Pos. here on purpose. Those four are measured
    // data from `rank-history`, and the Rankings tab already renders them with
    // more context (7-day delta, landing page, sample count). Showing them in
    // both places meant two tabs for one number, and this copy was usually
    // empty anyway — it only fills for keywords that already have a snapshot.
  ];

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        as="h2"
        title="Keywords"
        description="Track SEO keywords, and rank the opportunities the SEO agent measured"
        actions={
          <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={handleRankOpportunities} isLoading={ranking}>
            <svg className="w-4 h-4 mr-1.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="20" x2="18" y2="10" /><line x1="12" y1="20" x2="12" y2="4" /><line x1="6" y1="20" x2="6" y2="14" /></svg>
            Rank opportunities
          </Button>
          <Button variant="outline" size="sm" onClick={handleFetchConsole} isLoading={fetchingConsole}>
            <svg className="w-4 h-4 mr-1.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
            Search Console
          </Button>
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <svg className="w-4 h-4 mr-1.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
            New Keyword
          </Button>
          </div>
        }
      />

      <AdminTabs
        tabs={[
          { label: "Keywords", value: "keywords", badge: keywords.length },
          { label: "Gaps", value: "gaps" },
          { label: "Rankings", value: "rankings" },
        ]}
        defaultValue={initialTab}
        onChange={setTab}
      />

      {keywords.length === 0 && tab === "keywords" && !loading && (
        <div className="rounded-lg border border-warning/30 bg-warning/5 p-4 text-sm text-gray-70">
          <p className="font-medium text-foreground mb-1">No keywords tracked yet — three ways to add some:</p>
          <ul className="list-disc pl-5 space-y-0.5">
            <li><strong>AI suggestions</strong> — describe a topic and get 8–10 ideas grounded in your gaps (Keyword AI button).</li>
            <li><strong>Search Console</strong> — pull the last 28 days of real queries (top-right button).</li>
            <li><strong>Manual entry</strong> — add a keyword you know you want to rank for (New Keyword button).</li>
          </ul>
          <p className="mt-2 text-xs text-gray-60">
            <strong className="text-gray-80">This list is the agent&apos;s input.</strong>{" "}
            <code>keyword-gaps</code> uses it to skip terms you already track, and{" "}
            <code>serp-analysis</code> returns <em>skipped</em> without it — so competitor-gap
            detection stays off until at least one keyword exists here.
          </p>
        </div>
      )}

      {tab === "gaps" && <KeywordGapsSection />}
      {tab === "rankings" && <RankingsTable />}

      {tab === "keywords" && (
        <>
      {/* Dashboard Metrics */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard label="Tracked" value={keywords.length.toString()} badge="keywords" />
        <StatCard
          label="Top Intent"
          value={(() => {
            const counts: Record<string, number> = {};
            keywords.forEach((k) => { counts[k.searchIntent] = (counts[k.searchIntent] || 0) + 1; });
            const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
            return top ? top[0] : "N/A";
          })()}
          badge="most common"
        />
        <StatCard
          label="High Difficulty"
          value={keywords.filter((k) => k.difficulty === "high").length.toString()}
          badge={`${keywords.filter((k) => k.difficulty === "low").length} easy`}
        />
        <StatCard
          label="Commercial"
          value={keywords.filter((k) => k.searchIntent === "commercial" || k.searchIntent === "transactional").length.toString()}
          badge="conversion intent"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <DashboardSection title="By Intent">
          {(() => {
            const intents = ["informational", "commercial", "transactional", "navigational"];
            const colors = { informational: "var(--chart-8)", commercial: "var(--chart-6)", transactional: "var(--chart-5)", navigational: "var(--gray-60)" };
            return (
              <div className="space-y-3">
                {intents.map((intent) => {
                  const count = keywords.filter((k) => k.searchIntent === intent).length;
                  const pct = keywords.length > 0 ? Math.round((count / keywords.length) * 100) : 0;
                  return (
                    <div key={intent}>
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-sm text-gray-80 capitalize">{intent}</span>
                        <span className="text-xs font-medium text-gray-60">{count} ({pct}%)</span>
                      </div>
                      <div className="h-3 bg-gray-10 rounded-full overflow-hidden">
                        <div className="bar-segment" style={{ '--bar-w': `${Math.max(pct, 2)}%`, '--bar-c': colors[intent as keyof typeof colors] || "var(--gray-50)" } as React.CSSProperties} />
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })()}
        </DashboardSection>

        <DashboardSection title="By Difficulty">
          {(() => {
            // `unverified` is included so the bands add up to 100%: an AI
            // suggestion has no measured difficulty, and hiding it made the
            // chart read as if every keyword had been assessed.
            const diffs = ["low", "medium", "high", "unverified"];
            const colors = {
              low: "var(--chart-5)",
              medium: "var(--chart-6)",
              high: "var(--error)",
              unverified: "var(--gray-40)",
            };
            return (
              <div className="space-y-3">
                {diffs.map((diff) => {
                  const count = keywords.filter((k) => k.difficulty === diff).length;
                  const pct = keywords.length > 0 ? Math.round((count / keywords.length) * 100) : 0;
                  return (
                    <div key={diff}>
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-sm text-gray-80 capitalize">{diff}</span>
                        <span className="text-xs font-medium text-gray-60">{count} ({pct}%)</span>
                      </div>
                      <div className="h-3 bg-gray-10 rounded-full overflow-hidden">
                        <div className="bar-segment" style={{ '--bar-w': `${Math.max(pct, 2)}%`, '--bar-c': colors[diff as keyof typeof colors] } as React.CSSProperties} />
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })()}
        </DashboardSection>
      </div>

      <div className="max-w-sm">
        <Input
          placeholder="Search tracked keywords..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <DataTable
        columns={columns}
        data={filtered}
        keyExtractor={(k) => k.id}
        onRowClick={(k) => openEdit(k)}
        loading={loading}
        error={error}
        onRetry={refetch}
        emptyMessage="No keywords tracked — use AI to suggest some"
      />
        </>
      )}

      {/* Create Keyword Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="New Keyword"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" onClick={handleCreateKeyword} isLoading={saving}>
              Add Keyword
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Input label="Keyword" placeholder="e.g. virtual assistant services" value={createForm.keyword} onChange={(e) => setCreateForm({ ...createForm, keyword: e.target.value })} />
          <div>
            <label className="block text-xs font-medium text-gray-70 mb-1">Search Intent</label>
            <select
              className="w-full rounded-md border border-border bg-gray-10/50 px-3 py-2 text-sm text-gray-80"
              value={createForm.searchIntent}
              onChange={(e) => setCreateForm({ ...createForm, searchIntent: e.target.value })}
              aria-label="Search intent"
            >
              <option value="informational">Informational</option>
              <option value="commercial">Commercial</option>
              <option value="transactional">Transactional</option>
              <option value="navigational">Navigational</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-70 mb-1">Difficulty</label>
            <select
              className="w-full rounded-md border border-border bg-gray-10/50 px-3 py-2 text-sm text-gray-80"
              value={createForm.difficulty}
              onChange={(e) => setCreateForm({ ...createForm, difficulty: e.target.value })}
              aria-label="Difficulty"
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
          </div>
          <Input label="Suggested Title" placeholder="Blog post title for this keyword" value={createForm.suggestedTitle} onChange={(e) => setCreateForm({ ...createForm, suggestedTitle: e.target.value })} />
        </div>
      </Modal>

      {/* Edit Keyword Modal */}
      <Modal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title={`Edit: ${selected?.keyword || "Keyword"}`}
        footer={
          <>
            <Button variant="danger" size="sm" onClick={() => setDeleteOpen(true)}>
              Delete
            </Button>
            <div className="flex-1" />
            <Button variant="outline" size="sm" onClick={() => setEditOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" onClick={handleUpdateKeyword} isLoading={saving}>
              Update
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Input label="Keyword" value={editForm.keyword} onChange={(e) => setEditForm({ ...editForm, keyword: e.target.value })} />
          <div>
            <label className="block text-xs font-medium text-gray-70 mb-1">Search Intent</label>
            <select
              className="w-full rounded-md border border-border bg-gray-10/50 px-3 py-2 text-sm text-gray-80"
              value={editForm.searchIntent}
              onChange={(e) => setEditForm({ ...editForm, searchIntent: e.target.value })}
              aria-label="Search intent"
            >
              <option value="informational">Informational</option>
              <option value="commercial">Commercial</option>
              <option value="transactional">Transactional</option>
              <option value="navigational">Navigational</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-70 mb-1">Difficulty</label>
            <select
              className="w-full rounded-md border border-border bg-gray-10/50 px-3 py-2 text-sm text-gray-80"
              value={editForm.difficulty}
              onChange={(e) => setEditForm({ ...editForm, difficulty: e.target.value })}
              aria-label="Difficulty"
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
          </div>
          <Input label="Suggested Title" value={editForm.suggestedTitle} onChange={(e) => setEditForm({ ...editForm, suggestedTitle: e.target.value })} />
        </div>
      </Modal>

      {/* Measured opportunities. Rows come from `keyword-gaps`; nothing here is
          generated, and an empty store says so instead of showing invented terms. */}
      <Modal
        open={suggestOpen}
        onClose={() => setSuggestOpen(false)}
        title="Measured keyword opportunities"
        size="lg"
        footer={
          <>
            {opportunities.length > 0 && (
              <Button size="sm" onClick={handleAddAllSuggestions} isLoading={addingAll}>
                Add all {opportunities.length}
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={() => setSuggestOpen(false)}>
              Close
            </Button>
          </>
        }
      >
        {opportunityNote && (
          <p className="text-xs text-gray-60 pb-3">{opportunityNote}</p>
        )}
        {opportunities.length === 0 ? (
          <p className="text-sm text-gray-50 text-center py-6">
            No untracked opportunities. Run the SEO agent&apos;s keyword discovery, then rank again.
          </p>
        ) : (
          <div className="divide-y divide-border">
            {opportunities.map((opportunity) => (
              <div key={opportunity.keyword} className="flex items-start gap-3 py-3">
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-sm text-gray-90">{opportunity.keyword}</p>
                  <p className="text-xs text-gray-50">{opportunity.reason}</p>
                </div>
                <StatusBadge
                  status={opportunity.winnability?.band ?? "no measurement"}
                  variant={
                    opportunity.winnability?.band === "winnable"
                      ? "success"
                      : opportunity.winnability?.band === "contested"
                        ? "warning"
                        : "default"
                  }
                />
                <Button size="sm" variant="outline" onClick={() => handleAddKeyword(opportunity)}>
                  + Add
                </Button>
              </div>
            ))}
          </div>
        )}
      </Modal>

      {/* Delete Confirm */}
      <Modal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title="Remove Keyword"
        size="sm"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setDeleteOpen(false)}>
              Cancel
            </Button>
            <Button variant="danger" size="sm" onClick={handleDelete} isLoading={deleting}>
              Remove
            </Button>
          </>
        }
      >
        <p className="text-sm text-gray-70">
          Remove <strong>{selected?.keyword}</strong> from tracked keywords?
        </p>
      </Modal>

      {/* Search Console Results Modal */}
      <Modal
        open={consoleOpen}
        onClose={() => setConsoleOpen(false)}
        title="Google Search Console Data"
        size="lg"
        footer={
          <Button variant="outline" size="sm" onClick={() => setConsoleOpen(false)}>
            Close
          </Button>
        }
      >
        {consoleData && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-lg border border-border p-3">
                <p className="text-xs text-gray-50">Total Clicks</p>
                <p className="text-lg font-semibold text-gray-90">{consoleData.summary.totalClicks.toLocaleString()}</p>
              </div>
              <div className="rounded-lg border border-border p-3">
                <p className="text-xs text-gray-50">Impressions</p>
                <p className="text-lg font-semibold text-gray-90">{consoleData.summary.totalImpressions.toLocaleString()}</p>
              </div>
              <div className="rounded-lg border border-border p-3">
                <p className="text-xs text-gray-50">Avg CTR</p>
                <p className="text-lg font-semibold text-gray-90">{(consoleData.summary.avgCTR * 100).toFixed(1)}%</p>
              </div>
              <div className="rounded-lg border border-border p-3">
                <p className="text-xs text-gray-50">Avg Position</p>
                <p className="text-lg font-semibold text-gray-90">{consoleData.summary.avgPosition.toFixed(1)}</p>
              </div>
            </div>
            <p className="text-xs text-gray-50">Top search queries — click + Add to track</p>
            {consoleData.queries.length === 0 ? (
              <p className="text-sm text-gray-50 text-center py-6">All queries imported!</p>
            ) : (
              <div className="divide-y divide-border max-h-80 overflow-y-auto">
                {consoleData.queries.map((q) => (
                  <div key={q.query} className="flex items-center gap-3 py-2.5">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-gray-90 truncate">{q.query}</p>
                      <p className="text-xs text-gray-50">{q.clicks} clicks · {q.impressions} impr · pos {q.position.toFixed(1)}</p>
                    </div>
                    <span className="text-xs text-gray-50">{(q.ctr * 100).toFixed(1)}% CTR</span>
                    <Button size="sm" variant="outline" onClick={() => handleAddConsoleKeyword(q)}>
                      + Add
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

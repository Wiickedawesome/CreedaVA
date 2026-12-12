/**
 * Keyword discovery skill (Tuesday).
 *
 * The gap analysis can only ever see queries the site ALREADY appears for,
 * because Search Console returns no row for a term with zero impressions. That
 * makes the long tail — "alternative to Philippines virtual assistant",
 * "virtual assistants without an accent" — permanently invisible.
 *
 * This skill starts from a seed instead: seed × intent modifier, read the SERP,
 * classify who holds the top 10, score how beatable it looks, cluster terms that
 * share a SERP, and write the result to `keyword-gaps` with `type: "discovery"`.
 * That is the same collection the dashboard and the assistant already read, so
 * a discovered keyword needs no new plumbing to become visible.
 *
 * Volume comes from the Ads adapter and is optional: when it is unavailable the
 * doc records that rather than inventing a number.
 *
 * Quota: one Brave query per candidate, capped per run and skippable for 30
 * days, because a discovered SERP does not change weekly.
 */

import { db } from "../admin";
import { searchDetailedWithQuota } from "./search";
import { lookupSearchVolume } from "./keyword-volume";
import {
  classifySerpPage,
  clusterBySerpOverlap,
  composition,
  discoveryPriority,
  winnability,
  type SerpPage,
  type Winnability,
} from "./keyword-intel";
import type { SkillContext, SkillResult } from "./types";

const MAX_PER_RUN = 24;
/** A SERP is stable enough that re-probing it monthly is enough. */
const REFRESH_AFTER_MS = 30 * 86_400_000;

/**
 * Seed terms. These are what the business can actually serve, not vanity terms.
 * They are constants rather than a Firestore read so a fresh project still
 * produces a useful first run.
 */
const CORE_SEEDS = [
  "virtual assistant",
  "virtual assistant services",
  "executive assistant",
  "real estate virtual assistant",
  "outsourced administrative support",
  "insurance virtual assistant",
];

/**
 * Modifiers are the differentiation, so they are written as the buyer's phrase.
 * Suffix-shaped modifiers read badly on some seeds, so each entry is a template.
 */
const MODIFIERS: { label: string; build: (seed: string) => string }[] = [
  { label: "without-an-accent", build: (seed) => `${seed} without an accent` },
  { label: "alternative-to-philippines", build: (seed) => `alternative to philippines ${seed}` },
  { label: "nearshore", build: (seed) => `nearshore ${seed}` },
  { label: "same-time-zone", build: (seed) => `${seed} same time zone` },
  { label: "bilingual", build: (seed) => `bilingual ${seed}` },
  { label: "small-business", build: (seed) => `${seed} for small business` },
  { label: "vs-bpo", build: (seed) => `${seed} vs bpo` },
  { label: "cost", build: (seed) => `${seed} cost` },
];

interface Candidate {
  keyword: string;
  seed: string;
  modifier: string;
}

/** Every seed × modifier pair, deterministic order so a cursor is meaningful. */
export function buildCandidates(seeds: string[] = CORE_SEEDS): Candidate[] {
  const candidates: Candidate[] = [];
  for (const seed of seeds) {
    for (const modifier of MODIFIERS) {
      candidates.push({
        keyword: modifier.build(seed),
        seed,
        modifier: modifier.label,
      });
    }
  }
  return candidates;
}

function slug(value: string): string {
  return (
    value.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 160) ||
    "root"
  );
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

/** Keywords probed recently are skipped so a weekly run does not re-burn quota. */
async function recentlyDiscovered(): Promise<Set<string>> {
  const cutoff = Date.now() - REFRESH_AFTER_MS;
  try {
    const snap = await db.collection("keyword-gaps").where("type", "==", "discovery").get();
    const seen = new Set<string>();
    for (const doc of snap.docs) {
      const data = doc.data();
      const captured = Date.parse(String(data.capturedAt ?? ""));
      if (!Number.isNaN(captured) && captured >= cutoff && typeof data.keyword === "string") {
        seen.add(data.keyword.toLowerCase());
      }
    }
    return seen;
  } catch (err) {
    console.warn("[keyword-discovery] recent check failed:", err);
    return new Set();
  }
}

export async function runKeywordDiscovery(ctx: SkillContext): Promise<SkillResult> {
  const alreadyKnown = await recentlyDiscovered();
  const candidates = buildCandidates().filter(
    (candidate) => !alreadyKnown.has(candidate.keyword.toLowerCase()),
  );

  if (candidates.length === 0) {
    return {
      status: "skipped",
      findings: 0,
      queriesUsed: ctx.queriesUsed(),
      summary: { reason: "all-candidates-probed-within-30-days", candidates: buildCandidates().length },
    };
  }

  // The stored cursor is an offset into a list that SHRINKS as gaps are written,
  // because `alreadyKnown` filters out everything a previous run probed. Measured
  // 2026-12-12: run 1 probed 24 of 48 and stored offset 24; run 2 then filtered
  // the list down to those same 24 and sliced from 24 — an empty slice, reported
  // as "completed, probed 0, remaining 0" while 24 candidates had never been
  // probed at all. An offset past the end now means "start over", which is safe
  // because the filter is what prevents re-probing.
  const storedOffset = ctx.cursor?.offset ?? 0;
  const startOffset = storedOffset >= candidates.length ? 0 : storedOffset;
  const slice = candidates.slice(startOffset, startOffset + MAX_PER_RUN);

  const measured: {
    candidate: Candidate;
    keyword: string;
    serpPages: SerpPage[];
    domains: string[];
    score: number;
    band: Winnability["band"];
    reason: string;
    features: Record<string, number>;
  }[] = [];

  let lastIndex = startOffset;

  for (let i = 0; i < slice.length; i++) {
    const candidate = slice[i];
    const result = await searchDetailedWithQuota(ctx, candidate.keyword, 10);
    if (result === null) {
      // Quota exhausted mid-run: resume at this candidate next time.
      lastIndex = startOffset + i;
      break;
    }
    lastIndex = startOffset + i + 1;

    const serpPages: SerpPage[] = result.hits.map((hit) => ({
      url: hit.link,
      title: hit.title,
      snippet: hit.snippet,
      domain: hit.displayLink ?? hostOf(hit.link),
    }));

    // A query Brave could not resolve is not evidence of an opportunity.
    if (serpPages.length === 0) continue;

    const counts = composition(serpPages);
    const win = winnability(counts, result.features);

    measured.push({
      candidate,
      keyword: candidate.keyword,
      serpPages,
      domains: [...new Set(serpPages.map((page) => page.domain).filter(Boolean) as string[])],
      score: win.score,
      band: win.band,
      reason: win.reason,
      features: { ...result.features },
    });  }

  const clusters = clusterBySerpOverlap(
    measured.map((entry) => ({ keyword: entry.keyword, domains: entry.domains })),
  );
  const clusterOf = new Map<string, string>();
  for (const cluster of clusters) {
    for (const keyword of cluster.keywords) clusterOf.set(keyword, cluster.id);
  }

  const volume = await lookupSearchVolume(measured.map((entry) => entry.keyword));

  let written = 0;
  for (const entry of measured) {
    const win: Winnability = {
      score: entry.score,
      band: entry.band,
      reason: entry.reason,
    };
    const docId = `discovery_${slug(entry.keyword)}`;
    try {
      await db.collection("keyword-gaps").doc(docId).set(
        {
          keyword: entry.keyword,
          type: "discovery",
          seed: entry.candidate.seed,
          modifier: entry.candidate.modifier,
          winnability: win,
          serpFeatures: entry.features,
          serpSample: entry.serpPages.slice(0, 5).map((page) => ({
            url: page.url,
            kind: classifySerpPage(page),
          })),
          cluster: clusterOf.get(entry.keyword) ?? null,
          volume: volume.volumes.get(entry.keyword.toLowerCase()) ?? null,
          volumeSource: volume.source,
          priority: discoveryPriority(win),
          // Deliberately no `status`: `rank-history` writes `started-ranking`
          // once the term appears in Search Console, and a later discovery run
          // must not reset that back. Absent status reads as "discovered".
          capturedAt: new Date().toISOString(),
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        { merge: true },
      );
      written++;
    } catch (err) {
      console.warn(`[keyword-discovery] persist ${docId} failed:`, err);
    }
  }

  const reachedEnd = lastIndex >= candidates.length;
  const winnableCount = measured.filter((entry) => entry.band === "winnable").length;

  return {
    status: reachedEnd ? "ok" : "partial",
    // Discovery writes opportunities, not defects: `findings` counts keyword-gaps.
    findings: written,
    queriesUsed: ctx.queriesUsed(),
    cursor: reachedEnd ? null : { offset: lastIndex },
    summary: {
      candidates: candidates.length,
      probedThisRun: measured.length,
      remaining: Math.max(0, candidates.length - lastIndex),
      winnableCount,
      contestedCount: measured.filter((entry) => entry.band === "contested").length,
      unwinnableCount: measured.filter((entry) => entry.band === "unwinnable").length,
      clusters: clusters.length,
      volumeSource: volume.source,
      volumeError: volume.error ?? null,
    },
  };
}

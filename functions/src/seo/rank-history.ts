/**
 * Rank-history snapshot skill (Monday).
 *
 * Pulls last 7 days of Search Console data with both query+page dimensions and
 * writes one rank-history doc per (keyword,page,day). Uses zero Custom Search
 * quota — only Search Console (free, separate quota).
 */

import { db, getIntegrationConfig } from "../admin";
import type { SkillContext, SkillResult } from "./types";

interface SCRow {
  keyword: string;
  page: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

interface DiscoveredGapRef {
  id: string;
  status?: string;
}

/**
 * Which discovered keywords earned their first Search Console row today?
 *
 * A discovered keyword has no history, so "did the bet pay off" can only mean
 * "did a row appear". One record per keyword, keeping the best (lowest)
 * position seen in the run, and skipping a gap already marked so a rerun cannot
 * rewrite the date it first ranked.
 */
export function firstRankingByKeyword(
  rows: SCRow[],
  discovered: Map<string, DiscoveredGapRef>,
): { gapId: string; row: SCRow }[] {
  const bestByKeyword = new Map<string, SCRow>();
  for (const row of rows) {
    const keyword = row.keyword.toLowerCase().trim();
    if (!keyword || !discovered.has(keyword)) continue;
    const seen = bestByKeyword.get(keyword);
    if (!seen || row.position < seen.position) bestByKeyword.set(keyword, row);
  }

  const firstRankings: { gapId: string; row: SCRow }[] = [];
  for (const [keyword, row] of bestByKeyword) {
    const gap = discovered.get(keyword);
    if (!gap || gap.status === "started-ranking") continue;
    firstRankings.push({ gapId: gap.id, row });
  }
  return firstRankings;
}

export async function runRankHistory(ctx: SkillContext): Promise<SkillResult> {
  const scConfig = await getIntegrationConfig("search-console");
  if (!scConfig?.enabled) {
    return {
      status: "skipped",
      findings: 0,
      queriesUsed: ctx.queriesUsed(),
      summary: { reason: "search-console-disabled" },
    };
  }

  let rows: SCRow[] = [];
  try {
    const { google } = await import("googleapis");
    const key = JSON.parse(scConfig.config.serviceAccountKey);
    const authClient = new google.auth.JWT({
      email: key.client_email,
      key: key.private_key,
      scopes: ["https://www.googleapis.com/auth/webmasters.readonly"],
    });
    const sc = google.searchconsole({ version: "v1", auth: authClient });
    const siteUrl = scConfig.config.siteUrl || "https://creedava.com";

    const endDate = new Date();
    const startDate = new Date(endDate.getTime() - 7 * 86_400_000);
    const fmt = (d: Date) => d.toISOString().split("T")[0];

    const result = await sc.searchanalytics.query({
      siteUrl,
      requestBody: {
        startDate: fmt(startDate),
        endDate: fmt(endDate),
        dimensions: ["query", "page"],
        rowLimit: 500,
        type: "web",
      },
    });

    rows = (result.data.rows ?? []).map((r) => ({
      keyword: r.keys?.[0] ?? "",
      page: r.keys?.[1] ?? "",
      clicks: r.clicks ?? 0,
      impressions: r.impressions ?? 0,
      ctr: r.ctr ?? 0,
      position: r.position ?? 0,
    }));
  } catch (err) {
    return {
      status: "error",
      findings: 0,
      queriesUsed: ctx.queriesUsed(),
      error: err instanceof Error ? err.message : String(err),
    };
  }

  // Persist as one doc per (keyword,page,day). Use stable IDs so re-runs upsert.
  const dayKey = new Date().toISOString().split("T")[0];
  let batch = db.batch();
  let written = 0;
  let batchCount = 0;
  for (const row of rows) {
    if (!row.keyword || !row.page) continue;
    const id = `${dayKey}__${slug(row.keyword)}__${slug(row.page)}`.slice(0, 380);
    const ref = db.collection("rank-history").doc(id);
    batch.set(
      ref,
      {
        keyword: row.keyword,
        page: row.page,
        position: row.position,
        clicks: row.clicks,
        impressions: row.impressions,
        ctr: row.ctr,
        capturedAt: new Date().toISOString(),
        dayKey,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      { merge: true },
    );
    written++;
    batchCount++;
    // Firestore batch limit is 500 — commit and start a fresh batch.
    if (batchCount >= 450) {
      await batch.commit();
      batch = db.batch();
      batchCount = 0;
    }
  }
  // Commit any remaining writes.
  if (batchCount > 0) {
    try {
      await batch.commit();
    } catch (err) {
      console.warn("[rank-history] final batch commit failed:", err);
    }
  }

  // ─ Discovery feedback: did any bet start ranking? ──
  //
  // `outcome-review` measures a resolved finding by comparing position before
  // and after, which cannot work for a discovered keyword: it has no Search
  // Console history, so there is no "before". The only honest signal a
  // zero-impression bet supports is that a GSC row exists at all. Record it once,
  // with the date and position it was first seen at.
  let startedRanking = 0;
  try {
    const gapsSnap = await db
      .collection("keyword-gaps")
      .where("type", "==", "discovery")
      .limit(300)
      .get();

    if (!gapsSnap.empty) {
      const discovered = new Map<string, DiscoveredGapRef>();
      for (const doc of gapsSnap.docs) {
        const data = doc.data();
        const keyword = (data.keyword as string | undefined)?.toLowerCase().trim();
        if (keyword) {
          discovered.set(keyword, { id: doc.id, status: data.status as string | undefined });
        }
      }

      const firstRankings = firstRankingByKeyword(rows, discovered);
      if (firstRankings.length > 0) {
        const feedback = db.batch();
        for (const { gapId, row } of firstRankings) {
          feedback.set(
            db.collection("keyword-gaps").doc(gapId),
            {
              status: "started-ranking",
              firstRankedAt: new Date().toISOString(),
              firstRankedDayKey: dayKey,
              firstPosition: row.position,
              firstRankedPage: row.page,
              updatedAt: new Date(),
            },
            { merge: true },
          );
          startedRanking++;
        }
        await feedback.commit();
      }
    }
  } catch (err) {
    // Never fail the snapshot over the feedback: the rank rows are the product.
    console.warn("[rank-history] discovery feedback failed:", err);
  }

  return {
    status: "ok",
    findings: written,
    queriesUsed: ctx.queriesUsed(),
    summary: { rows: rows.length, written, dayKey, startedRanking },
  };
}

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
}

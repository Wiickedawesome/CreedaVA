/**
 * The `content-draft` skill — turn the best measured opportunity into a draft.
 *
 * WHY IT EXISTS
 * The only route from a winnable keyword to a written article was the Sunday
 * synthesizer: it wrote briefs, then called the writer in the same run. So a term
 * discovered on Tuesday waited six days, and a run that failed meant waiting a
 * week more. Measured 2026-12-12: `keyword-discovery` had never run at all, and
 * the pipeline below it had produced nothing for that whole time.
 *
 * This skill does the same two steps on demand, in the same order, using the same
 * functions — so it is a trigger for the existing pipeline, not a second one.
 *
 * QUOTA
 * Zero search queries. It reads `keyword-gaps`, writes briefs, and spends Gemini
 * tokens only on drafting, which `writeBlogDraftsFromBriefs` already owns.
 */

import { db } from "../admin";
import { getAgentConfig } from "./config";
import { writeDiscoveryBriefs } from "./discovery-briefs";
import { writeBlogDraftsFromBriefs } from "./content-writer";
import { selectDiscoveryBriefs, type DiscoveryGapDoc } from "./synthesizer";
import type { SkillContext, SkillResult } from "./types";

/** How many gaps to brief per on-demand run. One article is the useful unit. */
const MAX_PER_RUN = 1;

export interface ContentDraftOutcome {
  gapsConsidered: number;
  briefsWritten: number;
  draftsWritten: number;
  keyword: string | null;
}

/**
 * Pick the gap to write about, or nothing.
 *
 * `requested` lets a caller name a keyword — the admin asking for a specific
 * phrase. A requested keyword that no gap covers returns null: drafting
 * something else instead would silently answer a different question, which is
 * exactly the failure this whole pipeline exists to remove.
 */
export function chooseGap(
  gaps: DiscoveryGapDoc[],
  requested?: string,
): DiscoveryGapDoc | null {
  if (requested) {
    const wanted = requested.trim().toLowerCase();
    const exact = gaps.find((gap) => (gap.keyword ?? "").toLowerCase() === wanted);
    if (exact) return exact;
    const partial = gaps.find((gap) =>
      (gap.keyword ?? "").toLowerCase().includes(wanted),
    );
    return partial ?? null;
  }

  // `selectDiscoveryBriefs` already applies every rule — discovery type, not
  // started-ranking, a usable topic, winnable band — and sorts by priority.
  return selectDiscoveryBriefs(gaps, MAX_PER_RUN)[0] ?? null;
}

/**
 * `ok` means a draft exists, `partial` means the writer tried and skipped, and
 * `skipped` means it never got that far.
 */
function draftStatus(drafts: { draftsWritten: number; skipped: number }): SkillResult["status"] {
  if (drafts.draftsWritten > 0) return "ok";
  if (drafts.skipped > 0) return "partial";
  return "skipped";
}

export async function runContentDraft(ctx: SkillContext): Promise<SkillResult> {
  const config = await getAgentConfig();

  if (config.autonomy.content === "off") {
    return {
      status: "skipped",
      findings: 0,
      queriesUsed: 0,
      summary: { reason: "content-autonomy-off" },
    };
  }

  // No `where` on type: the collection is small and the selection rules live in
  // one pure function, which is where they can be tested.
  const snap = await db.collection("keyword-gaps").get().catch(() => null);
  const gaps: DiscoveryGapDoc[] = (snap?.docs ?? []).map((doc) => ({
    id: doc.id,
    ...(doc.data() as Omit<DiscoveryGapDoc, "id">),
  }));

  const requested =
    typeof ctx.request === "string" && ctx.request.trim()
      ? ctx.request.trim()
      : undefined;
  const gap = chooseGap(gaps, requested);

  if (!gap || !gap.keyword) {
    return {
      status: "skipped",
      findings: 0,
      queriesUsed: 0,
      summary: {
        reason: requested
          ? "no-measured-gap-matches-that-keyword"
          : "no-winnable-gap-available",
        requested: requested ?? null,
        gapsConsidered: gaps.length,
        // Said explicitly so a caller does not paper over an empty store with a
        // generated keyword: the discovery skill is what fills it.
        hint: "Run keyword-discovery first; it writes the measured gaps this skill drafts from.",
      },
    };
  }

  const briefs = await writeDiscoveryBriefs([gap]);
  const drafts = await writeBlogDraftsFromBriefs(config, ctx.runId);

  const outcome: ContentDraftOutcome = {
    gapsConsidered: gaps.length,
    briefsWritten: briefs.written,
    draftsWritten: drafts.draftsWritten,
    keyword: gap.keyword,
  };

  return {
    status: draftStatus(drafts),
    findings: drafts.draftsWritten,
    queriesUsed: 0,
    summary: {
      ...outcome,
      winnability: gap.winnability ?? null,
      skippedBriefs: drafts.skipped,
      // The drafts land as `status: "draft"` in `blog`; nobody publishes
      // automatically, and a draft correctly 404s until an admin does.
      note:
        drafts.draftsWritten > 0
          ? "Draft written. It is unpublished until an admin publishes it."
          : "No draft written — the brief was attempted and rejected, or the writer is at its retry cap.",
    },
  };
}

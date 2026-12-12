/**
 * The bridge from a measured gap to a content brief.
 *
 * WHY THIS IS ITS OWN MODULE
 * It lived inline inside `runSynthesizer`, so a brief could only be created on
 * Sunday when the synthesizer ran. `keyword-discovery` runs Tuesday and finds
 * winnable terms that then sat untouched for six days — and if a run was missed,
 * indefinitely. Both paths now call one function, so there is no second copy of
 * the brief shape to drift.
 */

import { db } from "../admin";
import { slugify } from "./slug";
import { ARTICLE_FLOOR } from "./blog-body";
import type { DiscoveryGapDoc } from "./synthesizer";

export interface BriefWriteResult {
  written: number;
  keywords: string[];
}

/**
 * A default outline when nothing better is known.
 *
 * Kept here rather than imported from `content-writer` because that module does
 * not export it and pulls the Gemini writer's dependencies into any caller that
 * only needs an array of headings.
 *
 * NINE headings, because the writer treats this list as the section plan. The
 * previous five-heading version was not a hint — it was the table of contents,
 * and a five-heading plan at the documented 170–250 words per section can only
 * produce 850–1,250 words against a 1,500 floor. Measured 2026-12-12: the model
 * wrote 170/192/165/214/197 words per section, obeyed to the letter, and the
 * post came out 1,089 words. The model was never wrong; the plan was short.
 */
export function fallbackOutline(keyword: string): string[] {
  return [
    `What ${keyword} actually means`,
    `Why teams get this wrong`,
    `The cost of getting it wrong`,
    `How Creeda approaches it`,
    `What the first 30 days look like`,
    `How coverage works across time zones`,
    `What it costs and how to budget for it`,
    `Common mistakes when switching`, 
    `How to evaluate whether it worked`,
  ];
}

/**
 * Write one brief per winnable gap.
 *
 * `merge: true` on a deterministic id means re-running is safe and refreshes the
 * rationale. `status: "draft"` is set only when the brief does not exist yet: a
 * brief the writer already consumed is at `in-progress`, `draft-generated` or
 * `archived`, and resetting it to `draft` would put the same keyword back in the
 * queue forever.
 */
export async function writeDiscoveryBriefs(
  gaps: DiscoveryGapDoc[],
  outlineFor: (keyword: string) => string[] = fallbackOutline,
): Promise<BriefWriteResult> {
  let written = 0;
  const keywords: string[] = [];

  for (const gap of gaps) {
    if (!gap.keyword) continue;
    const briefId = `brief_discovery_${slugify(gap.keyword)}`;
    const ref = db.collection("content-briefs").doc(briefId);

    try {
      const existing = await ref.get();
      const stored = (existing.get("recommendedOutline") ?? []) as string[];
      // A stored outline shorter than the article floor is a defect, not a
      // preference: the writer treats the outline as its section plan, so a
      // five-heading plan cannot clear an eight-section floor no matter how well
      // the model follows instructions. Briefs written before 2026-12-12 carry
      // that defect, so they are rewritten rather than left alone.
      const outlineIsShort = stored.length < ARTICLE_FLOOR.sections;

      await ref.set(
        {
          keyword: gap.keyword,
          type: "discovery",
          priority: gap.priority ?? 50,
          volume: gap.volume ?? null,
          cluster: gap.cluster ?? null,
          seed: gap.seed ?? null,
          modifier: gap.modifier ?? null,
          // The rationale travels with the brief so a reviewer can see why this
          // topic was chosen without re-reading the SERP.
          winnability: gap.winnability ?? null,
          ...(existing.exists
            ? outlineIsShort
              ? { recommendedOutline: outlineFor(gap.keyword) }
              : {}
            : {
                status: "draft",
                recommendedOutline: outlineFor(gap.keyword),
                createdAt: new Date(),
              }),
          generatedAt: new Date().toISOString(),
          updatedAt: new Date(),
        },
        { merge: true },
      );
      written++;
      keywords.push(gap.keyword);
    } catch (err) {
      console.warn(`[discovery-briefs] ${briefId} failed:`, err);
    }
  }

  return { written, keywords };
}

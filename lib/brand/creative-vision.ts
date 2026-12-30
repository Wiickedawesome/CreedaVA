/**
 * Vision self-review: the art director looks at its own finished PNG.
 *
 * `creative-qa.ts` catches what can be measured from the design JSON. This
 * catches what only the picture shows — a word cut off, text losing its
 * contrast over a photo, a crop that cuts someone's head, a logo too small, a
 * layout that is technically legal and still does not look shipped.
 *
 * The review is advisory: a vision call that fails never blocks a design, the
 * response just comes back unreviewed (`review: null`) so the studio can say so.
 * The pipeline acts on "fix" with one correction pass (`creative-pipeline.ts`).
 */

import type { CreativeAIClient } from "./ai-client";
import { FORMATS, type CreativeFormat } from "./creative";
import { parseJsonObject } from "./creative-design";

/**
 * Same model as the planner — measured against a live PNG to accept an inline
 * image and describe the post correctly.
 */
export const VISION_MODEL = "gemini-3.5-flash-lite";

/** Judging, not inventing. */
const REVIEW_TEMPERATURE = 0.2;

const MAX_ISSUES = 4;
const MAX_ISSUE_CHARS = 240;

export interface DesignReview {
  passed: boolean;
  /** Concrete visible problems, most important first. Empty when it passed. */
  issues: string[];
}

export function buildReviewPrompt(
  brief: string,
  format: CreativeFormat,
  composition?: string,
): string {
  const spec = FORMATS[format];
  const designNote = composition ? `\nYour design note: ${composition}` : "";

  return `You are the art director for CreedaVA — a managed virtual-assistant company in Belize serving small businesses in the United States. You designed the social post in the image. Look at the finished picture the way a marketing team would before publishing, and say whether it is ready.

Post: ${spec.label} — ${spec.width} × ${spec.height} px (${spec.usage}).
Brief: ${brief}${designNote}

CHECK, IN THIS ORDER
1. Legibility — every word is fully visible: not cut off, not covered by a shape or the photo, and readable against whatever is behind it. Text in a pill or button sits centred inside it, with padding on both sides.
2. Layout — text boxes do not overlap each other; elements sit inside the canvas with room from the edge; the composition is balanced, not crammed in one corner with a large dead area.
3. Photo — where a photograph is used: the crop reads at a glance, the subject is not cut awkwardly, and no text sits on top of the photo.
4. Brand — the logo is present and legible; colours stay in the CreedaVA palette (deep greens #005148 / #06211D, mint #3FD9C0, paper #F7F7F2, navy #002D72, ink #0B2135).
5. Facts — the words match the brief. Flag any number, name, price, date or claim the brief never gave, and any misspelled word.
6. Finish — would you ship this as a designed social post, or does it look like a stack of boxes?

Return ONLY valid JSON, no markdown fence:
{ "verdict": "pass" or "fix", "issues": ["one concrete, visible problem per item, most important first — at most ${MAX_ISSUES}, empty when it passes"], "fix": "one sentence telling the designer what to change; empty when it passes" }

Mark "fix" only for a real, visible problem a reader would notice. Do not ask for a different taste, a different composition, or a prettier photo when what is there already works.`;
}

/** Read the reviewer's answer; null when the text is not usable JSON. */
export function parseReview(raw: string): DesignReview | null {
  const obj = parseJsonObject(raw);
  if (!obj) return null;

  const verdict = typeof obj.verdict === "string" ? obj.verdict.trim().toLowerCase() : "";
  const passed = verdict === "pass" || obj.passed === true;

  const issues = (Array.isArray(obj.issues) ? obj.issues : [])
    .filter((issue): issue is string => typeof issue === "string")
    .map((issue) => issue.replace(/\s+/g, " ").trim().slice(0, MAX_ISSUE_CHARS))
    .filter((issue) => issue.length > 0)
    .slice(0, MAX_ISSUES);

  const fix =
    typeof obj.fix === "string" ? obj.fix.replace(/\s+/g, " ").trim().slice(0, MAX_ISSUE_CHARS) : "";
  // "fix" with no concrete fault is not actionable — treat it as a pass.
  if (!passed && issues.length === 0 && fix) issues.push(fix);

  return { passed: passed || issues.length === 0, issues };
}

/** Ask the vision model to judge the rendered PNG. Null when the call fails. */
export async function reviewDesign(
  ai: CreativeAIClient,
  pngBase64: string,
  brief: string,
  format: CreativeFormat,
  composition?: string,
): Promise<DesignReview | null> {
  try {
    const response = await ai.models.generateContent({
      model: VISION_MODEL,
      contents: [
        {
          role: "user",
          parts: [
            { text: buildReviewPrompt(brief, format, composition) },
            { inlineData: { mimeType: "image/png", data: pngBase64 } },
          ],
        },
      ],
      config: { temperature: REVIEW_TEMPERATURE, responseMimeType: "application/json" },
    });
    const raw = response.text ?? "";
    if (process.env.CREATIVE_DEBUG) {
      console.log("[creative] review:", raw);
    }
    return parseReview(raw);
  } catch (err) {
    console.error("[creative] vision review failed:", err);
    return null;
  }
}

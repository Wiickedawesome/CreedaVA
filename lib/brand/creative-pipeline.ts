/**
 * The creative pipeline: brief in, a designed post out.
 *
 * The art director model designs every post from scratch — it decides the
 * background, the shapes, the photos, the positions, the colours, the fonts
 * and every word. Nothing is picked from a fixed template set. Steps:
 *   1. build the prompt from the brief, the brand design skill, the available
 *      fonts and the team's memory (approved / turned down / recent)
 *   2. parse the JSON design into a validated design document
 *   3. check the layout (off-canvas / overlapping text) and ask for one
 *      corrected pass when something is measurably wrong
 *   4. resolve the Unsplash photos the design asks for (`image` elements)
 *   5. draw it to a PNG with Satori (`renderPage`)
 *   6. look at the PNG with a vision model, and ask for one correction when it
 *      flags a visible fault
 *
 * A refinement ("make the headline bigger") sends the previous design back to
 * the model with the instruction and keeps the photographs already chosen.
 *
 * Kept out of the route so the sequence can be exercised without an
 * authenticated request.
 */

import type { CreativeAIClient } from "./ai-client";
import { fontFamilies, renderPage } from "./canvix-render";
import { BRAND_RULES, FORMATS, creativeFilename, type CreativeFormat } from "./creative";
import { CANVAS_DESIGN_RULES } from "./design-system";
import {
  designToPage,
  parseCreativeResponse,
  type CreativeDesign,
  type DesignPlan,
  type FontTable,
  type ParsedCreative,
} from "./creative-design";
import { emptyMemory, type DesignMemory } from "./creative-memory";
import { designIssues } from "./creative-qa";
import {
  photosUsedInMemory,
  resolveDesignPhotos,
  type PhotoCredit,
  type ResolvedPhotos,
} from "./creative-photo";
import { reviewDesign, type DesignReview } from "./creative-vision";

export type { DesignPlan } from "./creative-design";
export type { PhotoCredit } from "./creative-photo";
export type { DesignReview } from "./creative-vision";

/** Writes the design. Cheap next to an image model. */
export const PLANNER_MODEL = "gemini-3.5-flash-lite";

/** A little heat so the same brief does not land on the same layout every time. */
const DESIGN_TEMPERATURE = 1.0;

/** A refinement should change the design, not roll the dice again. */
const REFINE_TEMPERATURE = 0.7;

const MAX_PREVIOUS_DESIGN_CHARS = 20_000;

export interface RenderedCreative {
  plan: DesignPlan;
  design: CreativeDesign;
  /** Unsplash attribution for each photo the design uses (may be empty). */
  photos: PhotoCredit[];
  /** What the vision self-review said; null when the review could not run. */
  review: DesignReview | null;
  image: {
    dataUrl: string;
    width: number;
    height: number;
    filename: string;
  };
}

export type CreativeResult =
  | { ok: true; creative: RenderedCreative }
  | {
      ok: false;
      reason: "planning-failed" | "malformed" | "render-failed";
      /** Present when the words survive even though the picture did not. */
      plan?: DesignPlan;
    };

/** A follow-up instruction on an existing design. */
export interface RefineRequest {
  /** The design JSON from a previous response. */
  previous: unknown;
  instruction: string;
}

function truncate(text: string, max: number): string {
  const oneLine = text.replace(/\s+/g, " ").trim();
  return oneLine.length > max ? `${oneLine.slice(0, max - 1)}…` : oneLine;
}

function fontLines(fonts: FontTable): string {
  return Object.values(fonts)
    .map((font) => {
      const italic = font.hasItalic ? ", italic" : "";
      return `- ${font.name} (${font.weights.join("/")}${italic})`;
    })
    .join("\n");
}

/** What the team approved, turned down and saw recently. */
export function memoryPrompt(memory: DesignMemory): string {
  const sections: string[] = [];

  if (memory.approved.length > 0) {
    const lines = [
      "APPROVED EARLIER — the team liked these. Match their level of finish and direction; do not copy the layout.",
    ];
    for (const item of memory.approved) {
      lines.push(`- "${item.composition}" — brief: "${truncate(item.brief, 80)}"`);
    }
    const example = memory.approved.find((item) => item.design);
    if (example?.design) {
      lines.push(
        "An approved design, for reference only — build a new one, never reuse this layout:\n" +
          JSON.stringify(example.design).slice(0, 5000),
      );
    }
    sections.push(lines.join("\n"));
  }

  if (memory.rejected.length > 0) {
    sections.push(
      [
        "TURNED DOWN BY THE TEAM — do not repeat these approaches:",
        ...memory.rejected.map((item) => `- "${item.composition}"`),
      ].join("\n"),
    );
  }

  if (memory.recent.length > 0) {
    sections.push(
      [
        "RECENT COMPOSITIONS — already used. Build a different layout, ground colour and structure:",
        ...memory.recent.map((item) => `- "${item.composition}"`),
      ].join("\n"),
    );
  }

  return sections.join("\n\n");
}

const ELEMENT_SCHEMA = `ELEMENTS — "elements" draws in order: first is at the back, last is on top
- text: { "type":"text", "x":72, "y":96, "width":936, "text":"…", "fontFamily":"Poppins", "fontSize":96, "bold":true, "italic":false, "fill":"#F7F7F2", "align":"left", "lineHeight":1.05, "letterSpacing":-2, "rotation":0, "opacity":1 }
- rect: { "type":"rect", "x":72, "y":820, "width":420, "height":96, "fill":"#005148", "cornerRadius":48, "stroke":"transparent", "strokeWidth":0, "rotation":0, "opacity":1 }
- ellipse: { "type":"ellipse", "x":760, "y":120, "width":260, "height":260, "fill":"#3FD9C0", "opacity":0.2 }
- triangle or star: same fields as rect; optional "numPoints" (5) and "innerRatio" (0.5)
- line: { "type":"line", "x":72, "y":430, "width":300, "stroke":"#3FD9C0", "strokeWidth":4, "dashed":false, "rotation":0 }
- sticker: { "type":"sticker", "x":820, "y":700, "width":150, "char":"📞", "rotation":0 }
- image: { "type":"image", "x":72, "y":560, "width":936, "height":540, "query":"woman laptop office", "cornerRadius":28, "rotation":0, "opacity":1 } — a real Unsplash photograph cropped into the box; "query" is 1–3 plain nouns (see §6)
- logo: { "type":"logo", "x":72, "y":64, "width":56, "tone":"paper" } — "tone" is "brand" | "ink" | "paper" | "white" | "accent"; the mark keeps its own aspect
- A shape may use "fillGradient":{"type":"linear","from":"#005148","to":"#06211D","angle":135} instead of "fill".
- Colours accept only the palette hex values above plus "transparent".`;

const HARD_RULES = `HARD RULES
- Every word comes from the brief. Never invent numbers, names, prices, dates, claims, phone numbers, emails, URLs or QR codes.
- Include exactly ONE "logo" element.
- 8 to 24 elements. At least one text element. One clear focal point.
- Keep text at least 72 px from every edge. No text box may overlap another text.
- A text box must fit its longest line: at fontSize S, bold Poppins averages about 0.58 × S px per character. Reduce fontSize rather than let a word break.
- Follow the §2 type scale; when a size feels borderline, go bigger and bolder, not smaller.
- Use only the palette. Text must contrast with what is behind it.
- Never repeat a composition from the RECENT list above.`;

const RESPONSE_SHAPE = `Return ONLY valid JSON, no markdown fence:
{
  "composition": "one line naming the layout you built, e.g. 'left-aligned headline beside a photo card on brand-deep, pill CTA at the bottom'",
  "background": { "type":"solid", "color":"#06211D" },
  "elements": [ ... ],
  "caption": "2–4 sentences for the post body, no hashtags",
  "hashtags": ["lowercase", "no leading #", "up to 8"]
}`;

export function buildDesignPrompt(
  brief: string,
  format: CreativeFormat,
  fonts: FontTable,
  memory: DesignMemory = emptyMemory(),
): string {
  const spec = FORMATS[format];
  const memorySection = memoryPrompt(memory);

  return `You are the art director for CreedaVA — a managed virtual-assistant company in Belize serving small businesses in the United States. Design ONE social media graphic from the brief. You choose everything: layout, shapes, photos, colours, type and every word.

CANVAS
${spec.width} × ${spec.height} px — ${spec.label} (${spec.usage}). Origin (0,0) is the top-left; units are pixels.

${BRAND_RULES}

${CANVAS_DESIGN_RULES}

FONTS — "fontFamily" must be one of these exact names
${fontLines(fonts)}

${ELEMENT_SCHEMA}

${memorySection ? `${memorySection}\n` : ""}${HARD_RULES}

${RESPONSE_SHAPE}

BRIEF
${brief}`;
}

/** Prompt for a one-shot correction after `designIssues` or the vision review found faults. */
export function buildCorrectionPrompt(
  base: string,
  design: CreativeDesign,
  issues: string[],
): string {
  return `${base}

CORRECTIONS — the design you just returned has these problems. Fix every one and return the complete corrected design in the same JSON format; keep everything that already works:
${issues.map((issue) => `- ${issue}`).join("\n")}

Keep an image element's "src" and "credit" exactly as they are when its photo should stay; change "query" only when the photo itself should change.

YOUR PREVIOUS DESIGN
${JSON.stringify(design).slice(0, MAX_PREVIOUS_DESIGN_CHARS)}`;
}

/** Prompt to edit an existing design from a plain-language instruction. */
export function buildRefinePrompt(
  brief: string,
  format: CreativeFormat,
  fonts: FontTable,
  previous: unknown,
  instruction: string,
): string {
  const spec = FORMATS[format];

  return `You are the art director for CreedaVA. You already designed the post below. Apply the requested change and return the complete updated design.

CANVAS
${spec.width} × ${spec.height} px — ${spec.label} (${spec.usage}).

${BRAND_RULES}

${CANVAS_DESIGN_RULES}

FONTS — "fontFamily" must be one of these exact names
${fontLines(fonts)}

${ELEMENT_SCHEMA}

${HARD_RULES}

THE DESIGN YOU MADE
${JSON.stringify(previous).slice(0, MAX_PREVIOUS_DESIGN_CHARS)}

THE CHANGE THE USER ASKED FOR
"${instruction}"

Rules for the edit:
- Change only what the request needs. Keep the layout, palette and copy that already work.
- Return the COMPLETE design (every element), not a diff.
- Keep an image element's "src" and "credit" exactly as they are when its photo should stay; change "query" only when the photo itself should change.
- Keep the caption and hashtags unless the change implies otherwise.

${RESPONSE_SHAPE}

BRIEF
${brief}`;
}

async function askModel(
  ai: CreativeAIClient,
  prompt: string,
  temperature: number,
): Promise<string | null> {
  try {
    const response = await ai.models.generateContent({
      model: PLANNER_MODEL,
      contents: prompt,
      config: { temperature, responseMimeType: "application/json" },
    });
    const raw = response.text ?? "";
    if (process.env.CREATIVE_DEBUG) {
      console.log("[creative] design:", raw);
    }
    return raw;
  } catch (err) {
    console.error("[creative] design planning failed:", err);
    return null;
  }
}

async function drawPng(
  design: CreativeDesign,
  width: number,
  height: number,
): Promise<Buffer> {
  const rendered = await renderPage(designToPage(design), width, height);
  return Buffer.from(await rendered.arrayBuffer());
}

/** One corrected design pass from a list of faults; null when it does not parse. */
async function correctedDesign(
  ai: CreativeAIClient,
  basePrompt: string,
  design: CreativeDesign,
  issues: string[],
  format: CreativeFormat,
  fonts: FontTable,
): Promise<ParsedCreative | null> {
  const raw = await askModel(
    ai,
    buildCorrectionPrompt(basePrompt, design, issues),
    REFINE_TEMPERATURE,
  );
  return raw === null ? null : parseCreativeResponse(raw, format, fonts);
}

interface ReviewFixContext {
  ai: CreativeAIClient;
  basePrompt: string;
  brief: string;
  format: CreativeFormat;
  fonts: FontTable;
  usedPhotos: string[];
  width: number;
  height: number;
}

interface ReviewFix {
  parsed: ParsedCreative;
  resolved: ResolvedPhotos;
  bytes: Buffer;
  review: DesignReview | null;
}

/**
 * Act on a failed vision review: one correction, re-resolved photos, re-render
 * and a second look. Kept only when that second look confirms it improved (or
 * could not run) — otherwise the first render stands.
 */
async function applyReviewFix(
  ctx: ReviewFixContext,
  current: { parsed: ParsedCreative; bytes: Buffer; review: DesignReview },
): Promise<ReviewFix | null> {
  const fixed = await correctedDesign(
    ctx.ai,
    ctx.basePrompt,
    current.parsed.design,
    current.review.issues,
    ctx.format,
    ctx.fonts,
  );
  if (!fixed) return null;

  const resolved = await resolveDesignPhotos(fixed.design, ctx.usedPhotos);
  let bytes: Buffer;
  try {
    bytes = await drawPng(resolved.renderDesign, ctx.width, ctx.height);
  } catch (err) {
    console.error("[creative] re-render failed:", err);
    return null;
  }

  const review = await reviewDesign(
    ctx.ai,
    bytes.toString("base64"),
    ctx.brief,
    ctx.format,
    fixed.plan.composition,
  );
  if (review && !review.passed && review.issues.length >= current.review.issues.length) {
    return null;
  }
  return { parsed: fixed, resolved, bytes, review };
}

/** Design one post and draw it. */
export async function buildCreative(
  ai: CreativeAIClient,
  brief: string,
  format: CreativeFormat,
  memory: DesignMemory = emptyMemory(),
  refine?: RefineRequest,
): Promise<CreativeResult> {
  const spec = FORMATS[format];
  const fonts = await fontFamilies();

  const basePrompt = refine
    ? buildRefinePrompt(brief, format, fonts, refine.previous, refine.instruction)
    : buildDesignPrompt(brief, format, fonts, memory);
  const temperature = refine ? REFINE_TEMPERATURE : DESIGN_TEMPERATURE;

  const raw = await askModel(ai, basePrompt, temperature);
  if (raw === null) return { ok: false, reason: "planning-failed" };

  let parsed = parseCreativeResponse(raw, format, fonts);
  if (!parsed) return { ok: false, reason: "malformed" };

  // One corrected pass when the layout has a measurable fault.
  const issues = designIssues(parsed.design, spec.width, spec.height);
  if (issues.length > 0) {
    const fixed = await correctedDesign(ai, basePrompt, parsed.design, issues, format, fonts);
    if (fixed && designIssues(fixed.design, spec.width, spec.height).length < issues.length) {
      parsed = fixed;
    }
  }

  const usedPhotos = photosUsedInMemory(memory);
  let resolved = await resolveDesignPhotos(parsed.design, usedPhotos);
  let bytes: Buffer;
  try {
    bytes = await drawPng(resolved.renderDesign, spec.width, spec.height);
  } catch (err) {
    console.error("[creative] render failed:", err);
    // The words are still worth returning; the picture can be retried.
    return { ok: false, reason: "render-failed", plan: parsed.plan };
  }

  // Vision self-review: look at the finished PNG before handing it back.
  let review = await reviewDesign(
    ai,
    bytes.toString("base64"),
    brief,
    format,
    parsed.plan.composition,
  );

  if (review && !review.passed) {
    const fix = await applyReviewFix(
      { ai, basePrompt, brief, format, fonts, usedPhotos, width: spec.width, height: spec.height },
      { parsed, bytes, review },
    );
    if (fix) {
      parsed = fix.parsed;
      resolved = fix.resolved;
      bytes = fix.bytes;
      review = fix.review;
    }
  }

  return {
    ok: true,
    creative: {
      plan: parsed.plan,
      design: parsed.design,
      photos: resolved.credits,
      review,
      image: {
        dataUrl: `data:image/png;base64,${bytes.toString("base64")}`,
        width: spec.width,
        height: spec.height,
        filename: creativeFilename(format),
      },
    },
  };
}

/**
 * The creative pipeline: brief in, rendered post out.
 *
 * The design comes from the vendored Canvix template library — 366 premade
 * templates (see `lib/brand/canvix/`). Three steps:
 *   1. the planner picks a template that suits the brief and the size
 *   2. the planner rewrites the template's text boxes for the brief, and
 *      writes the caption + hashtags
 *   3. the template is drawn to a PNG by `canvixImage` (Satori)
 *
 * Kept out of the route so the same sequence can be exercised without an
 * authenticated request.
 */

import { GoogleGenAI } from "@google/genai";
import { canvixImage, type TextOverrides } from "./canvix-render";
import {
  templatesForFormat,
  textSlots,
  type TextSlot,
} from "./canvix-templates";
import { BRAND_RULES, LIMITS, type CreativeFormat } from "./creative";
import type { TemplateDef } from "./canvix/templates/helpers";

/** Writes the copy. Text only, so cost is noise next to an image. */
export const PLANNER_MODEL = "gemini-3.5-flash-lite";

/** A little heat so the same brief does not land on the same template every time. */
const PICK_TEMPERATURE = 1.0;
const FILL_TEMPERATURE = 0.9;

export interface TemplatePlan {
  template: { slug: string; name: string };
  caption: string;
  hashtags: string[];
}

export interface RenderedCreative {
  plan: TemplatePlan;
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
      plan?: TemplatePlan;
    };

export function buildPickPrompt(
  brief: string,
  candidates: TemplateDef[],
): string {
  const menu = candidates.map((t) => `  ${t.slug} — ${t.name}`).join("\n");
  return `You are the art director for CreedaVA. Pick ONE template from this library for a social image.

BRIEF
${brief}

TEMPLATES (slug — name)
${menu}

Pick the template whose composition and mood best fits the brief.
Return ONLY valid JSON, no markdown fence: {"slug": "one slug from the list"}`;
}

export function buildFillPrompt(brief: string, slots: TextSlot[]): string {
  const boxes = slots
    .map(
      (slot) =>
        `  ${slot.index} — "${slot.text.replace(/\n/g, "\\n")}" (${slot.text.length} chars)`,
    )
    .join("\n");
  const example = slots
    .slice(0, 3)
    .map((slot) => `"${slot.index}": "replacement"`)
    .join(", ");
  return `You write the copy for one CreedaVA social post that uses a fixed design template.

BRIEF
${brief}

${BRAND_RULES}

The template's text boxes are listed below. For every numbered box, write the replacement text for this brief.
- Keep each text about the same length as the original — the layout was sized for it.
- If a box holds only a decoration (a quote mark, an arrow, a dash), return it unchanged.
- The current text is sample copy: never reuse its names, numbers, prices, dates or claims unless the brief has them too.

TEXT BOXES (index — current text — length)
${boxes}

Return ONLY valid JSON, no markdown fence:
{
  "texts": { ${example}, ... },
  "caption": "2-4 sentences for the post body, no hashtags",
  "hashtags": ["lowercase", "no leading #", "up to 8"]
}`;
}

/** Strip a markdown fence and any prose around the object. */
function parseJsonObject(raw: string): Record<string, unknown> | null {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced ? fenced[1] : raw;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const parsed: unknown = JSON.parse(body.slice(start, end + 1));
    return typeof parsed === "object" && parsed !== null
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function clampHashtags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((tag): tag is string => typeof tag === "string")
    .map((tag) =>
      tag
        .replace(/^#+/, "")
        .replace(/\s+/g, "")
        .trim()
        .slice(0, LIMITS.hashtag),
    )
    .filter((tag) => tag.length > 0)
    .slice(0, LIMITS.hashtags);
}

/** Pick a template from the format's bucket, or null when the request fails. */
export async function pickTemplate(
  ai: GoogleGenAI,
  brief: string,
  format: CreativeFormat,
  avoid: string[] = [],
): Promise<TemplateDef | null> {
  const candidates = templatesForFormat(format);
  if (candidates.length === 0) return null;

  // "Design another": avoid the templates already shown for this brief, so
  // the model is not offered them. Once everything has been shown, start over.
  const fresh = candidates.filter((t) => !avoid.includes(t.slug));
  const options = fresh.length > 0 ? fresh : candidates;

  try {
    const picked = await ai.models.generateContent({
      model: PLANNER_MODEL,
      contents: buildPickPrompt(brief, options),
      config: { temperature: PICK_TEMPERATURE },
    });
    const raw = picked.text ?? "";
    if (process.env.CREATIVE_DEBUG) {
      console.log("[creative] pick:", raw);
    }
    const parsed = parseJsonObject(raw);
    const slug = typeof parsed?.slug === "string" ? parsed.slug.trim() : "";
    const match = options.find((t) => t.slug === slug);
    if (match) return match;

    // The model named something outside the list (or nothing) — still make a
    // card rather than fail: fall back to a random candidate.
    return options[Math.floor(Math.random() * options.length)];
  } catch (err) {
    console.error("[creative] template pick failed:", err);
    return null;
  }
}

export interface FilledTemplate {
  overrides: TextOverrides;
  caption: string;
  hashtags: string[];
}

/** Rewrite the template's text boxes with copy for the brief. */
export async function fillTemplate(
  ai: GoogleGenAI,
  template: TemplateDef,
  brief: string,
): Promise<
  | { ok: true; filled: FilledTemplate }
  | { ok: false; reason: "planning-failed" | "malformed" }
> {
  const slots = textSlots(template);
  try {
    const res = await ai.models.generateContent({
      model: PLANNER_MODEL,
      contents: buildFillPrompt(brief, slots),
      config: { temperature: FILL_TEMPERATURE },
    });
    const raw = res.text ?? "";
    if (process.env.CREATIVE_DEBUG) {
      console.log("[creative] fill:", raw);
    }
    const parsed = parseJsonObject(raw);
    if (!parsed) return { ok: false, reason: "malformed" };

    const texts =
      typeof parsed.texts === "object" && parsed.texts !== null
        ? (parsed.texts as Record<string, unknown>)
        : {};
    const overrides: TextOverrides = {};
    for (const slot of slots) {
      const value = texts[String(slot.index)];
      if (typeof value !== "string") continue;
      const next = value.trim();
      if (!next) continue;
      // The template box was sized for the original string.
      const maxLength = Math.max(
        slot.text.length + 24,
        Math.ceil(slot.text.length * 1.6),
      );
      overrides[slot.index] = next.slice(0, maxLength);
    }

    const caption =
      typeof parsed.caption === "string"
        ? parsed.caption.trim().slice(0, LIMITS.caption)
        : "";
    if (!caption) return { ok: false, reason: "malformed" };

    return {
      ok: true,
      filled: {
        overrides,
        caption,
        hashtags: clampHashtags(parsed.hashtags),
      },
    };
  } catch (err) {
    console.error("[creative] template fill failed:", err);
    return { ok: false, reason: "planning-failed" };
  }
}

/** Run all three steps. */
export async function buildCreative(
  ai: GoogleGenAI,
  brief: string,
  format: CreativeFormat,
  avoid: string[] = [],
): Promise<CreativeResult> {
  const template = await pickTemplate(ai, brief, format, avoid);
  if (!template) return { ok: false, reason: "planning-failed" };

  const filled = await fillTemplate(ai, template, brief);
  if (!filled.ok) return filled;

  const plan: TemplatePlan = {
    template: { slug: template.slug, name: template.name },
    caption: filled.filled.caption,
    hashtags: filled.filled.hashtags,
  };

  try {
    const rendered = await canvixImage(template, 0, filled.filled.overrides);
    const bytes = Buffer.from(await rendered.arrayBuffer());
    const page = template.pages[0];
    const width = page.width || template.width;
    const height = page.height || template.height;
    return {
      ok: true,
      creative: {
        plan,
        image: {
          dataUrl: `data:image/png;base64,${bytes.toString("base64")}`,
          width,
          height,
          filename: `creedava-${template.slug}-${width}x${height}.png`,
        },
      },
    };
  } catch (err) {
    console.error("[creative] render failed:", err);
    // The words are still worth returning; the picture can be retried.
    return { ok: false, reason: "render-failed", plan };
  }
}

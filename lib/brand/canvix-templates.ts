/**
 * Querying the vendored Canvix template library (see `lib/brand/canvix/`).
 *
 * The studio offers four output sizes (feed, portrait, story, landscape); each
 * maps to the templates whose aspect ratio fits it, filtered to categories
 * that suit a social post (see FORMAT_CATEGORIES).
 */

import { TEMPLATES } from "./canvix/templates";
import type { TemplateDef } from "./canvix/templates/helpers";
import type { TextElement } from "./canvix/types";
import type { CreativeFormat } from "./creative";

/** True when the template's aspect ratio fits the requested studio format. */
function templateMatchesFormat(
  template: TemplateDef,
  format: CreativeFormat,
): boolean {
  const ratio = template.width / template.height;
  switch (format) {
    case "feed":
      return Math.abs(ratio - 1) <= 0.05;
    case "portrait":
      return Math.abs(ratio - 0.8) <= 0.05;
    case "story":
      return (
        Math.abs(ratio - 0.5625) <= 0.06 ||
        Math.abs(ratio - 0.6667) <= 0.03
      );
    case "landscape":
      return ratio >= 1.6 && ratio <= 2.4;
  }
}

/**
 * Categories a studio format's candidates may come from.
 *
 * `social` everywhere — print flyers and documents at the same ratio are not
 * social posts. Landscape also takes `presentation`: Canvix has only two
 * social designs in 16:9, and a deck cover reads fine as a link card.
 */
const FORMAT_CATEGORIES: Record<CreativeFormat, readonly string[]> = {
  feed: ["social"],
  portrait: ["social"],
  story: ["social"],
  landscape: ["social", "presentation"],
};

/** Templates that can be rendered for one of the studio's four sizes. */
export function templatesForFormat(format: CreativeFormat): TemplateDef[] {
  const allowed = FORMAT_CATEGORIES[format];
  return TEMPLATES.filter(
    (t) => allowed.includes(t.category) && templateMatchesFormat(t, format),
  );
}

export interface TextSlot {
  /** Index in `page.elements` — how the renderer keys text overrides. */
  index: number;
  text: string;
}

/** Every text box on the template's first page, in draw order. */
export function textSlots(template: TemplateDef): TextSlot[] {
  const page = template.pages[0];
  if (!page) return [];
  const slots: TextSlot[] = [];
  page.elements.forEach((el, index) => {
    if (el.type === "text") {
      slots.push({ index, text: (el as TextElement).text });
    }
  });
  return slots;
}

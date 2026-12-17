/**
 * Shared creative constants: the studio's four output sizes, the character
 * limits, the brand rules every prompt carries, and the download filename.
 *
 * The designs themselves come from the vendored Canvix template library
 * (`lib/brand/canvix/`); `creative-pipeline.ts` picks a template and fills it.
 */

export type CreativeFormat = "feed" | "portrait" | "story" | "landscape";

export interface FormatSpec {
  label: string;
  usage: string;
  /** Canvas size. */
  width: number;
  height: number;
}

export const FORMATS: Record<CreativeFormat, FormatSpec> = {
  feed: {
    label: "Feed",
    usage: "Facebook & LinkedIn",
    width: 1080,
    height: 1080,
  },
  portrait: {
    label: "Portrait",
    usage: "Instagram feed",
    width: 1080,
    height: 1350,
  },
  story: {
    label: "Story",
    usage: "Instagram & Facebook stories",
    width: 1080,
    height: 1920,
  },
  landscape: {
    label: "Landscape",
    usage: "Link preview and X",
    width: 1200,
    height: 630,
  },
};

export const FORMAT_IDS = Object.keys(FORMATS) as CreativeFormat[];

export function isFormat(value: string): value is CreativeFormat {
  return Object.hasOwn(FORMATS, value);
}

export const LIMITS = {
  brief: 1200,
  caption: 2200,
  hashtags: 12,
  hashtag: 40,
} as const;

/**
 * Brand rules that hold for every composition.
 *
 * Fixes wording and honesty only.
 */
export const BRAND_RULES = `BRAND
- CreedaVA is a managed virtual-assistant company in Belize serving small businesses in the United States. Real people, not software. Bilingual English and Spanish.
- Never invent statistics, percentages, review scores, client names, awards, prices or testimonials. If the brief contains no number, the design contains no number.
- Never put a phone number, email address, URL or QR code in the design. Contact details change and an image cannot be corrected afterwards.`;

/**
 * Filename for a download, so a folder of exports stays readable.
 */
export function creativeFilename(format: CreativeFormat, index = 0): string {
  const spec = FORMATS[format];
  return `creedava-${format}-${spec.width}x${spec.height}-${index + 1}.png`;
}

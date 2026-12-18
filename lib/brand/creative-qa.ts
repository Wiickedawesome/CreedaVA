/**
 * The studio's layout check — what is measurably wrong before a PNG is kept.
 *
 * Satori draws exactly what it is given: a text box that runs past the edge is
 * simply cut off, and two boxes at the same spot overprint. This module finds
 * those problems from the design document (no image needed) so the pipeline
 * can ask the model for one corrected pass.
 *
 * Deliberately only unambiguous faults: off-canvas text, text over text, and
 * text too small to read. Taste is not measured here.
 */

import type { CreativeDesign, DesignImage, DesignText } from "./creative-design";

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Average glyph width relative to fontSize for the vendored families. */
const CHAR_WIDTH_BOLD = 0.58;
const CHAR_WIDTH_REGULAR = 0.53;

/** The same 72 px margin the design skill asks for, with a few px of slack. */
const SAFE_MARGIN = 40;
const MIN_FONT_SIZE = 14;
const MIN_OVERLAP_PX = 120;

function linesFor(el: DesignText): number {
  const perLine = Math.max(
    1,
    Math.floor(el.width / (el.fontSize * (el.bold ? CHAR_WIDTH_BOLD : CHAR_WIDTH_REGULAR))),
  );
  return el.text
    .split("\n")
    .reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / perLine)), 0);
}

function textBox(el: DesignText): Box {
  return {
    x: el.x,
    y: el.y,
    width: el.width,
    height: linesFor(el) * el.fontSize * el.lineHeight,
  };
}

function overlapArea(a: Box, b: Box): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

function describe(el: DesignText): string {
  const snippet = el.text.length > 28 ? `${el.text.slice(0, 27)}…` : el.text;
  return `"${snippet}"`;
}

/** Problems a reader would see, as sentences the model can act on. */
export function designIssues(
  design: CreativeDesign,
  width: number,
  height: number,
): string[] {
  const issues: string[] = [];
  const texts = design.elements.filter((el): el is DesignText => el.type === "text");
  const boxes = texts.map(textBox);

  texts.forEach((el, i) => {
    const box = boxes[i];
    if (el.fontSize < MIN_FONT_SIZE) {
      issues.push(`${describe(el)} is only ${el.fontSize}px — too small to read; use at least 24px.`);
    }
    if (
      box.x < SAFE_MARGIN ||
      box.y < SAFE_MARGIN ||
      box.x + box.width > width - SAFE_MARGIN ||
      box.y + box.height > height - SAFE_MARGIN
    ) {
      issues.push(
        `${describe(el)} at (${Math.round(box.x)}, ${Math.round(box.y)}) size ${Math.round(box.width)}×${Math.round(box.height)} runs outside the canvas safe area — move it in or shrink the type.`,
      );
    }
  });

  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      if (overlapArea(boxes[i], boxes[j]) >= MIN_OVERLAP_PX) {
        issues.push(`${describe(texts[i])} overlaps ${describe(texts[j])} — separate them.`);
      }
    }
  }

  const images = design.elements.filter((el): el is DesignImage => el.type === "image");
  images.forEach((el) => {
    if (el.width < 80 || el.height < 80) {
      issues.push(
        `The photo at (${Math.round(el.x)}, ${Math.round(el.y)}) is ${Math.round(el.width)}×${Math.round(el.height)} — too small to read as a photo; make it at least 200px on both sides.`,
      );
    }
  });

  return issues;
}

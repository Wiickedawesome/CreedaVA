/**
 * The studio's design document — what the AI art director returns and the
 * renderer draws.
 *
 * The model is free to build the whole composition: background, every shape,
 * every text box, positions, colours and the logo. This module validates and
 * clamps that JSON (so a hallucinated coordinate or an invented colour cannot
 * break a render) and converts it into the element tree `renderPage` draws.
 *
 * The element model is the vendored Canvix document model (`./canvix/types`),
 * which the renderer already knows how to draw.
 */

import { LIMITS, FORMATS, type CreativeFormat } from "./creative";
import { PALETTE } from "./design-system";
import { brandMarkDataUrl } from "./mark";
import { unsplashPhotoId } from "@/lib/server/unsplash";
import {
  createImageElement,
  createLineElement,
  createShapeElement,
  createStickerElement,
  createTextElement,
  type PageData,
} from "./canvix/types";

export interface FontFamilyInfo {
  name: string;
  weights: number[];
  hasItalic: boolean;
}

export type FontTable = Record<string, FontFamilyInfo>;

export interface DesignGradient {
  type: "linear" | "radial";
  from: string;
  to: string;
  angle: number;
}

export type DesignBackground =
  | { type: "solid"; color: string }
  | { type: "gradient"; from: string; to: string; angle: number };

export type DesignAlign = "left" | "center" | "right";

export interface DesignText {
  type: "text";
  x: number;
  y: number;
  width: number;
  text: string;
  fontFamily: string;
  fontSize: number;
  bold: boolean;
  italic: boolean;
  fill: string;
  align: DesignAlign;
  lineHeight: number;
  letterSpacing: number;
  rotation: number;
  opacity: number;
}

export type ShapeType = "rect" | "ellipse" | "triangle" | "star";

export interface DesignShape {
  type: ShapeType;
  x: number;
  y: number;
  width: number;
  height: number;
  fill: string;
  fillGradient?: DesignGradient;
  stroke: string;
  strokeWidth: number;
  cornerRadius: number;
  numPoints: number;
  innerRatio: number;
  rotation: number;
  opacity: number;
}

export interface DesignLine {
  type: "line";
  x: number;
  y: number;
  width: number;
  stroke: string;
  strokeWidth: number;
  dashed: boolean;
  rotation: number;
  opacity: number;
}

export interface DesignSticker {
  type: "sticker";
  x: number;
  y: number;
  width: number;
  char: string;
  rotation: number;
  opacity: number;
}

/**
 * A real photograph from Unsplash, cropped into the box.
 *
 * The model only writes `query` (1–3 words). The server runs the search and
 * fills `src` + `credit`; on a later refinement the same `src` is reused so
 * the photo does not change behind the user's back.
 */
export interface DesignImage {
  type: "image";
  x: number;
  y: number;
  width: number;
  height: number;
  query: string;
  radius: number;
  /** images.unsplash.com CDN URL — server-filled, never trusted from model text. */
  src?: string;
  credit?: { name: string; url: string };
  rotation: number;
  opacity: number;
}

export type LogoColor = "brand" | "ink" | "paper" | "white" | "accent";

export const LOGO_TONES: Record<LogoColor, string> = {
  brand: PALETTE.brand,
  ink: PALETTE.ink,
  paper: PALETTE.paper,
  white: PALETTE.white,
  accent: PALETTE.accent,
};

export interface DesignLogo {
  type: "logo";
  x: number;
  y: number;
  width: number;
  tone: LogoColor;
  rotation: number;
  opacity: number;
}

export type DesignElement =
  | DesignText
  | DesignShape
  | DesignLine
  | DesignSticker
  | DesignImage
  | DesignLogo;

export interface CreativeDesign {
  background: DesignBackground;
  elements: DesignElement[];
}

export interface DesignPlan {
  composition: string;
  caption: string;
  hashtags: string[];
}

export interface ParsedCreative {
  design: CreativeDesign;
  plan: DesignPlan;
}

const HEX_COLOR = /^#(?:[0-9a-fA-F]{3}){1,2}$/;
const MAX_ELEMENTS = 40;
const MAX_TEXT_CHARS = 240;
const SHAPE_TYPES: readonly ShapeType[] = ["rect", "ellipse", "triangle", "star"];

/** The mark's viewBox is 406.57 × 458.8 — keep the aspect when we draw it. */
const MARK_NATURAL = { width: 406.57, height: 458.8 };
const MARK_ASPECT = MARK_NATURAL.height / MARK_NATURAL.width;

const FALLBACK_FONT: FontFamilyInfo = {
  name: "Inter",
  weights: [400, 700],
  hasItalic: true,
};

/** Strip a markdown fence and any prose around the JSON object. */
export function parseJsonObject(raw: string): Record<string, unknown> | null {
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

function numberIn(value: unknown, min: number, max: number): number | null {
  const n =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim() !== ""
        ? Number(value)
        : NaN;
  if (!Number.isFinite(n)) return null;
  return Math.min(max, Math.max(min, n));
}

function numberOr(value: unknown, min: number, max: number, fallback: number): number {
  return numberIn(value, min, max) ?? fallback;
}

function clampColor(value: unknown, fallback: string): string {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.toLowerCase() === "transparent") return "transparent";
    if (HEX_COLOR.test(trimmed)) return trimmed.toLowerCase();
  }
  return fallback.toLowerCase();
}

function parseGradient(value: unknown): DesignGradient | null {
  if (!value || typeof value !== "object") return null;
  const g = value as Record<string, unknown>;
  const from = clampColor(g.from, "");
  const to = clampColor(g.to, "");
  if (!from || !to || from === "transparent" || to === "transparent") return null;
  return {
    type: g.type === "radial" ? "radial" : "linear",
    from,
    to,
    angle: numberOr(g.angle, 0, 360, 135),
  };
}

function parseBackground(value: unknown): DesignBackground {
  if (value && typeof value === "object") {
    const bg = value as Record<string, unknown>;
    if (bg.type === "gradient") {
      const gradient = parseGradient(bg);
      if (gradient) {
        return {
          type: "gradient",
          from: gradient.from,
          to: gradient.to,
          angle: gradient.angle,
        };
      }
    }
    const color = clampColor(bg.color, "");
    if (color && color !== "transparent") return { type: "solid", color };
  }
  return { type: "solid", color: PALETTE.paper };
}

function luminance(color: string): number {
  const hex = color.replace("#", "");
  const full =
    hex.length === 3
      ? hex
          .split("")
          .map((c) => c + c)
          .join("")
      : hex;
  const channel = (start: number) => {
    const v = parseInt(full.slice(start, start + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
}

function backgroundIsDark(background: DesignBackground): boolean {
  const hex = background.type === "solid" ? background.color : background.from;
  return luminance(hex) < 0.4;
}

function pickFont(value: unknown, fonts: FontTable): FontFamilyInfo {
  const name = typeof value === "string" ? value.trim() : "";
  if (fonts[name]) return fonts[name];
  return fonts[FALLBACK_FONT.name] ?? Object.values(fonts)[0] ?? FALLBACK_FONT;
}

function parseText(
  raw: Record<string, unknown>,
  fonts: FontTable,
  width: number,
  height: number,
): DesignText | null {
  const text =
    typeof raw.text === "string"
      ? raw.text.replace(/\s+/g, " ").trim().slice(0, MAX_TEXT_CHARS)
      : "";
  if (!text) return null;

  const x = numberIn(raw.x, -width, width);
  const y = numberIn(raw.y, -height, height);
  const boxWidth = numberIn(raw.width, 80, width);
  if (x === null || y === null || boxWidth === null) return null;

  const font = pickFont(raw.fontFamily, fonts);
  const fontSize = numberOr(raw.fontSize, 10, Math.min(400, height * 0.4), 48);
  const align: DesignAlign =
    raw.align === "center" || raw.align === "right" ? raw.align : "left";

  return {
    type: "text",
    x,
    y,
    width: boxWidth,
    text,
    fontFamily: font.name,
    fontSize,
    bold: raw.bold === true && font.weights.includes(700),
    italic: raw.italic === true && font.hasItalic,
    fill: clampColor(raw.fill, PALETTE.ink),
    align,
    lineHeight: numberOr(raw.lineHeight, 0.8, 2, 1.15),
    letterSpacing: numberOr(raw.letterSpacing, -fontSize * 0.08, fontSize * 0.3, 0),
    rotation: numberOr(raw.rotation, -180, 180, 0),
    opacity: numberOr(raw.opacity, 0, 1, 1),
  };
}

function parseShape(
  raw: Record<string, unknown>,
  width: number,
  height: number,
): DesignShape | null {
  const type = raw.type as ShapeType;
  if (!SHAPE_TYPES.includes(type)) return null;

  const x = numberIn(raw.x, -width, width);
  const y = numberIn(raw.y, -height, height);
  const w = numberIn(raw.width, 2, width * 2);
  const h = numberIn(raw.height, 2, height * 2);
  if (x === null || y === null || w === null || h === null) return null;

  const fillGradient = parseGradient(raw.fillGradient);
  const fill = clampColor(raw.fill, fillGradient ? "transparent" : PALETTE.brand);
  const stroke = clampColor(raw.stroke, "transparent");
  const strokeWidth = numberOr(raw.strokeWidth, 0, 32, 0);
  const visible =
    Boolean(fillGradient) ||
    fill !== "transparent" ||
    (stroke !== "transparent" && strokeWidth > 0);
  if (!visible) return null;

  const shape: DesignShape = {
    type,
    x,
    y,
    width: w,
    height: h,
    fill,
    stroke,
    strokeWidth,
    cornerRadius: numberOr(raw.cornerRadius, 0, Math.min(w, h) / 2, 0),
    numPoints: numberOr(raw.numPoints, 3, 16, 5),
    innerRatio: numberOr(raw.innerRatio, 0.15, 0.85, 0.55),
    rotation: numberOr(raw.rotation, -180, 180, 0),
    opacity: numberOr(raw.opacity, 0, 1, 1),
  };
  if (fillGradient) shape.fillGradient = fillGradient;
  return shape;
}

function parseLine(
  raw: Record<string, unknown>,
  width: number,
  height: number,
): DesignLine | null {
  const x = numberIn(raw.x, -width, width);
  const y = numberIn(raw.y, -height, height);
  const lineWidth = numberIn(raw.width, 1, width * 1.5);
  if (x === null || y === null || lineWidth === null) return null;

  return {
    type: "line",
    x,
    y,
    width: lineWidth,
    stroke: clampColor(raw.stroke, PALETTE.ink),
    strokeWidth: numberOr(raw.strokeWidth, 1, 24, 2),
    dashed: raw.dashed === true,
    rotation: numberOr(raw.rotation, -180, 180, 0),
    opacity: numberOr(raw.opacity, 0, 1, 1),
  };
}

function parseSticker(
  raw: Record<string, unknown>,
  width: number,
  height: number,
): DesignSticker | null {
  const char = typeof raw.char === "string" ? raw.char.trim() : "";
  const points = Array.from(char);
  if (points.length === 0 || points.length > 8) return null;

  const x = numberIn(raw.x, -width, width);
  const y = numberIn(raw.y, -height, height);
  if (x === null || y === null) return null;

  return {
    type: "sticker",
    x,
    y,
    width: numberOr(raw.width, 24, width * 0.6, 120),
    char,
    rotation: numberOr(raw.rotation, -180, 180, 0),
    opacity: numberOr(raw.opacity, 0, 1, 1),
  };
}

function parseLogo(
  raw: Record<string, unknown>,
  width: number,
  height: number,
): DesignLogo {
  const tone =
    typeof raw.tone === "string" && raw.tone in LOGO_TONES
      ? (raw.tone as LogoColor)
      : "brand";
  return {
    type: "logo",
    x: numberOr(raw.x, 0, width, 72),
    y: numberOr(raw.y, 0, height, 64),
    width: numberOr(raw.width, 24, 240, 56),
    tone,
    rotation: numberOr(raw.rotation, -45, 45, 0),
    opacity: numberOr(raw.opacity, 0, 1, 1),
  };
}

function parseCredit(value: unknown): DesignImage["credit"] {
  if (!value || typeof value !== "object") return undefined;
  const credit = value as Record<string, unknown>;
  const name = typeof credit.name === "string" ? credit.name.trim().slice(0, 120) : "";
  const url = typeof credit.url === "string" ? credit.url.trim() : "";
  if (!name || !/^https:\/\/unsplash\.com\//.test(url)) return undefined;
  return { name, url: url.slice(0, 300) };
}

function parseImage(
  raw: Record<string, unknown>,
  width: number,
  height: number,
): DesignImage | null {
  const query =
    typeof raw.query === "string" ? raw.query.replace(/\s+/g, " ").trim().slice(0, 80) : "";
  if (!query) return null;

  const x = numberIn(raw.x, -width, width);
  const y = numberIn(raw.y, -height, height);
  const w = numberIn(raw.width, 60, width * 1.5);
  const h = numberIn(raw.height, 60, height * 1.5);
  if (x === null || y === null || w === null || h === null) return null;

  const image: DesignImage = {
    type: "image",
    x,
    y,
    width: w,
    height: h,
    query,
    radius: numberOr(raw.cornerRadius ?? raw.radius, 0, Math.min(w, h) / 2, 0),
    rotation: numberOr(raw.rotation, -30, 30, 0),
    opacity: numberOr(raw.opacity, 0, 1, 1),
  };

  // Only an images.unsplash.com URL is accepted as a resolved photo — anything
  // else the model invents is ignored and the server searches for the query.
  if (typeof raw.src === "string" && unsplashPhotoId(raw.src)) {
    image.src = raw.src;
    const credit = parseCredit(raw.credit);
    if (credit) image.credit = credit;
  }
  return image;
}

function parseElements(
  value: unknown,
  fonts: FontTable,
  width: number,
  height: number,
): DesignElement[] {
  if (!Array.isArray(value)) return [];
  const elements: DesignElement[] = [];
  let hasLogo = false;

  for (const item of value.slice(0, MAX_ELEMENTS)) {
    if (!item || typeof item !== "object") continue;
    const raw = item as Record<string, unknown>;
    let element: DesignElement | null = null;

    if (raw.type === "text") element = parseText(raw, fonts, width, height);
    else if (raw.type === "line") element = parseLine(raw, width, height);
    else if (raw.type === "sticker") element = parseSticker(raw, width, height);
    else if (raw.type === "image") element = parseImage(raw, width, height);
    else if (raw.type === "logo") {
      if (hasLogo) continue;
      hasLogo = true;
      element = parseLogo(raw, width, height);
    } else if (typeof raw.type === "string" && SHAPE_TYPES.includes(raw.type as ShapeType)) {
      element = parseShape(raw, width, height);
    }

    if (element) elements.push(element);
  }
  return elements;
}

/** Add the brand mark when the model left it out, so every post is branded. */
function ensureLogo(elements: DesignElement[], background: DesignBackground): DesignElement[] {
  if (elements.some((el) => el.type === "logo")) return elements;
  const logo: DesignLogo = {
    type: "logo",
    x: 72,
    y: 64,
    width: 56,
    tone: backgroundIsDark(background) ? "paper" : "brand",
    rotation: 0,
    opacity: 1,
  };
  return [...elements, logo];
}

/**
 * Parse the model's JSON into a validated design + plan, or null when it is
 * unusable (no text, no caption, not JSON).
 */
export function parseCreativeResponse(
  raw: string,
  format: CreativeFormat,
  fonts: FontTable,
): ParsedCreative | null {
  const obj = parseJsonObject(raw);
  if (!obj) return null;

  const spec = FORMATS[format];
  const background = parseBackground(obj.background);
  const elements = ensureLogo(
    parseElements(obj.elements, fonts, spec.width, spec.height),
    background,
  );
  if (!elements.some((el) => el.type === "text")) return null;

  const caption =
    typeof obj.caption === "string"
      ? obj.caption.trim().slice(0, LIMITS.caption)
      : "";
  if (!caption) return null;

  const composition =
    typeof obj.composition === "string" && obj.composition.trim()
      ? obj.composition.trim().slice(0, 200)
      : "Custom layout";

  return {
    design: { background, elements },
    plan: {
      composition,
      caption,
      hashtags: clampHashtags(obj.hashtags),
    },
  };
}

function toCanvixElement(el: DesignElement) {
  switch (el.type) {
    case "text":
      return createTextElement({
        x: el.x,
        y: el.y,
        width: el.width,
        height: 0,
        text: el.text,
        fontFamily: el.fontFamily,
        fontSize: el.fontSize,
        bold: el.bold,
        italic: el.italic,
        fill: el.fill,
        align: el.align,
        lineHeight: el.lineHeight,
        letterSpacing: el.letterSpacing,
        rotation: el.rotation,
        opacity: el.opacity,
      });
    case "rect":
    case "ellipse":
    case "triangle":
    case "star":
      return createShapeElement(el.type, {
        x: el.x,
        y: el.y,
        width: el.width,
        height: el.height,
        fill: el.fill,
        fillGradient: el.fillGradient ?? null,
        stroke: el.stroke,
        strokeWidth: el.strokeWidth,
        cornerRadius: el.cornerRadius,
        numPoints: el.numPoints,
        innerRatio: el.innerRatio,
        rotation: el.rotation,
        opacity: el.opacity,
      });
    case "line":
      return createLineElement({
        x: el.x,
        y: el.y,
        width: el.width,
        height: 0,
        stroke: el.stroke,
        strokeWidth: el.strokeWidth,
        dashed: el.dashed,
        rotation: el.rotation,
        opacity: el.opacity,
      });
    case "sticker":
      return createStickerElement(el.char, {
        x: el.x,
        y: el.y,
        width: el.width,
        height: el.width,
        fontSize: Math.round(el.width * 0.85),
        rotation: el.rotation,
        opacity: el.opacity,
      });
    case "image": {
      // `src` is the data URL the photo resolver set, or the Unsplash URL.
      if (!el.src) return null;
      return createImageElement(el.src, el.width, el.height, {
        x: el.x,
        y: el.y,
        width: el.width,
        height: el.height,
        radius: el.radius,
        rotation: el.rotation,
        opacity: el.opacity,
      });
    }
    case "logo": {
      const src = brandMarkDataUrl(LOGO_TONES[el.tone]);
      if (!src) return null;
      return createImageElement(src, MARK_NATURAL.width, MARK_NATURAL.height, {
        x: el.x,
        y: el.y,
        width: el.width,
        height: Math.round(el.width * MARK_ASPECT),
        radius: 0,
        rotation: el.rotation,
        opacity: el.opacity,
      });
    }
  }
}

/** Turn a validated design into the page the renderer draws. */
export function designToPage(design: CreativeDesign): PageData {
  const elements = design.elements
    .map(toCanvixElement)
    .filter((el): el is NonNullable<typeof el> => el !== null);
  return { id: "ai-design", background: design.background, elements };
}

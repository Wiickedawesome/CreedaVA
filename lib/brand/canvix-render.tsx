/**
 * Draws a design page with Satori (`next/og` `ImageResponse`).
 *
 * The studio's art director produces a design document (see
 * `creative-design.ts`); this module is the one place that turns its element
 * tree into pixels. Elements are mapped onto absolutely-positioned divs and
 * inline SVG: text, rect, ellipse, triangle, star, path, line, emoji stickers
 * and images (the brand mark).
 *
 * Fonts: Satori cannot read WOFF2, so the 52 families live in
 * `public/fonts/canvix/` as TTF files (fetched by
 * `scripts/fetch-canvix-fonts.mjs`). Only the families the page's text
 * actually uses are handed to Satori — handing it all of them would make
 * every render parse ~12 MB of fonts.
 */

import { readFile } from "node:fs/promises";
import path from "node:path";
import type { CSSProperties } from "react";
import { ImageResponse } from "next/og";
import type {
  AnyElement,
  ImageElement,
  LineElement,
  PageData,
  ShapeElement,
  StickerElement,
  TextElement,
} from "./canvix/types";
import type { FontFamilyInfo, FontTable } from "./creative-design";

interface FontEntry {
  weight: 400 | 700;
  style?: "italic";
  file: string;
}

type FontManifest = Record<string, FontEntry[]>;

interface SatoriFont {
  name: string;
  data: Buffer;
  weight: 400 | 700;
  style: "normal" | "italic";
}

const FONT_DIR = path.join(process.cwd(), "public", "fonts", "canvix");

let manifestPromise: Promise<FontManifest> | null = null;
const fontBufferCache = new Map<string, Promise<Buffer>>();

function loadManifest(): Promise<FontManifest> {
  manifestPromise ??= readFile(path.join(FONT_DIR, "manifest.json"), "utf8")
    .then((raw) => JSON.parse(raw) as FontManifest)
    .catch((err: unknown) => {
      manifestPromise = null;
      throw err;
    });
  return manifestPromise;
}

/**
 * The font families that can be drawn, with the weights/styles each one has.
 * The art director's prompt lists these so it can only name fonts that exist.
 */
export async function fontFamilies(): Promise<FontTable> {
  const manifest = await loadManifest();
  const table: FontTable = {};
  for (const [name, entries] of Object.entries(manifest)) {
    const info: FontFamilyInfo = {
      name,
      weights: [...new Set(entries.map((entry) => entry.weight))].sort(),
      hasItalic: entries.some((entry) => entry.style === "italic"),
    };
    table[name] = info;
  }
  return table;
}

function loadFontFile(file: string): Promise<Buffer> {
  let cached = fontBufferCache.get(file);
  if (!cached) {
    cached = readFile(path.join(FONT_DIR, file));
    cached.catch(() => fontBufferCache.delete(file));
    fontBufferCache.set(file, cached);
  }
  return cached;
}

/** Every font family the page's text elements ask for. */
function pageFamilies(page: PageData): Set<string> {
  const families = new Set<string>();
  for (const el of page.elements) {
    if (el.type === "text") families.add(el.fontFamily);
    if (el.type === "group") {
      for (const child of el.children) {
        if (child.type === "text") families.add(child.fontFamily);
      }
    }
  }
  return families;
}

/** Load only the TTFs a page needs. */
async function pageFonts(page: PageData): Promise<SatoriFont[]> {
  const [manifest, families] = await Promise.all([
    loadManifest(),
    Promise.resolve(pageFamilies(page)),
  ]);

  const fonts: SatoriFont[] = [];
  for (const family of families) {
    const entries = manifest[family];
    if (!entries) {
      console.warn(`[canvix-render] no vendored font for "${family}"`);
      continue;
    }
    for (const entry of entries) {
      fonts.push({
        name: family,
        data: await loadFontFile(entry.file),
        weight: entry.weight,
        style: entry.style ?? "normal",
      });
    }
  }
  return fonts;
}

/** Satori throws on `undefined` style values — drop them before rendering. */
function clean(style: CSSProperties): CSSProperties {
  for (const key of Object.keys(style) as (keyof CSSProperties)[]) {
    if (style[key] === undefined) delete style[key];
  }
  return style;
}

function rotationStyle(el: { rotation: number }) {
  if (!el.rotation) return {};
  return {
    transform: `rotate(${el.rotation}deg)`,
    transformOrigin: "top left" as const,
  };
}

function opacityStyle(el: { opacity: number }) {
  return el.opacity !== 1 ? { opacity: el.opacity } : {};
}

function gradientCss(g: NonNullable<ShapeElement["fillGradient"]>): string {
  // Canvix angles run clockwise from "to the right"; CSS runs from "to the
  // top", so the CSS angle is Canvix's + 90.
  if (g.type === "radial") return `radial-gradient(circle, ${g.from}, ${g.to})`;
  return `linear-gradient(${g.angle + 90}deg, ${g.from}, ${g.to})`;
}

function shapeBackground(el: ShapeElement): string | undefined {
  if (el.fillGradient) return gradientCss(el.fillGradient);
  if (el.fill && el.fill !== "transparent") return el.fill;
  return undefined;
}

function shapeBorder(el: ShapeElement): string | undefined {
  if (!el.stroke || el.stroke === "transparent" || !el.strokeWidth) return undefined;
  return `${el.strokeWidth}px solid ${el.stroke}`;
}

function svgDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function starPoints(numPoints: number, innerRatio: number): string {
  const cx = 50;
  const cy = 50;
  const outer = 50;
  const inner = outer * innerRatio;
  const points: string[] = [];
  const step = Math.PI / numPoints;
  for (let i = 0; i < numPoints * 2; i += 1) {
    const r = i % 2 === 0 ? outer : inner;
    const angle = i * step - Math.PI / 2;
    points.push(`${(cx + r * Math.cos(angle)).toFixed(2)},${(cy + r * Math.sin(angle)).toFixed(2)}`);
  }
  return points.join(" ");
}

function shapeSvg(el: ShapeElement): string | null {
  const fill = el.fill && el.fill !== "transparent" ? el.fill : "none";
  const stroke = el.stroke && el.stroke !== "transparent" ? el.stroke : "none";
  const strokeAttr = stroke === "none" ? "" : ` stroke="${stroke}" stroke-width="${el.strokeWidth}"`;

  if (el.type === "triangle") {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="none"><polygon points="50,0 100,100 0,100" fill="${fill}"${strokeAttr}/></svg>`;
  }
  if (el.type === "star") {
    const points = starPoints(el.numPoints ?? 5, el.innerRatio ?? 0.55);
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="none"><polygon points="${points}" fill="${fill}"${strokeAttr}/></svg>`;
  }
  if (el.type === "path") {
    const d = el.pathData;
    if (!d) return null;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="none"><path d="${d}" fill="${fill}" fill-rule="evenodd"${strokeAttr}/></svg>`;
  }
  return null;
}

function ShapeEl({ el }: { el: ShapeElement }) {
  const box = {
    position: "absolute" as const,
    left: el.x,
    top: el.y,
    width: el.width,
    height: el.height,
    ...opacityStyle(el),
    ...rotationStyle(el),
  };

  if (el.type === "rect" || el.type === "ellipse") {
    return (
      <div
        style={clean({
          ...box,
          background: shapeBackground(el),
          borderRadius: el.type === "ellipse" ? "50%" : el.cornerRadius || undefined,
          border: shapeBorder(el),
        })}
      />
    );
  }

  const svg = shapeSvg(el);
  if (!svg) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- next/image is unsupported in ImageResponse
    <img
      src={svgDataUrl(svg)}
      alt=""
      width={el.width}
      height={el.height}
      style={box}
    />
  );
}

/**
 * Satori only offsets a line by `textAlign` when the text wrapped into more
 * than one line (`Z.length > 1` in its text layout), so a single-line centred
 * or right-aligned box renders flush left — seen 2026-12-18 as pill CTA
 * labels hugging the pill's left edge. Flex alignment on the box moves the
 * one-line text; `textAlign` still aligns the lines of a wrapped block.
 */
function textCrossAlignment(align: TextElement["align"]) {
  if (align === "center") return "center";
  if (align === "right") return "flex-end";
  return undefined;
}

function TextEl({ el }: { el: TextElement }) {
  return (
    <div
      style={clean({
        position: "absolute",
        left: el.x,
        top: el.y,
        width: el.width,
        display: "flex",
        flexDirection: "column",
        alignItems: textCrossAlignment(el.align),
        fontFamily: el.fontFamily,
        fontSize: el.fontSize,
        fontWeight: el.bold ? 700 : 400,
        fontStyle: el.italic ? "italic" : "normal",
        textDecoration: el.underline ? "underline" : undefined,
        color: el.fill,
        textAlign: el.align === "justify" ? "left" : el.align,
        lineHeight: el.lineHeight,
        letterSpacing: el.letterSpacing || undefined,
        whiteSpace: "pre-wrap",
        ...opacityStyle(el),
        ...rotationStyle(el),
      })}
    >
      {el.text}
    </div>
  );
}

function LineEl({ el }: { el: LineElement }) {
  const thickness = Math.max(el.strokeWidth, 1);
  const fill = el.dashed
    ? `repeating-linear-gradient(90deg, ${el.stroke} 0px, ${el.stroke} ${thickness * 3}px, transparent ${thickness * 3}px, transparent ${thickness * 6}px)`
    : el.stroke;

  return (
    <div
      style={{
        position: "absolute",
        left: el.x,
        top: el.y - thickness / 2,
        width: el.width,
        height: thickness,
        display: "flex",
        background: fill,
        ...opacityStyle(el),
        ...(el.rotation
          ? {
              transform: `rotate(${el.rotation}deg)`,
              transformOrigin: "left center" as const,
            }
          : {}),
      }}
    />
  );
}

function StickerEl({ el }: { el: StickerElement }) {
  return (
    <div
      style={{
        position: "absolute",
        left: el.x,
        top: el.y,
        width: el.width,
        height: el.height,
        display: "flex",
        fontSize: el.fontSize,
        lineHeight: 1,
        ...opacityStyle(el),
        ...rotationStyle(el),
      }}
    >
      {el.char}
    </div>
  );
}

function ImageEl({ el }: { el: ImageElement }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- next/image is unsupported in ImageResponse
    <img
      src={el.src}
      alt=""
      width={el.width}
      height={el.height}
      style={clean({
        position: "absolute",
        left: el.x,
        top: el.y,
        width: el.width,
        height: el.height,
        borderRadius: el.radius || undefined,
        ...opacityStyle(el),
        ...rotationStyle(el),
      })}
    />
  );
}

function renderElement(el: AnyElement, index: number) {
  if (!el.visible) return null;
  switch (el.type) {
    case "text":
      return <TextEl key={el.id || index} el={el} />;
    case "rect":
    case "ellipse":
    case "triangle":
    case "star":
    case "path":
      return <ShapeEl key={el.id || index} el={el} />;
    case "line":
      return <LineEl key={el.id || index} el={el} />;
    case "sticker":
      return <StickerEl key={el.id || index} el={el} />;
    case "image":
      return <ImageEl key={el.id || index} el={el} />;
    default:
      // table/frame/chart/... — the studio's design document never emits them.
      return null;
  }
}

function pageBackground(page: PageData): string | undefined {
  const bg = page.background;
  if (bg.type === "solid") return bg.color === "transparent" ? undefined : bg.color;
  // Same angle convention as shape gradients (Canvix 0° = →, CSS 90° = →).
  return `linear-gradient(${bg.angle + 90}deg, ${bg.from}, ${bg.to})`;
}

/** Draw one design page as a PNG. */
export async function renderPage(
  page: PageData,
  width: number,
  height: number,
): Promise<ImageResponse> {
  const fonts = await pageFonts(page);

  return new ImageResponse(
    (
      <div
        style={clean({
          position: "relative",
          display: "flex",
          width: "100%",
          height: "100%",
          background: pageBackground(page),
        })}
      >
        {page.elements.map((el, i) => renderElement(el, i))}
      </div>
    ),
    { width, height, fonts, emoji: "twemoji" },
  );
}

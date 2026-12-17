/**
 * Renders a vendored Canvix template (see `lib/brand/canvix/`) with Satori.
 *
 * Canvix draws its templates with Konva in the browser. Here the same element
 * tree is mapped onto absolutely-positioned divs and inline SVG, drawn by
 * `next/og`'s `ImageResponse`. Only the element types the 366 templates
 * actually use are handled: text, rect, ellipse, triangle, star, path, line and
 * emoji stickers.
 *
 * Fonts: Satori cannot read WOFF2, so the template fonts live in
 * `public/fonts/canvix/` as TTF files (fetched by
 * `scripts/fetch-canvix-fonts.mjs`). Only the families the chosen template
 * uses are handed to Satori — handing it all 52 would make every render parse
 * ~11 MB of fonts.
 */

import { readFile } from "node:fs/promises";
import path from "node:path";
import type { CSSProperties } from "react";
import { ImageResponse } from "next/og";
import type {
  AnyElement,
  LineElement,
  PageData,
  ShapeElement,
  StickerElement,
  TextElement,
} from "./canvix/types";
import type { TemplateDef } from "./canvix/templates/helpers";

/** Text replacements keyed by element index in `page.elements`. */
export type TextOverrides = Record<number, string>;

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
export async function canvixFonts(page: PageData): Promise<SatoriFont[]> {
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

function TextEl({ el, text }: { el: TextElement; text: string }) {
  return (
    <div
      style={clean({
        position: "absolute",
        left: el.x,
        top: el.y,
        width: el.width,
        display: "flex",
        flexDirection: "column",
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
      {text}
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

function renderElement(el: AnyElement, index: number, overrides: TextOverrides) {
  if (!el.visible) return null;
  switch (el.type) {
    case "text":
      return (
        <TextEl
          key={el.id || index}
          el={el}
          text={overrides[index] ?? el.text}
        />
      );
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
    default:
      // image/table/frame/chart/... — none are used by the vendored templates.
      return null;
  }
}

function pageBackground(page: PageData): string | undefined {
  const bg = page.background;
  if (bg.type === "solid") return bg.color === "transparent" ? undefined : bg.color;
  // Same angle convention as shape gradients (Canvix 0° = →, CSS 90° = →).
  return `linear-gradient(${bg.angle + 90}deg, ${bg.from}, ${bg.to})`;
}

/**
 * Draw one page of a Canvix template as a PNG.
 *
 * `overrides` swaps the text of individual elements (keyed by their index in
 * `page.elements`) — how the studio fills a template with the AI's copy.
 */
export async function canvixImage(
  template: TemplateDef,
  pageIndex = 0,
  overrides: TextOverrides = {},
): Promise<ImageResponse> {
  const page = template.pages[pageIndex] ?? template.pages[0];
  const width = page.width || template.width;
  const height = page.height || template.height;
  const fonts = await canvixFonts(page);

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
        {page.elements.map((el, i) => renderElement(el, i, overrides))}
      </div>
    ),
    { width, height, fonts, emoji: "twemoji" },
  );
}

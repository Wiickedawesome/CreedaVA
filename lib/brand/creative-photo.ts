/**
 * Turns a design's `image` elements into real photographs.
 *
 * The art director writes a short `query`; this module searches Unsplash (the
 * same API the blog covers use — `lib/server/unsplash.ts`), downloads the crop
 * for the element's box and hands the renderer a data URL. The photo URL and
 * credit are written back onto the element so a refinement keeps the same
 * photograph and the studio can show the attribution Unsplash requires.
 *
 * Every failure is local to one element: no key, no result, a bad response —
 * the element is dropped and the rest of the design still draws.
 */

import {
  findPhoto,
  unsplashPhotoId,
  unsplashPhotoUrl,
  type CoverPhoto,
} from "@/lib/server/unsplash";
import type { CreativeDesign, DesignElement, DesignImage } from "./creative-design";
import type { DesignMemory } from "./creative-memory";

const FETCH_TIMEOUT_MS = 8000;
const MIN_BYTES = 1000;
const MAX_BOX = 1600;

export interface PhotoCredit {
  name: string;
  url: string;
}

export interface ResolvedPhotos {
  /** Same design, with each photo's `src` set to the data URL to draw. */
  renderDesign: CreativeDesign;
  credits: PhotoCredit[];
}

/** Photo URLs already used in memory, so a new post does not repeat them. */
export function photosUsedInMemory(memory: DesignMemory): string[] {
  const urls: string[] = [];
  for (const item of [...memory.approved, ...memory.recent]) {
    for (const element of item.design?.elements ?? []) {
      if (element.type === "image" && element.src) urls.push(element.src);
    }
  }
  return urls;
}

function boxSize(el: DesignImage): { width: number; height: number } {
  return {
    width: Math.min(MAX_BOX, Math.max(240, Math.round(el.width * 1.5))),
    height: Math.min(MAX_BOX, Math.max(240, Math.round(el.height * 1.5))),
  };
}

async function fetchDataUrl(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok) {
      console.error("[creative] photo fetch failed:", res.status, res.statusText);
      return null;
    }
    const type = (res.headers.get("content-type") ?? "").split(";")[0].trim();
    if (!type.startsWith("image/")) return null;
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.byteLength < MIN_BYTES) return null;
    return `data:${type};base64,${bytes.toString("base64")}`;
  } catch (err) {
    console.error("[creative] photo fetch threw:", err);
    return null;
  }
}

/** One element's photo — reuse an existing URL, otherwise search by `query`. */
async function resolvePhoto(el: DesignImage, used: string[]): Promise<CoverPhoto | null> {
  if (el.src) {
    const id = unsplashPhotoId(el.src);
    if (id) {
      const size = boxSize(el);
      const credit = el.credit ?? { name: "Unsplash photographer", url: "https://unsplash.com" };
      const url = unsplashPhotoUrl(id, size.width, size.height);
      return { url, photoId: id, credit };
    }
  }
  return findPhoto(el.query, boxSize(el), [...used]);
}

/** Resolve every image element on the design; call once per render. */
export async function resolveDesignPhotos(
  design: CreativeDesign,
  usedUrls: string[] = [],
): Promise<ResolvedPhotos> {
  const used = [...usedUrls];
  const credits: PhotoCredit[] = [];
  const elements: DesignElement[] = [];

  for (const el of design.elements) {
    if (el.type !== "image") {
      elements.push(el);
      continue;
    }

    const photo = await resolvePhoto(el, used);
    const dataUrl = photo ? await fetchDataUrl(photo.url) : null;
    if (!photo || !dataUrl) {
      // The photo is decoration next to a legible design — drop it, keep the page.
      continue;
    }

    // Keep the remote URL + credit on the design (refinement + attribution),
    // and draw from the data URL so the render never waits on Unsplash.
    el.src = photo.url;
    el.credit = photo.credit;
    used.push(photo.url);
    credits.push(photo.credit);
    elements.push({ ...el, src: dataUrl });
  }

  return { renderDesign: { ...design, elements }, credits };
}

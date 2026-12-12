/**
 * Unsplash search for SEO-agent-written blog drafts.
 *
 * Why this exists: the curated pool in `lib/constants/blog-images.ts` holds
 * twelve photos, and the article contract asks for 4–6 images per post. Twelve
 * photos cannot cover more than two posts without repeating, so the agent now
 * searches Unsplash the way the admin blog editor already does.
 *
 * `lib/server/unsplash.ts` is the Next app's copy of this. `functions/` is a
 * separate TypeScript project (`rootDir: "src"`) and cannot import from `lib/`,
 * so the search is duplicated rather than shared. The CDN URL shape and the
 * premium filter MUST match — `functions/__tests__/unsplash.test.ts` reads the
 * app file and fails if they drift.
 *
 * The key is the `UNSPLASH_ACCESS_KEY` Firebase secret, bound to the schedules
 * that can write a draft in `seo-schedules.ts` / `seo-run-requests.ts`. When it
 * is missing every function here returns empty, and the caller falls back to the
 * curated pool instead of failing the run.
 */

const SEARCH_URL = "https://api.unsplash.com/search/photos";
const PHOTO_HOST = "images.unsplash.com";
/** 16:9, matching the card and article cover containers. */
const WIDTH = 1200;
const HEIGHT = 675;
const REQUEST_TIMEOUT_MS = 8000;
/** Unsplash's own maximum; a page larger than this is a 400. */
const MAX_PER_PAGE = 30;
/** Unsplash attribution guidelines: link back with a referral tag. */
const UTM = "utm_source=creedava&utm_medium=referral";

export interface UnsplashCredit {
  name: string;
  url: string;
}

export interface UnsplashPhoto {
  /** 16:9 `images.unsplash.com` CDN URL, safe to embed in a body. */
  url: string;
  photoId: string;
  credit: UnsplashCredit;
  /** Endpoint Unsplash asks us to call when the photo is used. */
  downloadLocation?: string;
}

interface RawPhoto {
  id?: string;
  premium?: boolean;
  urls?: { raw?: string };
  links?: { download_location?: string };
  user?: { name?: string; username?: string; links?: { html?: string } };
}

/**
 * Photo identity from an `images.unsplash.com` URL; null for any other host.
 *
 * This is the whole pathname, not its first segment. Measured 2026-12-12,
 * Unsplash returns CDN paths like `/39/lIZrwvbeRuuzqOoWJUEn_…-5.jpg` and
 * `/flagged/photo-1553267252-…`; taking the first segment produced the keys `39`
 * and `flagged`, which are not image URLs at all. `/39?w=1200` is a 404, and
 * every `flagged` photo collided into one key. The full path is both a working
 * URL and a unique identity.
 *
 * Kept identical to `lib/server/unsplash.ts`; the parity test pins both.
 */
export function unsplashPhotoId(url: string): string | null {
  try {
    const { hostname, pathname } = new URL(url);
    if (hostname !== PHOTO_HOST) return null;
    return pathname.slice(1) || null;
  } catch {
    return null;
  }
}

/** The URL every embedded image uses, so one shape exists across the codebase. */
export function unsplashCdnUrl(photoId: string): string {
  return `https://${PHOTO_HOST}/${photoId}?w=${WIDTH}&h=${HEIGHT}&fit=crop&auto=format&q=80`;
}

function photoIdFromRaw(raw: string | undefined, fallback: string): string {
  if (!raw) return fallback;
  try {
    return new URL(raw).pathname.slice(1) || fallback;
  } catch {
    return fallback;
  }
}

/**
 * The identity a photo is de-duplicated on.
 *
 * Unsplash returns two different ids for one photo: `photo.id` is the API id
 * (`8YG31Xn4dSw`) and the CDN path segment is a separate slug
 * (`photo-1537511446984-935f663eb1f4`). `unsplashPhotoId()` derives the slug
 * from a stored URL, so every comparison must use the slug too.
 *
 * This used to compare `photo.id` against a Set of slugs, which never matched —
 * de-duplication was silently dead and every post took the top search result.
 */
function photoKey(photo: RawPhoto): string {
  return photoIdFromRaw(photo.urls?.raw, photo.id ?? "");
}

function creditOf(photo: RawPhoto): UnsplashCredit {
  const profile =
    photo.user?.links?.html ??
    (photo.user?.username
      ? `https://unsplash.com/@${photo.user.username}`
      : "https://unsplash.com");
  return {
    name: photo.user?.name?.trim() || "Unsplash photographer",
    url: `${profile}?${UTM}`,
  };
}

/**
 * Turn search results into usable photos, skipping anything already in use.
 *
 * Pure, and exported, so the filtering rule is testable without a network call.
 * Results arrive in relevance order, so "first unused" is also "most relevant
 * unused" — which is the whole selection strategy.
 */
export function pickUnusedPhotos(
  results: RawPhoto[],
  usedPhotoIds: Iterable<string>,
  count: number,
): UnsplashPhoto[] {
  const used = new Set(usedPhotoIds);
  const picked: UnsplashPhoto[] = [];

  for (const photo of results) {
    if (picked.length >= count) break;
    if (!photo.id || photo.premium) continue;
    // Unsplash+ results live on plus.unsplash.com and are not part of a free
    // subscription, so they would render as broken images.
    const key = photoKey(photo);
    if (!key || used.has(key)) continue;
    used.add(key);

    picked.push({
      url: unsplashCdnUrl(key),
      photoId: key,
      credit: creditOf(photo),
      downloadLocation: photo.links?.download_location,
    });
  }

  return picked;
}

/**
 * Unsplash search degrades to ZERO results as a query grows.
 *
 * Measured 2026-12-12 against the live API:
 *   "virtual assistant business support"        → 12 free results
 *   "Virtual Assistant AI Assistant Small Bus…" →  0
 *   "CreedaVA: The Right Choice for Your Busi…" →  0
 *
 * A zero-result search is not an error, so it used to fall through to the
 * curated pool and store a cover with `credit: null` — silently violating the
 * attribution requirement. Every post that lacked a credit had been generated
 * from a title-length phrase.
 *
 * Kept identical to `lib/server/unsplash.ts`; the parity test pins both.
 */
const MAX_QUERY_WORDS = 3;

const STOPWORDS = new Set([
  "the", "a", "an", "and", "or", "but", "for", "to", "of", "in", "on", "at",
  "by", "with", "from", "your", "you", "our", "how", "why", "what", "is", "are",
  "it", "that", "this", "be", "best", "top", "vs",
]);

/** The shortest query likely to return results, for a retry after a miss. */
export function simplifyQuery(query: string): string {
  return query
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((word) => word.length > 1 && !STOPWORDS.has(word))
    .slice(0, MAX_QUERY_WORDS)
    .join(" ");
}

/** One search request. Returns [] rather than throwing — a cover is not worth a failure. */
async function searchOnce(searchTerm: string, apiKey: string): Promise<RawPhoto[]> {
  const params = new URLSearchParams({
    query: searchTerm,
    orientation: "landscape",
    per_page: String(MAX_PER_PAGE),
    content_filter: "high",
  });

  try {
    const res = await fetch(`${SEARCH_URL}?${params}`, {
      headers: { Authorization: `Client-ID ${apiKey}`, "Accept-Version": "v1" },
      cache: "no-store",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) {
      console.warn("[seo-agent] unsplash search failed:", res.status, res.statusText);
      return [];
    }

    const data = (await res.json()) as { results?: RawPhoto[] };
    return data.results ?? [];
  } catch (err) {
    console.warn("[seo-agent] unsplash search threw:", err);
    return [];
  }
}

/**
 * Search Unsplash for `count` photos the blog has not used.
 *
 * Returns `[]` — never throws — when the key is absent, the query is empty, or
 * the request fails. A cover is not worth losing a week of drafts over.
 */
export async function searchUnsplashPhotos(
  query: string,
  options: { apiKey: string; usedPhotoIds?: Iterable<string>; count: number },
): Promise<UnsplashPhoto[]> {
  const searchTerm = query.trim().slice(0, 200);
  if (!options.apiKey || !searchTerm || options.count < 1) return [];

  const usedPhotoIds = [...options.usedPhotoIds ?? []];

  const picked = pickUnusedPhotos(
    await searchOnce(searchTerm, options.apiKey),
    usedPhotoIds,
    options.count,
  );
  if (picked.length > 0) return picked;

  // A long query returns nothing at all; retry once with a short one.
  const short = simplifyQuery(searchTerm);
  if (!short || short === searchTerm) return [];

  return pickUnusedPhotos(await searchOnce(short, options.apiKey), usedPhotoIds, options.count);
}

/**
 * Tell Unsplash the photos were used.
 *
 * Required by their API guidelines for every photo an app displays. Tracking
 * calls run in parallel with a short timeout and every failure is swallowed:
 * analytics must never cost an author their cover.
 */
export async function trackUnsplashDownloads(
  photos: UnsplashPhoto[],
  apiKey: string,
): Promise<void> {
  const calls = photos
    .map((photo) => photo.downloadLocation)
    .filter((location): location is string => Boolean(location));

  await Promise.all(
    calls.map((location) =>
      fetch(location, {
        headers: { Authorization: `Client-ID ${apiKey}` },
        cache: "no-store",
        signal: AbortSignal.timeout(3000),
      }).catch(() => undefined),
    ),
  );
}

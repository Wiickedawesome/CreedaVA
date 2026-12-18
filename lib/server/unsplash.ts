/**
 * Unsplash cover search for blog posts.
 *
 * The official API is what makes each post's cover different: the curated CDN
 * list in `lib/constants/blog-images.ts` only has twelve photos, so two posts
 * on the same topic always landed on the same one. The key is read here and
 * never leaves the server.
 *
 * The curated list stays as the offline fallback — if the key is missing or
 * Unsplash is down, `findCoverPhoto` returns null and the caller keeps the
 * deterministic thumbnail it would have used before.
 */

const SEARCH_URL = "https://api.unsplash.com/search/photos";
const PHOTO_HOST = "images.unsplash.com";
const THUMBNAIL_WIDTH = 1200;
const THUMBNAIL_HEIGHT = 675;
const RESULTS_PER_PAGE = 30;
const REQUEST_TIMEOUT_MS = 8000;
/** Unsplash attribution guidelines: link back with a referral tag. */
const UTM = "utm_source=creedava&utm_medium=referral";

interface UnsplashPhotoResult {
  id: string;
  premium?: boolean;
  urls?: { raw?: string };
  links?: { download_location?: string };
  user?: { name?: string; username?: string; links?: { html?: string } };
}

export interface CoverPhoto {
  url: string;
  photoId: string;
  credit: { name: string; url: string };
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

/** 16:9 CDN URL, matching the card and article cover containers. */
function coverUrl(photoId: string): string {
  return `https://${PHOTO_HOST}/${photoId}?w=${THUMBNAIL_WIDTH}&h=${THUMBNAIL_HEIGHT}&fit=crop&auto=format&q=80`;
}

/** The same CDN crop at an arbitrary box size, always JPEG for the Satori renderer. */
export function unsplashPhotoUrl(photoId: string, width: number, height: number): string {
  return `https://${PHOTO_HOST}/${photoId}?w=${width}&h=${height}&fit=crop&auto=format&q=80&fm=jpg`;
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
 * Unsplash returns two different ids for one photo: `id` is the API id
 * (`8YG31Xn4dSw`) and the CDN path segment is a separate slug
 * (`photo-1537511446984-935f663eb1f4`). `unsplashPhotoId()` derives the slug
 * from a stored URL, so every comparison must use the slug too.
 *
 * This used to compare `photo.id` against a Set of slugs, which never matched —
 * de-duplication was silently dead and every post took the top search result.
 * `functions/src/seo/unsplash.ts` has the same rule and a parity test.
 */
function photoKey(photo: UnsplashPhotoResult): string {
  return photoIdFromRaw(photo.urls?.raw, photo.id);
}

/**
 * Best result the blog has not used yet.
 *
 * Results arrive in relevance order, so the first unused photo wins. When
 * every result is already in use, the least-used one is chosen instead — the
 * alternative is exactly the repeated cover this exists to prevent.
 */
export function chooseUnusedPhoto(
  results: UnsplashPhotoResult[],
  usedPhotoIds: Iterable<string>,
): UnsplashPhotoResult | null {
  const useCounts = new Map<string, number>();
  for (const id of usedPhotoIds) {
    useCounts.set(id, (useCounts.get(id) ?? 0) + 1);
  }

  let leastUsed: UnsplashPhotoResult | undefined;
  let fewest = Number.POSITIVE_INFINITY;

  for (const photo of results) {
    const used = useCounts.get(photoKey(photo)) ?? 0;
    if (used === 0) return photo;
    if (used < fewest) {
      fewest = used;
      leastUsed = photo;
    }
  }

  return leastUsed ?? null;
}

/** Credit link to the photographer's profile, with Unsplash's referral tag. */
function photographerCredit(photo: UnsplashPhotoResult): CoverPhoto["credit"] {
  const profile =
    photo.user?.links?.html ??
    (photo.user?.username ? `https://unsplash.com/@${photo.user.username}` : "https://unsplash.com");
  return {
    name: photo.user?.name?.trim() || "Unsplash photographer",
    url: `${profile}?${UTM}`,
  };
}

/**
 * Tell Unsplash the photo was used.
 *
 * Required by their API guidelines for every photo an app displays. A failed
 * tracking call must not cost the author a cover, so errors are swallowed.
 */
async function trackDownload(downloadLocation: string | undefined, apiKey: string): Promise<void> {
  if (!downloadLocation) return;
  try {
    await fetch(downloadLocation, {
      headers: { Authorization: `Client-ID ${apiKey}` },
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });
  } catch {
    // Analytics only; the cover is still valid.
  }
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
 * attribution requirement. Every post that lacked a credit had been searched
 * with a title-length phrase.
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

type Orientation = "landscape" | "portrait" | "squarish";

/** One search request. Returns [] rather than throwing — a cover is not worth a failure. */
async function searchOnce(
  searchTerm: string,
  apiKey: string,
  orientation: Orientation = "landscape",
): Promise<UnsplashPhotoResult[]> {
  const params = new URLSearchParams({
    query: searchTerm,
    orientation,
    per_page: String(RESULTS_PER_PAGE),
    content_filter: "high",
  });

  try {
    const res = await fetch(`${SEARCH_URL}?${params}`, {
      headers: { Authorization: `Client-ID ${apiKey}`, "Accept-Version": "v1" },
      cache: "no-store",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) {
      console.error("[unsplash] search failed:", res.status, res.statusText);
      return [];
    }

    const data = (await res.json()) as { results?: UnsplashPhotoResult[] };
    // Unsplash+ results are hosted on plus.unsplash.com and are not part of a
    // free API subscription, so they would render as broken covers.
    return (data.results ?? []).filter((photo) => !photo.premium);
  } catch (err) {
    console.error("[unsplash] search threw:", err);
    return [];
  }
}

export interface PhotoSize {
  width: number;
  height: number;
  /** Unsplash orientation filter; defaults to the box's shape. */
  orientation?: Orientation;
}

function orientationFor(width: number, height: number): Orientation {
  const ratio = width / height;
  if (ratio > 1.15) return "landscape";
  if (ratio < 0.87) return "portrait";
  return "squarish";
}

/**
 * Search Unsplash for one unused photo at an arbitrary box size.
 *
 * The blog cover is the 16:9 case of this (`findCoverPhoto`); the image
 * studio asks for the exact crop box of the design element instead. Returns
 * null when the key is missing, the query is empty, or the request fails —
 * callers drop the photo rather than failing the render.
 */
export async function findPhoto(
  query: string,
  size: PhotoSize,
  usedUrls: string[] = [],
): Promise<CoverPhoto | null> {
  const apiKey = process.env.UNSPLASH_ACCESS_KEY;
  if (!apiKey) {
    console.error("[unsplash] UNSPLASH_ACCESS_KEY is not set");
    return null;
  }

  const searchTerm = query.trim().slice(0, 200);
  if (!searchTerm) return null;

  const orientation = size.orientation ?? orientationFor(size.width, size.height);
  const usedPhotoIds = usedUrls
    .map(unsplashPhotoId)
    .filter((id): id is string => Boolean(id));

  let photo = chooseUnusedPhoto(
    await searchOnce(searchTerm, apiKey, orientation),
    usedPhotoIds,
  );

  // A long query returns nothing at all; retry once with a short one.
  if (!photo) {
    const short = simplifyQuery(searchTerm);
    if (short && short !== searchTerm) {
      photo = chooseUnusedPhoto(
        await searchOnce(short, apiKey, orientation),
        usedPhotoIds,
      );
    }
  }

  if (!photo) return null;

  await trackDownload(photo.links?.download_location, apiKey);

  // The slug, not `photo.id`: `photoId` must be the same identity
  // `unsplashPhotoId()` returns from a URL, or the next call cannot skip it.
  const key = photoKey(photo);

  return {
    url: unsplashPhotoUrl(key, size.width, size.height),
    photoId: key,
    credit: photographerCredit(photo),
  };
}

/**
 * Search Unsplash for a cover the blog has not used yet.
 *
 * Returns null when the key is missing, the query is empty, or the request
 * fails — callers fall back to the curated list.
 */
export async function findCoverPhoto(
  query: string,
  usedUrls: string[] = [],
): Promise<CoverPhoto | null> {
  const apiKey = process.env.UNSPLASH_ACCESS_KEY;
  if (!apiKey) {
    console.error("[unsplash] UNSPLASH_ACCESS_KEY is not set");
    return null;
  }

  const searchTerm = query.trim().slice(0, 200);
  if (!searchTerm) return null;

  const usedPhotoIds = usedUrls
    .map(unsplashPhotoId)
    .filter((id): id is string => Boolean(id));

  let photo = chooseUnusedPhoto(await searchOnce(searchTerm, apiKey), usedPhotoIds);

  // A long query returns nothing at all; retry once with a short one.
  if (!photo) {
    const short = simplifyQuery(searchTerm);
    if (short && short !== searchTerm) {
      photo = chooseUnusedPhoto(await searchOnce(short, apiKey), usedPhotoIds);
    }
  }

  if (!photo) return null;

  await trackDownload(photo.links?.download_location, apiKey);

  // The slug, not `photo.id`: `photoId` must be the same identity
  // `unsplashPhotoId()` returns from a URL, or the next call cannot skip it.
  const key = photoKey(photo);

  return {
    url: coverUrl(key),
    photoId: key,
    credit: photographerCredit(photo),
  };
}

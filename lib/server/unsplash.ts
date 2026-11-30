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

/** Photo id from an `images.unsplash.com` URL; null for any other host. */
export function unsplashPhotoId(url: string): string | null {
  try {
    const { hostname, pathname } = new URL(url);
    if (hostname !== PHOTO_HOST) return null;
    return pathname.slice(1).split("/")[0] || null;
  } catch {
    return null;
  }
}

/** 16:9 CDN URL, matching the card and article cover containers. */
function coverUrl(photoId: string): string {
  return `https://${PHOTO_HOST}/${photoId}?w=${THUMBNAIL_WIDTH}&h=${THUMBNAIL_HEIGHT}&fit=crop&auto=format&q=80`;
}

function photoIdFromRaw(raw: string | undefined, fallback: string): string {
  if (!raw) return fallback;
  try {
    return new URL(raw).pathname.slice(1).split("/")[0] || fallback;
  } catch {
    return fallback;
  }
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
    const used = useCounts.get(photo.id) ?? 0;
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

  const params = new URLSearchParams({
    query: searchTerm,
    orientation: "landscape",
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
      return null;
    }

    const data = (await res.json()) as { results?: UnsplashPhotoResult[] };
    const usedPhotoIds = usedUrls
      .map(unsplashPhotoId)
      .filter((id): id is string => Boolean(id));
    // Unsplash+ results are hosted on plus.unsplash.com and are not part of a
    // free API subscription, so they would render as broken covers.
    const freeResults = (data.results ?? []).filter((photo) => !photo.premium);
    const photo = chooseUnusedPhoto(freeResults, usedPhotoIds);
    if (!photo) return null;

    await trackDownload(photo.links?.download_location, apiKey);

    return {
      url: coverUrl(photoIdFromRaw(photo.urls?.raw, photo.id)),
      photoId: photo.id,
      credit: photographerCredit(photo),
    };
  } catch (err) {
    console.error("[unsplash] search threw:", err);
    return null;
  }
}

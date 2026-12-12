/**
 * Curated Unsplash photos used as the blog-thumbnail fallback.
 *
 * The admin editor asks the Unsplash API for a unique cover first (see
 * `lib/server/unsplash.ts`); this list is what `pickFeaturedImage()` scores
 * against when the key is missing or the API is unreachable. Because the list
 * is small, two posts on the same topic can land on the same photo — which is
 * why it is a fallback rather than the primary source.
 *
 * All URLs must point at `images.unsplash.com`, which is allow-listed in
 * `next.config.mjs` under `images.remotePatterns`.
 */

export interface ThumbnailPhoto {
  /** Unsplash photo id, e.g. "photo-1521737711867-e3b97375f902" */
  id: string;
  /** Short human description used in AI prompt instructions */
  label: string;
  /** Lowercase tokens used for keyword scoring */
  keywords: string[];
}

export const THUMBNAIL_PHOTOS: ThumbnailPhoto[] = [
  {
    id: "photo-1521737711867-e3b97375f902",
    label: "team meeting around a table",
    keywords: ["team", "collaboration", "meeting", "office", "company", "business", "growth"],
  },
  {
    id: "photo-1498050108023-c5249f4df085",
    label: "person working at a laptop",
    keywords: ["laptop", "remote", "work", "productivity", "delegation", "freelance", "tips"],
  },
  {
    id: "photo-1560472354-b33ff0c44a43",
    label: "business handshake",
    keywords: ["hire", "hiring", "partner", "client", "deal", "onboarding", "contract"],
  },
  {
    id: "photo-1593642632559-0c6d3fc62b89",
    label: "home office desk",
    keywords: ["home", "office", "workspace", "setup", "remote", "work-life"],
  },
  {
    id: "photo-1552664730-d307ca884978",
    label: "team planning at a whiteboard",
    keywords: ["process", "workflow", "planning", "strategy", "optimization", "sop", "operations"],
  },
  {
    id: "photo-1556745753-b2904692b3cd",
    label: "customer support agent with headset",
    keywords: ["customer", "support", "service", "chat", "call", "satisfaction", "inbox"],
  },
  {
    id: "photo-1551288049-bebda4e38f71",
    label: "analytics dashboard on a screen",
    keywords: ["analytics", "data", "dashboard", "report", "metrics", "bi", "kpi", "growth", "roi"],
  },
  {
    id: "photo-1522071820081-009f0129c71c",
    label: "diverse team collaborating",
    keywords: ["bilingual", "multilingual", "diverse", "culture", "spanish", "global"],
  },
  {
    id: "photo-1507003211169-0a1dd7228f2d",
    label: "small business owner portrait",
    keywords: ["owner", "entrepreneur", "founder", "startup", "small-business", "solo"],
  },
  {
    id: "photo-1515378960530-7c0da6231fb1",
    label: "casual coffee meeting",
    keywords: ["coffee", "conversation", "consultation", "discovery", "call", "meeting"],
  },
  {
    id: "photo-1454165804606-c3d57bc86b40",
    label: "planning notes with charts",
    keywords: ["planning", "notes", "audit", "checklist", "review", "mistakes"],
  },
  {
    id: "photo-1553877522-43269d4ea984",
    label: "person working on a laptop in an office",
    keywords: ["admin", "assistant", "virtual", "task", "time", "saving"],
  },
];

/** Fallback used when nothing scores — a neutral business/office image. */
const DEFAULT_PHOTO = THUMBNAIL_PHOTOS[0]!;

const UNSPLASH_BASE = "https://images.unsplash.com";
/** 16:9 to match the `aspect-video` / `h-48` thumbnail containers. */
const THUMBNAIL_WIDTH = 1200;
const THUMBNAIL_HEIGHT = 675;

/** Build the CDN URL for a thumbnail photo id. */
export function thumbnailUrl(photoId: string): string {
  return `${UNSPLASH_BASE}/${photoId}?w=${THUMBNAIL_WIDTH}&h=${THUMBNAIL_HEIGHT}&fit=crop&auto=format&q=80`;
}

/**
 * The photo ids already used by `urls`.
 *
 * Matching on the id rather than the full URL means a 1200×675 cover and an
 * 800×450 body image of the same photo are recognised as the same photo —
 * otherwise the exclusion silently misses every resized variant.
 */
function usedPhotoIds(urls: Iterable<string>): Set<string> {
  const ids = new Set<string>();
  for (const url of urls) {
    const photo = THUMBNAIL_PHOTOS.find((candidate) => url.includes(candidate.id));
    if (photo) ids.add(photo.id);
  }
  return ids;
}

/**
 * Deterministically choose the best-matching unused thumbnail for a post.
 *
 * Scores each photo by how many of its keywords appear in the given text, then
 * prefers one that no other post has used. Ties resolve to the earlier photo,
 * so repeated calls are stable.
 *
 * When every photo has been used the score wins again — repeating a picture is
 * bad, but having no cover is worse. That is the signal that the pool needs
 * more photos, not that this function is wrong.
 */
export function pickFeaturedImage(text: string, exclude: Iterable<string> = []): string {
  const haystack = text.toLowerCase();
  const used = usedPhotoIds(exclude);

  const scoreOf = (photo: ThumbnailPhoto): number =>
    photo.keywords.reduce(
      (total, keyword) => (haystack.includes(keyword) ? total + 1 : total),
      0,
    );

  const unused = THUMBNAIL_PHOTOS.filter((photo) => !used.has(photo.id));
  const candidates = unused.length > 0 ? unused : THUMBNAIL_PHOTOS;

  let best = candidates[0] ?? DEFAULT_PHOTO;
  let bestScore = -1;

  for (const photo of candidates) {
    const score = scoreOf(photo);
    if (score > bestScore) {
      best = photo;
      bestScore = score;
    }
  }

  return thumbnailUrl(best.id);
}

/**
 * Distinct body images for one article.
 *
 * A post asks for four to six pictures, so the prompt is handed exactly that
 * many unused URLs and told to use each at most once. Left to choose freely
 * from the whole list, a model reuses the one or two that match the topic best
 * and the same photo appears twice in a single article.
 *
 * Returns fewer than `count` when the pool runs out — the caller should pass
 * the real length through rather than promising images that do not exist.
 */
export function pickBodyImages(
  count: number,
  exclude: Iterable<string> = [],
): { url: string; label: string }[] {
  const used = usedPhotoIds(exclude);

  return THUMBNAIL_PHOTOS.filter((photo) => !used.has(photo.id))
    .slice(0, Math.max(0, count))
    .map((photo) => ({ url: thumbnailUrl(photo.id), label: photo.label }));
}

/**
 * True when `url` is one of these curated thumbnails.
 *
 * Used to tell an author-chosen cover apart from a generated fallback: the
 * editor replaces curated covers with a unique Unsplash photo on save.
 */
export function isCuratedThumbnail(url: string): boolean {
  return THUMBNAIL_PHOTOS.some((photo) => url.includes(photo.id));
}

/** Human-readable list injected into AI prompts so the model picks a valid id. */
export function thumbnailPromptList(): string {
  return THUMBNAIL_PHOTOS.map(
    (photo) => `- ${thumbnailUrl(photo.id)}  (${photo.label})`,
  ).join("\n");
}

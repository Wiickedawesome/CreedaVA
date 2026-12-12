/**
 * Curated Unsplash thumbnails for SEO-agent-written blog drafts.
 *
 * ⚠️ GENERATED FILE — do not edit by hand.
 * Source of truth: `lib/constants/blog-images.ts`
 * Regenerate with `npm run sync:thumbnails`; verify with
 * `npm run sync:thumbnails:check` (wired into `check:preflight`).
 *
 * This exists because `functions/` is a separate TypeScript project
 * (`rootDir: "src"`) and cannot import from the Next app's `lib/`.
 */

export interface ThumbnailPhoto {
  id: string;
  label: string;
  keywords: string[];
}

const THUMBNAIL_PHOTOS: ThumbnailPhoto[] = [
  { id: "photo-1521737711867-e3b97375f902", label: "team meeting around a table", keywords: ["team", "collaboration", "meeting", "office", "company", "business", "growth"] },
  { id: "photo-1498050108023-c5249f4df085", label: "person working at a laptop", keywords: ["laptop", "remote", "work", "productivity", "delegation", "freelance", "tips"] },
  { id: "photo-1560472354-b33ff0c44a43", label: "business handshake", keywords: ["hire", "hiring", "partner", "client", "deal", "onboarding", "contract"] },
  { id: "photo-1593642632559-0c6d3fc62b89", label: "home office desk", keywords: ["home", "office", "workspace", "setup", "remote", "work-life"] },
  { id: "photo-1552664730-d307ca884978", label: "team planning at a whiteboard", keywords: ["process", "workflow", "planning", "strategy", "optimization", "sop", "operations"] },
  { id: "photo-1556745753-b2904692b3cd", label: "customer support agent with headset", keywords: ["customer", "support", "service", "chat", "call", "satisfaction", "inbox"] },
  { id: "photo-1551288049-bebda4e38f71", label: "analytics dashboard on a screen", keywords: ["analytics", "data", "dashboard", "report", "metrics", "bi", "kpi", "growth", "roi"] },
  { id: "photo-1522071820081-009f0129c71c", label: "diverse team collaborating", keywords: ["bilingual", "multilingual", "diverse", "culture", "spanish", "global"] },
  { id: "photo-1507003211169-0a1dd7228f2d", label: "small business owner portrait", keywords: ["owner", "entrepreneur", "founder", "startup", "small-business", "solo"] },
  { id: "photo-1515378960530-7c0da6231fb1", label: "casual coffee meeting", keywords: ["coffee", "conversation", "consultation", "discovery", "call", "meeting"] },
  { id: "photo-1454165804606-c3d57bc86b40", label: "planning notes with charts", keywords: ["planning", "notes", "audit", "checklist", "review", "mistakes"] },
  { id: "photo-1553877522-43269d4ea984", label: "person working on a laptop in an office", keywords: ["admin", "assistant", "virtual", "task", "time", "saving"] },
];

const DEFAULT_PHOTO = THUMBNAIL_PHOTOS[0]!;
const UNSPLASH_BASE = "https://images.unsplash.com";

/** 16:9 to match the thumbnail containers on /news and /news/[slug]. */
export function thumbnailUrl(photoId: string): string {
  return `${UNSPLASH_BASE}/${photoId}?w=1200&h=675&fit=crop&auto=format&q=80`;
}

const APPROVED_URLS = new Set(THUMBNAIL_PHOTOS.map((p) => thumbnailUrl(p.id)));

/** Guard against the model inventing an arbitrary image URL. */
export function isApprovedThumbnail(url: unknown): boolean {
  return typeof url === "string" && APPROVED_URLS.has(url);
}

/**
 * The photo ids already used by \`urls\`.
 *
 * Matching on the id rather than the full URL means a 1200×675 cover and an
 * 800×450 body image of the same photo count as the same photo.
 */
function usedPhotoIds(urls: Iterable<string>): Set<string> {
  const ids = new Set<string>();
  for (const url of urls) {
    const photo = THUMBNAIL_PHOTOS.find((candidate) => url.includes(candidate.id));
    if (photo) ids.add(photo.id);
  }
  return ids;
}

/** Deterministically pick the best-matching unused thumbnail for the given text. */
export function pickFeaturedImage(text: string, exclude: Iterable<string> = []): string {
  const haystack = text.toLowerCase();
  const used = usedPhotoIds(exclude);

  const scoreOf = (photo: ThumbnailPhoto): number =>
    photo.keywords.reduce(
      (total, keyword) => (haystack.includes(keyword) ? total + 1 : total),
      0,
    );

  // Prefer a photo no other post has used; when the pool is exhausted the
  // score wins again, because no cover is worse than a repeated one.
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
 * Distinct body images for one article, excluding anything already used.
 *
 * Returns fewer than \`count\` when the pool runs out, so the caller can pass
 * the real length to the prompt instead of promising images that do not exist.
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

/** Human-readable allow-list injected into the writer prompt. */
export function thumbnailPromptList(): string {
  return THUMBNAIL_PHOTOS.map((p) => `- ${thumbnailUrl(p.id)}  (${p.label})`).join("\n");
}

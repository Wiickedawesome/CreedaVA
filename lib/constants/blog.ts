/**
 * Byline shown on every article.
 *
 * Posts are written by the SEO agent, but publicly they are the team's: the
 * stored `author` field is an implementation detail, and a jargon label like
 * "SEO Agent" reads to a visitor as an automated feed rather than an editorial
 * voice.
 *
 * The Cloud Functions package keeps its own copy of the literal in
 * `functions/src/seo/content-writer.ts`; it compiles against a separate
 * `tsconfig` and cannot import from `lib/`.
 */
export const BLOG_AUTHOR = "CreedaVA Team";

/**
 * Cache tag for every blog listing read.
 *
 * `/news` wraps its Firestore query in `unstable_cache` (300 s) so the page is
 * not re-queried on every request. Tagging it lets the admin publish flow
 * expire that entry on demand instead of waiting out the timer.
 */
export const BLOG_POSTS_CACHE_TAG = "blog-posts";

/**
 * Labels older drafts carried, from before the byline was the team's.
 *
 * `"SEO Agent"` is what `content-writer` used to store in `author`.
 * `"seo-agent"` is that writer's `source` value, mapped here too so a document
 * that was seeded with the two fields crossed over cannot leak the label.
 */
const LEGACY_BLOG_AUTHORS = new Set(["SEO Agent", "seo-agent"]);

/**
 * Resolve the byline for a post.
 *
 * Resolving at render time rather than only migrating the data means a post
 * shows the right byline even if its document was never migrated, and a missing
 * `author` still attributes the piece instead of dropping the byline entirely.
 */
export function blogAuthorName(author?: string): string {
  const trimmed = author?.trim();
  if (!trimmed || LEGACY_BLOG_AUTHORS.has(trimmed)) return BLOG_AUTHOR;
  return trimmed;
}

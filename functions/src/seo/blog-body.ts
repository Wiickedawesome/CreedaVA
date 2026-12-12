/**
 * Post-processing for a generated article body.
 *
 * `lib/utils/blog-citations.ts` is the app's copy of `linkCitations` and
 * `unsourcedFigures`. `functions/` is a separate TypeScript project
 * (`rootDir: "src"`) and cannot import from `lib/`, so the logic is duplicated
 * rather than shared — the same arrangement as `thumbnails.ts` and
 * `content-rules.ts`. `functions/__tests__/blog-body.test.ts` reads the app file
 * and fails if the two drift.
 *
 * Why this exists at all: measured 2026-12-12, all 8 stored posts contained zero
 * `#source-` anchors, and the live `ready-to-grow-contact-…` post shipped
 * "40% Cost Savings", "90% Client Satisfaction" and "20+ Hours Reclaimed Weekly"
 * with no source. Both are output faults a prompt cannot be trusted to prevent,
 * so they are corrected mechanically before a draft is saved.
 */

/** A reference the model returned, reduced to the shape the app stores. */
export interface DraftReference {
  label: string;
  url?: string;
  source?: string;
  year?: string;
}

/** Cap: a post with more than this many sources is citing instead of arguing. */
const MAX_REFERENCES = 12;

/**
 * Keep only references a reader could actually follow.
 *
 * An entry with no label is unusable, and an entry with no url is a name a
 * reader cannot check — but a publisher-only citation is still honest, so a
 * missing url is kept rather than discarded.
 */
export function normalizeReferences(input: unknown): DraftReference[] {
  if (!Array.isArray(input)) return [];

  const references: DraftReference[] = [];
  for (const entry of input.slice(0, MAX_REFERENCES)) {
    if (!entry || typeof entry !== "object") continue;
    const raw = entry as Record<string, unknown>;
    const label = typeof raw.label === "string" ? raw.label.trim() : "";
    if (!label) continue;
    const url = typeof raw.url === "string" ? raw.url.trim() : "";
    references.push({
      label,
      ...(url.startsWith("http") ? { url } : {}),
      ...(typeof raw.source === "string" && raw.source.trim()
        ? { source: raw.source.trim() }
        : {}),
      ...(typeof raw.year === "string" && raw.year.trim() ? { year: raw.year.trim() } : {}),
    });
  }
  return references;
}

/** A citation marker the body can link: `[1]`, or an anchor to `#source-1`. */
function hasCitation(html: string): boolean {
  return /\[\d{1,2}\]/.test(html) || /<a[^>]+href="#source-\d+"/i.test(html);
}

/**
 * Turn bare `[n]` markers into links to the numbered Sources list.
 *
 * The rules ask for `<a href="#source-1">[1]</a>`; the model writes `[1]`.
 * A marker pointing past the last stored reference is left as literal text,
 * because a link to a source that does not exist looks verified and is not.
 */
export function linkCitations(html: string, referenceCount: number): string {
  if (!html || referenceCount < 1) return html;

  return html.replace(/\[(\d{1,2})\](?!\s*<\/a>)/g, (match, digits: string) => {
    const index = Number(digits);
    if (!Number.isInteger(index) || index < 1 || index > referenceCount) return match;
    return `<a href="#source-${index}">[${index}]</a>`;
  });
}

/**
 * Remove every metric strip and bar chart whose figures carry no citation.
 *
 * The alternative — keeping the block and hoping nobody checks — is what put
 * "90% Client Satisfaction" on a live page. A chart of invented numbers is worse
 * than no chart, so the block goes and the surrounding prose has to carry the
 * section. Returns the body and how many blocks were dropped so the caller can
 * log it rather than silently shrinking the article.
 */
export function stripUnsourcedFigures(html: string): string {
  if (!html) return "";

  // Only the two wrapper classes are targets. A mockup wraps dark `mk-stat`
  // items in `mk-mockup`, never in `mk-stats`, so it is never reached here —
  // which is correct: a mockup is a frame for the reader's own numbers, not a
  // measured claim of ours.
  let stripped = html;

  // mk-stat lives inside a strip or a mockup, so only the wrapper is removed;
  // a `<div class="mk-stat">` that is not cited is what makes the strip a claim.
  stripped = stripped.replace(
    /<div class="mk-stats">([\s\S]*?)<\/div>\s*<\/div>(?=\s*(?:<div|<\/(?:section|article)>|<h[1-6]|<p|$))/g,
    (block: string, inner: string) => (isStripCited(inner) ? block : ""),
  );

  stripped = stripped.replace(
    /<div class="mk-bars">([\s\S]*?)<\/div>\s*<\/div>(?=\s*(?:<div|<\/(?:section|article)>|<h[1-6]|<p|$))/g,
    (block: string, inner: string) => (isStripCited(inner) ? block : ""),
  );

  return stripped;
}

/** Every figure in the block carries a marker, or the block is a claim. */
function isStripCited(inner: string): boolean {
  const items = inner.match(/<div class="mk-(?:stat|bar)">[\s\S]*?<\/div>/g) ?? [];
  if (items.length === 0) return false;
  return items.every((item) => hasCitation(item));
}

/** How many metric blocks a body would lose, for logging without mutating. */
export function countUnsourcedBlocks(html: string): number {
  const before = (html.match(/<div class="mk-(?:stats|bars)">/g) ?? []).length;
  const after = (stripUnsourcedFigures(html).match(/<div class="mk-(?:stats|bars)">/g) ?? [])
    .length;
  return before - after;
}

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

  // All three figure wrappers are gated.
  //
  // `mk-mockup` used to be exempt: it was described as "a frame for the reader's
  // own numbers", so it was never treated as a claim. Measured 2026-12-12, that
  // exemption is exactly what let eight posts ship invented dashboards —
  // "$4,250 pipeline velocity", "98.4% SLA compliance" — straight through the
  // gate. A mockup holds figures like any other block, so it is checked like
  // one: cited, or labelled illustrative, or removed.
  let body = removeUncitedBlocks(html, "mk-stats");
  body = removeUncitedBlocks(body, "mk-bars");
  body = removeUncitedBlocks(body, "mk-mockup");
  return body;
}

/** Remove every `<div class="…">` wrapper of `className` whose items are uncited. */
function removeUncitedBlocks(html: string, className: string): string {
  const open = `<div class="${className}">`;
  let out = "";
  let cursor = 0;

  while (cursor < html.length) {
    const start = html.indexOf(open, cursor);
    if (start === -1) break;

    const end = endOfDivBlock(html, start);
    if (end === -1) break;

    out += html.slice(cursor, start);
    const inner = html.slice(start + open.length, end);
    // Cited figures are measured data. A figure labelled as an example is a
    // demonstration, which the rules allow. Everything else is a claim we cannot
    // support and is removed.
    if (isStripCited(inner) || isIllustrative(inner)) out += html.slice(start, end);
    cursor = end;
  }

  return out + html.slice(cursor);
}

/**
 * Index just past the `</div>` that closes the `<div>` at `openIndex`.
 *
 * Counts nested `<div>` tags rather than assuming a shape, because the metric
 * markup nests one level deeper than the wrapper and the surrounding body may
 * nest further.
 */
function endOfDivBlock(html: string, openIndex: number): number {
  const tag = /<(\/?)div\b/gi;
  tag.lastIndex = openIndex;
  let depth = 0;

  for (let match = tag.exec(html); match; match = tag.exec(html)) {
    depth += match[1] === "/" ? -1 : 1;
    if (depth === 0) {
      const close = html.indexOf(">", match.index);
      return close === -1 ? -1 : close + 1;
    }
  }

  return -1;
}

/** Every figure in the block carries a marker, or the block is a claim. */
function isStripCited(inner: string): boolean {
  const items = inner.match(/<div class="mk-(?:stat|bar)">[\s\S]*?<\/div>/g) ?? [];
  if (items.length === 0) return false;
  return items.every((item) => hasCitation(item));
}

/**
 * Words that mark a figure as an example rather than a measurement.
 *
 * A figure that says "illustrative example" is honest: the reader knows the
 * number is a demonstration. A figure with no label and no source is a claim,
 * and a claim we cannot support. This is the entire difference, so it is matched
 * explicitly rather than inferred from context.
 */
const ILLUSTRATIVE_LABEL = /\b(illustrative|example|sample|for illustration)\b/i;

/** True when the figure's label line marks its numbers as illustrative. */
function isIllustrative(inner: string): boolean {
  const label = inner.match(/<div class="mk-mockup-title">([\s\S]*?)<\/div>/);
  return label ? ILLUSTRATIVE_LABEL.test(label[1] ?? "") : false;
}

/**
 * The article contract, as numbers.
 *
 * Mirrors `lib/utils/article-visuals.ts`; `functions/` cannot import from `lib/`
 * (separate TS project), so the floors are restated here and a test pins them.
 * A prompt is a request — measured 2026-12-12, a rewrite returned 1,148 words
 * and 2 images while the rules asked for 1,500–3,000 and 4–6, so the output has
 * to be measured rather than trusted.
 */
export const ARTICLE_FLOOR = {
  words: 1500,
  maxWords: 3000,
  sections: 8,
  /** Matches `MIN_FIGURES` in lib/utils/article-visuals.ts — the app's own gate. */
  figures: 3,
  kinds: 4,
} as const;

/** Visual kinds present, so a body of five metric strips still fails. */
function visualKinds(html: string): number {
  return [
    /<img[\s>]/i,
    /<table[\s>]/i,
    /class="mk-stats"/,
    /class="mk-bars"/,
    /class="mk-flow"/,
    /class="mk-mockup"/,
  ].filter((pattern) => pattern.test(html)).length;
}

/**
 * What a body still lacks, in the words needed to ask for it again.
 *
 * Empty means the body clears the contract. Ordered so a truncated retry
 * instruction keeps the most important demand.
 */
export function articleGaps(html: string, referenceCount: number): string[] {
  const text = html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]*>/g, " ");
  const words = text.split(/\s+/).filter(Boolean).length;
  const sections = (html.match(/<h2[\s>]/gi) ?? []).length;
  const figures = (html.match(/<img[\s>]/gi) ?? []).length;
  const gaps: string[] = [];

  if (words < ARTICLE_FLOOR.words) {
    // Give the arithmetic, not the target. "Need 1,500–3,000" produced bodies
    // of 1,129–1,154 words across four attempts; naming the shortfall and how
    // much of it each section owes is an instruction a model can follow.
    const short = ARTICLE_FLOOR.words - words;
    const perSection = sections > 0 ? Math.ceil(short / sections) : short;
    gaps.push(
      `only ${words} words — add at least ${short} more, about ${perSection} per section`,
    );
  }
  if (words > ARTICLE_FLOOR.maxWords) gaps.push(`${words} words, over the ${ARTICLE_FLOOR.maxWords} ceiling`);
  if (sections < ARTICLE_FLOOR.sections) gaps.push(`only ${sections} <h2> sections, need 8–14`);
  if (figures < ARTICLE_FLOOR.figures) gaps.push(`only ${figures} images, need 4–6`);
  if (referenceCount === 0) gaps.push("no references at all — every figure and claim needs a source");
  if (visualKinds(html) < ARTICLE_FLOOR.kinds) gaps.push("fewer than four kinds of visual");

  return gaps;
}

/**
 * Does the body reference this image URL?
 *
 * Measured 2026-12-12: the writer emits `&amp;` inside `src` attributes, because
 * the body is HTML. A resolved URL holds a bare `&`, so `content.includes(url)`
 * was false for every image the model actually used — which silently emptied the
 * `images` array (breaking the next post's de-duplication list) and skipped
 * every Unsplash download report. Browsers decode `&amp;` back to `&`, so the
 * image itself renders fine and nothing looked broken.
 */
export function bodyReferencesUrl(content: string, url: string): boolean {
  if (!url) return false;
  if (content.includes(url)) return true;
  return content.includes(url.replace(/&/g, "&amp;"));
}

/**
 * The kinds of visual a body uses, in the order a reader meets them.
 *
 * Ordered, not sorted, and repeats kept: `img,tbl,flow,img,mock` and
 * `img,tbl,img,flow,mock` are the same kinds but not the same article. A
 * sorted set cannot tell them apart, which is how seven posts ended up with
 * one signature — measured 2026-12-12, all eight passed the variety gate while
 * seven were `img+tbl+flow+mock`.
 */
export const FIGURE_KINDS = ["img", "tbl", "stats", "bars", "flow", "mock"] as const;

const FIGURE_PATTERNS: Array<[string, RegExp]> = [
  ["img", /<img[\s>]/gi],
  ["tbl", /<table[\s>]/gi],
  ["stats", /class="mk-stats"/g],
  ["bars", /class="mk-bars"/g],
  ["flow", /class="mk-flow"/g],
  ["mock", /class="mk-mockup"/g],
];

/** e.g. `img,tbl,flow,img,mock` — the post's visual architecture. */
export function visualSignature(html: string): string[] {
  const found: Array<{ kind: string; at: number }> = [];
  for (const [kind, pattern] of FIGURE_PATTERNS) {
    for (const match of html.matchAll(pattern)) found.push({ kind, at: match.index ?? 0 });
  }
  return found.sort((a, b) => a.at - b.at).map((entry) => entry.kind);
}

/**
 * How many of `existing` share this exact mix.
 *
 * Measured 2026-12-12: seven of eight posts used `img+tbl+flow+mock`. Every one
 * passed the variety gate, because the gate only asked for four kinds — it never
 * asked whether the blog already looked like that. Two posts can each be varied
 * and still be twins.
 */
export function compositionClashes(signature: string[], existing: string[][]): number {
  const key = signature.join("+");
  return existing.filter((other) => other.join("+") === key).length;
}

/** How many metric blocks a body would lose, for logging without mutating. */
export function countUnsourcedBlocks(html: string): number {
  const before = (html.match(/<div class="mk-(?:stats|bars)">/g) ?? []).length;
  const after = (stripUnsourcedFigures(html).match(/<div class="mk-(?:stats|bars)">/g) ?? [])
    .length;
  return before - after;
}

// ─── Image uniqueness ───────────────────────────────

/**
 * A figure or a bare image, in document order.
 *
 * `figure` wins because dropping a picture without its caption leaves a
 * sentence describing a photo that is no longer there.
 */
const IMAGE_BLOCK = /<figure[\s\S]*?<\/figure>|<img\b[^>]*>/gi;
const SRC_ATTR = /\ssrc="([^"]+)"/i;

/**
 * The Unsplash identity inside a CDN URL; null for any other host.
 *
 * The whole pathname, matching `unsplashPhotoId()` — some CDN paths have more
 * than one segment (`/flagged/photo-…`), and truncating to the first one made
 * every such photo share the key "flagged".
 */
function unsplashSlug(url: string): string | null {
  try {
    const { hostname, pathname } = new URL(url);
    if (hostname !== "images.unsplash.com") return null;
    return pathname.slice(1) || null;
  } catch {
    return null;
  }
}

/**
 * Remove any image already used elsewhere in the blog, or earlier in this body.
 *
 * Measured 2026-12-12: 4 URLs appeared in more than one place across the 8
 * posts and `human-va-vs-ai-assistant-creedava-hybrid` showed its own cover
 * again in its body. The cause was two-fold — dedupe compared Unsplash's API id
 * against CDN slugs so it never matched, and the curated top-up pool did not
 * exclude the cover. Both are fixed, but a prompt is still a request, so the
 * body is checked mechanically before it can be stored.
 *
 * Non-Unsplash images are left alone: this enforces the shared photo pool, not
 * a general rule about markup.
 */
export function stripRepeatedImages(
  html: string,
  alreadyUsed: Iterable<string> = [],
): { html: string; dropped: number } {
  if (!html) return { html: "", dropped: 0 };

  const seen = new Set<string>();
  for (const url of alreadyUsed) {
    const slug = unsplashSlug(url);
    if (slug) seen.add(slug);
  }

  let dropped = 0;
  const out = html.replace(IMAGE_BLOCK, (block: string) => {
    const src = block.match(SRC_ATTR);
    if (!src?.[1]) return block;
    const slug = unsplashSlug(src[1]);
    if (!slug) return block;
    if (seen.has(slug)) {
      dropped += 1;
      return "";
    }
    seen.add(slug);
    return block;
  });

  return { html: out, dropped };
}

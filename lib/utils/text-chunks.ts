/**
 * Split long text into retrievable chunks.
 *
 * WHY THIS EXISTS
 * Before 2026-12-12 retrieval treated a whole blog post as one passage. Scoring
 * was token overlap, so a single shared word scored the entire 2,000-word post
 * and the assistant received a wall of text with the answer buried in it. That
 * got *worse* when the posts were lengthened from ~800 to ~2,000 words.
 *
 * Chunking is what makes a vector nearest-neighbour search meaningful: you can
 * only rank the passage that actually answers the question.
 *
 * Pure — no imports, no Firestore, no network. The backfill script and the
 * retrieval route must agree on the split, and the only way to guarantee that
 * is to have one implementation.
 */

/** Characters per chunk. Small enough to be specific, large enough to hold an argument. */
export const CHUNK_SIZE = 900;

/** Characters repeated from the previous chunk so a split never cuts an answer in half. */
export const CHUNK_OVERLAP = 150;

/** Strip tags and decode the handful of entities that appear in our own content. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|div|li|h[1-6]|tr|blockquote)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, " ")
    // A removed opening tag leaves a space at the start of the line it opened,
    // so `<p>One</p><p>Two</p>` became "One\n Two" and every chunk after the
    // first began with a space — which then shifted the overlap window.
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Cut `text` into overlapping chunks on paragraph boundaries where possible.
 *
 * Overlap matters: without it, "pricing starts at" at the end of one chunk and
 * "eighty hours a month" at the start of the next are two separate facts and
 * neither is retrievable on its own.
 */
export function chunkText(
  text: string,
  size = CHUNK_SIZE,
  overlap = CHUNK_OVERLAP,
): string[] {
  const clean = text.trim();
  if (clean.length === 0) return [];
  if (clean.length <= size) return [clean];

  const chunks: string[] = [];
  let start = 0;

  while (start < clean.length) {
    const end = Math.min(start + size, clean.length);

    // Prefer to break at a paragraph, then a sentence, then a word — a chunk
    // that ends mid-word embeds worse than one that ends mid-sentence.
    let cut = end;
    if (end < clean.length) {
      const window = clean.slice(start + Math.floor(size * 0.6), end);
      const paragraph = window.lastIndexOf("\n\n");
      const sentence = Math.max(window.lastIndexOf(". "), window.lastIndexOf("? "), window.lastIndexOf("! "));
      const word = window.lastIndexOf(" ");
      const offset = Math.floor(size * 0.6);
      if (paragraph >= 0) cut = start + offset + paragraph + 2;
      else if (sentence >= 0) cut = start + offset + sentence + 2;
      else if (word >= 0) cut = start + offset + word + 1;
    }

    const piece = clean.slice(start, cut).trim();
    if (piece.length > 0) chunks.push(piece);

    if (cut >= clean.length) break;
    start = Math.max(cut - overlap, start + 1);
  }

  return chunks;
}

/** Stable id for a chunk, so re-running the backfill updates instead of duplicating. */
export function chunkId(sourceId: string, index: number): string {
  return `${sourceId}__${index}`;
}

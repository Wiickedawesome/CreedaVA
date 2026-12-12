/**
 * Chunking, duplicated for Cloud Functions.
 *
 * WHY THIS IS A COPY
 * `functions/` is a separate TypeScript project (`rootDir: "src"`, commonjs) and
 * cannot import from the app. The repo's existing answer to that boundary is
 * duplicate + a parity test — see `thumbnails.ts`, `content-rules.ts`,
 * `blog-body.ts`. This follows it.
 *
 * WHY IT MUST MATCH EXACTLY
 * The app reads what this writes. If the two disagree on chunk boundaries, a
 * re-embedded post produces different chunk ids from the ones the backfill
 * created, and `ai-embeddings` slowly fills with orphans that are never cited.
 * `functions/__tests__/text-chunks-parity.test.ts` compares this file to
 * `lib/utils/text-chunks.ts` so the two cannot drift silently.
 *
 * Pure — no imports.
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

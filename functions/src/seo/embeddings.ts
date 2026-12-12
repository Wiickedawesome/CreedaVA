/**
 * Embeddings for the Cloud Functions side.
 *
 * Duplicated from `lib/server/embeddings.ts` for the same reason `text-chunks.ts`
 * is duplicated: `functions/` cannot import app code. Only the document path is
 * needed here — the query path runs in the Next route.
 *
 * Model: `gemini-embedding-001` at 768 dimensions. Measured 2026-12-12:
 * `text-embedding-004` is retired (`404 ... is not found for API version
 * v1beta`), and the current embedders expose `embedContent` only — there is no
 * `batchEmbedContents`, which is why this loops.
 */

export const EMBEDDING_MODEL = "gemini-embedding-001";
export const EMBEDDING_DIMENSIONS = 768;

const EMBED_URL = `https://generativelanguage.googleapis.com/v1beta/models/${EMBEDDING_MODEL}:embedContent`;

/** How many embedding calls run together. */
const CONCURRENCY = 6;

/**
 * Embed one document chunk.
 *
 * Throws on failure rather than returning a zero vector — a zero vector ranks
 * every chunk identically, which looks like working retrieval and is not. The
 * caller logs and gives up for this write; the chunk keeps its previous vector.
 */
export async function embedDocument(text: string, apiKey: string): Promise<number[]> {
  const res = await fetch(EMBED_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      model: `models/${EMBEDDING_MODEL}`,
      content: { parts: [{ text }] },
      // RETRIEVAL_DOCUMENT vs RETRIEVAL_QUERY matters: the model embeds the two
      // differently, and using one task type for both costs accuracy.
      taskType: "RETRIEVAL_DOCUMENT",
      outputDimensionality: EMBEDDING_DIMENSIONS,
    }),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`embedding failed (${res.status}): ${detail.slice(0, 200)}`);
  }

  const body = (await res.json()) as { embedding?: { values?: number[] } };
  const vector = body.embedding?.values ?? [];
  if (vector.length !== EMBEDDING_DIMENSIONS) {
    throw new Error(
      `unexpected embedding size ${vector.length} (expected ${EMBEDDING_DIMENSIONS})`,
    );
  }
  return vector;
}

/** Embed every text, preserving order, with bounded concurrency. */
export async function embedDocuments(
  texts: string[],
  apiKey: string,
): Promise<number[][]> {
  const out: number[][] = new Array(texts.length);
  let next = 0;

  async function worker(): Promise<void> {
    while (true) {
      const index = next++;
      if (index >= texts.length) return;
      out[index] = await embedDocument(texts[index], apiKey);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, texts.length) }, () => worker()),
  );
  return out;
}

/**
 * Gemini embeddings — server only.
 *
 * The app's Gemini traffic goes through `/api/ai` so the key never reaches the
 * browser. Embeddings follow the same rule: this module reads
 * `process.env.GEMINI_API_KEY` and must never be imported from a client
 * component.
 *
 * Model choice: `gemini-embedding-001`, capped at 768 dimensions.
 *
 * `text-embedding-004` — the model this was written against — no longer exists.
 * Measured 2026-12-12: the API answers `404 models/text-embedding-004 is not
 * found`, and the model list exposes only `gemini-embedding-001`,
 * `gemini-embedding-2` and `gemini-embedding-2-preview` as embedders. Those
 * support `embedContent`, not `batchEmbedContents`, so this loops instead of
 * batching, with bounded concurrency so a 400-chunk backfill does not open 400
 * sockets at once.
 *
 * `gemini-embedding-002` is listed but DOES NOT WORK: measured the same day, it
 * answers `404 models/gemini-embedding-002 is not found for API version v1beta,
 * or is not supported for embedContent`. The list endpoint is not evidence that
 * a model is callable. Do not "upgrade" this constant on the strength of it —
 * a swap would also invalidate every stored vector, since vectors from two
 * models are not comparable.
 */

const EMBED_MODEL = "gemini-embedding-001";
const EMBED_URL = `https://generativelanguage.googleapis.com/v1beta/models/${EMBED_MODEL}:embedContent`;

/** How many embedding calls are in flight together. */
const CONCURRENCY = 6;

export const EMBEDDING_DIMENSIONS = 768;
export const EMBEDDING_MODEL = EMBED_MODEL;

export interface EmbeddedText {
  text: string;
  vector: number[];
}

function apiKey(): string {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY is not set — embeddings unavailable");
  return key;
}

/**
 * Embed documents, preserving input order.
 *
 * Throws on failure rather than returning empty vectors: a zero vector would
 * silently rank every chunk identically, which looks like working retrieval and
 * is not. Callers decide whether to fall back.
 */
export async function embedTexts(texts: string[]): Promise<EmbeddedText[]> {
  if (texts.length === 0) return [];

  const key = apiKey();
  const out: Array<EmbeddedText | null> = new Array(texts.length).fill(null);
  let next = 0;

  async function worker(): Promise<void> {
    while (true) {
      const index = next++;
      if (index >= texts.length) return;
      const text = texts[index];
      out[index] = { text, vector: await embedOne(key, text, "RETRIEVAL_DOCUMENT") };
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, texts.length) }, () => worker()),
  );

  return out.filter((entry): entry is EmbeddedText => entry !== null);
}

/** One embedding call. Both `embedTexts` and `embedQuery` go through this. */
async function embedOne(
  key: string,
  text: string,
  taskType: "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY",
): Promise<number[]> {
  const res = await fetch(EMBED_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      model: `models/${EMBED_MODEL}`,
      content: { parts: [{ text }] },
      // RETRIEVAL_DOCUMENT vs RETRIEVAL_QUERY matters: the model embeds the
      // two differently, and using one task type for both costs accuracy.
      taskType,
      outputDimensionality: EMBEDDING_DIMENSIONS,
    }),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`embedding request failed (${res.status}): ${detail.slice(0, 200)}`);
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

/** Embed one search query. Uses the query task type, not the document one. */
export async function embedQuery(query: string): Promise<number[]> {
  return embedOne(apiKey(), query, "RETRIEVAL_QUERY");
}

/**
 * Cosine similarity, in [-1, 1].
 *
 * Both sides come from the same model, so magnitudes are comparable and this is
 * a valid ranking function. A zero-length vector scores 0 rather than NaN.
 */
export function cosineSimilarity(a: number[], b: number[]): number {
  const length = Math.min(a.length, b.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (let index = 0; index < length; index++) {
    dot += a[index] * b[index];
    normA += a[index] * a[index];
    normB += b[index] * b[index];
  }

  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

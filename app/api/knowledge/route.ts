/**
 * Semantic retrieval over Creeda's own corpus.
 *
 * The chat used to rank passages by keyword overlap in the browser. That is
 * synonym-blind — "cheap offshore helper" scored 0 against "virtual assistant"
 * — and once posts grew to ~2,000 words it also matched whole articles instead
 * of the paragraph that answers the question.
 *
 * This route does real nearest-neighbour retrieval:
 *   1. embed the query with `text-embedding-004`
 *   2. fetch the stored chunk vectors (written by `scripts/backfill-embeddings.mjs`)
 *   3. score every chunk by cosine similarity
 *   4. return the best passages
 *
 * It is exact kNN, not approximate. At a few thousand chunks that is both
 * faster and more accurate than an ANN index, and it needs no index to exist —
 * which is why it ships today instead of after an infrastructure change. If the
 * corpus ever reaches tens of thousands of chunks, this becomes
 * `db.collection("ai-embeddings").findNearest(...)` behind a vector index; the
 * vectors are already 768-dimensional, which is what that path expects.
 *
 * Auth mirrors `/api/ai`: a session cookie is required, because this reads
 * unpublished drafts.
 */

import { NextResponse } from "next/server";
import { adminDb, canUseAdminDb } from "@/lib/firebase-admin";
import { getAdminUidFromSession } from "@/lib/firebase/admin-session";
import { cosineSimilarity, embedQuery } from "@/lib/server/embeddings";
import type { KnowledgeSource } from "@/lib/types/ai";

/** Hard ceiling so a crafted request cannot ask for the entire corpus. */
const MAX_RESULTS = 12;
const DEFAULT_RESULTS = 4;

/** Vectors live in one flat collection; read them all and score in memory. */
const MAX_CHUNKS = 4000;

interface StoredChunk {
  sourceId?: unknown;
  title?: unknown;
  url?: unknown;
  kind?: unknown;
  text?: unknown;
  keywords?: unknown;
  vector?: unknown;
}

function asNumberArray(value: unknown): number[] | null {
  if (!Array.isArray(value)) return null;
  const vector = value.filter((entry): entry is number => typeof entry === "number");
  return vector.length === value.length ? vector : null;
}

export async function POST(req: Request): Promise<Response> {
  if (!canUseAdminDb) {
    return NextResponse.json({ error: "Retrieval unavailable" }, { status: 503 });
  }

  // 1. Auth — same rule as /api/ai: signed-in admin only, because the corpus
  // holds unpublished drafts.
  const uid = await getAdminUidFromSession();
  if (!uid) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // 2. Parse
  let body: { query?: string; maxResults?: number };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const query = typeof body.query === "string" ? body.query.trim() : "";
  if (query.length === 0) {
    return NextResponse.json({ error: "query is required" }, { status: 400 });
  }

  const maxResults = Math.min(
    Math.max(Number(body.maxResults) || DEFAULT_RESULTS, 1),
    MAX_RESULTS,
  );

  // 3. Rank
  try {
    const queryVector = await embedQuery(query);

    const snap = await adminDb.collection("ai-embeddings").limit(MAX_CHUNKS).get();
    const scored: Array<{ source: KnowledgeSource; score: number }> = [];

    for (const doc of snap.docs) {
      const data = doc.data() as StoredChunk;
      const vector = asNumberArray(data.vector);
      if (!vector) continue;

      const text = typeof data.text === "string" ? data.text : "";
      if (text.length === 0) continue;

      scored.push({
        score: cosineSimilarity(queryVector, vector),
        source: {
          id: typeof data.sourceId === "string" ? data.sourceId : doc.id,
          title: typeof data.title === "string" ? data.title : "Creeda passage",
          url: typeof data.url === "string" ? data.url : "/",
          kind:
            data.kind === "post" || data.kind === "seo" || data.kind === "page"
              ? data.kind
              : "page",
          text,
          keywords: Array.isArray(data.keywords)
            ? data.keywords.filter((entry): entry is string => typeof entry === "string")
            : undefined,
        },
      });
    }

    scored.sort((a, b) => b.score - a.score);

    // A cosine floor stops the model being handed an unrelated passage.
    // Calibrated 2026-12-12 against the real corpus: unrelated questions score
    // 0.51–0.55 ("recipe for sourdough bread" 0.510, "leaking pipe" 0.551),
    // while real ones score 0.65–0.71 ("cheap offshore helper" 0.707). 0.6 sits
    // in the gap. It does NOT narrow a relevant query — a relevant question
    // legitimately matches hundreds of chunks, and the sort plus `maxResults`
    // is what limits the answer.
    const results = scored
      .filter((entry) => entry.score >= 0.6)
      .slice(0, maxResults)
      .map((entry) => entry.source);

    return NextResponse.json({ sources: results, chunkCount: scored.length });
  } catch (err) {
    console.error("[/api/knowledge] retrieval failed:", err);
    return NextResponse.json({ error: "Retrieval failed" }, { status: 500 });
  }
}

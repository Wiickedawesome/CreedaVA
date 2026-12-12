/**
 * Keep the assistant's corpus current.
 *
 * WHY
 * Retrieval reads `ai-embeddings`, which was populated by a one-off script.
 * Every published edit therefore stranded the assistant on the old text: the
 * live page said one thing and the chat cited the previous version until someone
 * remembered to re-run the backfill. Measured 2026-12-12 — nothing re-embedded a
 * post after it changed.
 *
 * WHAT
 * A `blog/{postId}` write re-chunks that post in both languages and rewrites only
 * the chunks whose text actually changed. Unchanged chunks are left alone, so a
 * status toggle or a tag edit costs no embedding calls. A delete removes the
 * post's chunks so they can never be cited again.
 *
 * SCOPE
 * Only `blog`. The curated company passages have no document to watch; they are
 * refreshed by `scripts/backfill-embeddings.mjs`.
 */

import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { logger } from "firebase-functions/v2";
import { db } from "./admin";
import { GEMINI_API_KEY } from "./seo/params";
import { EMBEDDING_MODEL, embedDocuments } from "./seo/embeddings";
import { chunkId, chunkText, htmlToText } from "./seo/text-chunks";

const COLLECTION = "ai-embeddings";

/** A post cannot exceed the function timeout with more chunks than this. */
const MAX_CHUNKS_PER_POST = 60;

interface DesiredChunk {
  id: string;
  sourceId: string;
  title: string;
  url: string;
  lang: "en" | "es";
  chunkIndex: number;
  text: string;
}

/** Everything this post should contribute to the corpus, right now. */
function desiredChunks(
  postId: string,
  data: Record<string, unknown>,
): DesiredChunk[] {
  const slug = typeof data.slug === "string" && data.slug ? data.slug : postId;
  const title = typeof data.title === "string" && data.title ? data.title : slug;
  const translations = data.translations as Record<string, unknown> | undefined;
  const spanish = translations?.es as Record<string, unknown> | undefined;

  const bodies: Array<{ lang: "en" | "es"; html: unknown; label: string; url: string }> = [
    { lang: "en", html: data.content, label: title, url: `/news/${slug}` },
    {
      lang: "es",
      html: spanish?.content,
      label: `${title} (ES)`,
      url: `/es/news/${slug}`,
    },
  ];

  const out: DesiredChunk[] = [];
  for (const body of bodies) {
    if (out.length >= MAX_CHUNKS_PER_POST) break;
    if (typeof body.html !== "string") continue;

    const text = htmlToText(body.html);
    // Same floor the backfill uses: a stub body is not worth a vector.
    if (text.length < 200) continue;

    const sourceId = `post_${slug}_${body.lang}`;
    const chunks = chunkText(text).slice(0, MAX_CHUNKS_PER_POST - out.length);
    chunks.forEach((chunk, index) => {
      out.push({
        id: chunkId(sourceId, index),
        sourceId,
        title: body.label,
        url: body.url,
        lang: body.lang,
        chunkIndex: index,
        text: chunk,
      });
    });
  }

  return out;
}

/** Remove every stored chunk of this post — deleted post, or nothing left to embed. */
async function pruneChunks(
  existing: FirebaseFirestore.QuerySnapshot,
  reason: string,
): Promise<void> {
  if (existing.empty) return;
  const batch = db.batch();
  for (const doc of existing.docs) batch.delete(doc.ref);
  await batch.commit();
  logger.info(`[embeddings] ${reason}; pruned ${existing.size} chunks`);
}

export const syncBlogEmbeddings = onDocumentWritten(
  {
    document: "blog/{postId}",
    region: "us-east4",
    // A full re-embed of a long post is a handful of HTTP calls; the default
    // 60s is enough, but leave headroom for a retry storm.
    timeoutSeconds: 180,
    // Measured 2026-12-12: 256MiB OOM'd at 258MiB on a 34-chunk post, before
    // any vector was written. The floor is the Node runtime plus firebase-admin,
    // not the payload, so this headroom is stable rather than post-size dependent.
    memory: "512MiB",
    secrets: [GEMINI_API_KEY],
  },
  async (event) => {
    const postId = event.params.postId;
    const after = event.data?.after;

    // Existing chunks for this post, so a delete or a shortened body can prune.
    const existing = await db
      .collection(COLLECTION)
      .where("postDocId", "==", postId)
      .get();

    if (!after?.exists) {
      await pruneChunks(existing, `deleted ${postId}`);
      return;
    }

    const desired = desiredChunks(postId, after.data() as Record<string, unknown>);
    if (desired.length === 0) {
      await pruneChunks(existing, `${postId} has no embeddable body`);
      return;
    }

    const stored = new Map(
      existing.docs.map((doc) => [doc.id, String(doc.data().text ?? "")]),
    );
    const changed = desired.filter((chunk) => stored.get(chunk.id) !== chunk.text);
    const desiredIds = new Set(desired.map((chunk) => chunk.id));
    const stale = existing.docs.filter((doc) => !desiredIds.has(doc.id));

    // A status toggle or tag edit changes no text — no embedding calls needed.
    if (changed.length === 0 && stale.length === 0) return;

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      logger.warn("[embeddings] GEMINI_API_KEY missing; corpus left stale");
      return;
    }

    // Embed first, then write. A failure mid-embed must not leave the corpus
    // with deleted chunks and no replacements.
    const vectors = await embedDocuments(
      changed.map((chunk) => chunk.text),
      apiKey,
    );

    const batch = db.batch();
    for (const doc of stale) batch.delete(doc.ref);

    for (let index = 0; index < changed.length; index++) {
      const chunk = changed[index];
      batch.set(db.collection(COLLECTION).doc(chunk.id), {
        sourceId: chunk.sourceId,
        // Which blog document this chunk came from. The `blog/{postId}` write
        // above is what finds and prunes these, so it cannot be omitted.
        postDocId: postId,
        lang: chunk.lang,
        title: chunk.title,
        url: chunk.url,
        kind: "post",
        text: chunk.text,
        keywords: [],
        chunkIndex: chunk.chunkIndex,
        model: EMBEDDING_MODEL,
        dimensions: vectors[index].length,
        vector: vectors[index],
        updatedAt: new Date().toISOString(),
      });
    }

    await batch.commit();
    logger.info(
      `[embeddings] ${postId}: ${changed.length} re-embedded, ${stale.length} pruned`,
    );
  },
);

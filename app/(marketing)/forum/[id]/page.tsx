import type { Metadata } from "next";
import { cache } from "react";
import { adminDb, canUseAdminDb } from "@/lib/firebase-admin";
import { pageAlternates } from "@/lib/firebase/seo";
import { forumServerNow, loadForumThread } from "@/lib/firebase/forum-server";
import { forumPostingJsonLd, jsonLdHtml } from "@/lib/utils/structured-data";
import ForumThreadContent from "./thread-content";

/**
 * The page and its metadata need the same thread, and run in one request.
 * Without this, every thread render costs two Firestore reads.
 */
const loadThread = cache(loadForumThread);

interface Props {
  params: Promise<{ id: string }>;
}

/** Pre-generate paths for all open forum threads */
export async function generateStaticParams() {
  if (!canUseAdminDb) return [];

  try {
    const snap = await adminDb
      .collection("forum")
      .where("status", "==", "open")
      .select()
      .get();
    return snap.docs.map((doc) => ({ id: doc.id }));
  } catch {
    return [];
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const thread = await loadThread(id);
  const title = thread?.title || "Forum Thread";
  const description = thread?.content
    ? thread.content.replace(/<[^>]*>/g, "").slice(0, 160)
    : "Join the discussion on the CreedaVA community forum.";

  return {
    title: `${title} — Forum`,
    description,
    alternates: pageAlternates(`/forum/${id}`),
    openGraph: {
      title: `${title} — Forum`,
      description,
      type: "article",
      url: `https://creedava.com/forum/${id}`,
    },
  };
}

export default async function ForumThreadPage({ params }: Props) {
  const { id } = await params;
  const thread = await loadThread(id);

  return (
    <>
      {/* Without this the only structured data on a thread is the site-wide
          Organization block, so crawlers see a page of text belonging to no
          discussion. The generator existed but was never called. */}
      {thread && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: jsonLdHtml(
              forumPostingJsonLd({
                id: thread.id,
                title: thread.title,
                author: thread.author,
                // ForumThreadRow allows a Firestore Timestamp because a client
                // thread arrives that way. `loadForumThread` normalises to ISO,
                // but narrowing here keeps a raw Timestamp — which would
                // serialise as {"seconds":…} gibberish — out of the JSON-LD.
                datePublished:
                  typeof thread.createdAt === "string"
                    ? thread.createdAt
                    : undefined,
                text: thread.content,
                replyCount: thread.replies ?? 0,
              }),
            ),
          }}
        />
      )}
      <ForumThreadContent id={id} initialThread={thread} initialNow={forumServerNow()} />
    </>
  );
}

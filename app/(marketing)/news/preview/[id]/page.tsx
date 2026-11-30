import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { adminDb, canUseAdminDb } from "@/lib/firebase-admin";
import { getAdminUidFromSession } from "@/lib/firebase/admin-session";
import { toBlogPost } from "@/lib/firebase/blog-posts";
import { BlogPostContent } from "../../[slug]/blog-post-content";

/**
 * Admin-only full-page preview of a blog post in any status.
 *
 * `/news/[slug]` deliberately only serves published posts, so there was no way
 * to read a draft as it will appear. This route reuses the exact article
 * component but authenticates the reader instead of the post status.
 */

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Blog preview",
  robots: { index: false, follow: false },
};

interface Props {
  params: Promise<{ id: string }>;
}

export default async function BlogPreviewPage({ params }: Props) {
  const uid = await getAdminUidFromSession();
  if (!uid || !canUseAdminDb) notFound();

  const { id } = await params;
  const doc = await adminDb.collection("blog").doc(id).get();
  if (!doc.exists) notFound();

  return <BlogPostContent post={toBlogPost(doc)} />;
}

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { adminDb, canUseAdminDb } from "@/lib/firebase-admin";
import { toBlogPost } from "@/lib/firebase/blog-posts";
import { pageAlternates } from "@/lib/firebase/seo";
import { blogPostingJsonLd, jsonLdHtml } from "@/lib/utils/structured-data";
import { BlogPostContent, type RelatedPostSummary } from "./blog-post-content";
import type { BlogPost } from "@/lib/types/content";

export const revalidate = 300;

interface Props {
  params: Promise<{ slug: string }>;
}

/** Pre-generate paths for all published blog posts */
export async function generateStaticParams() {
  if (!canUseAdminDb) return [];

  try {
    const snap = await adminDb
      .collection("blog")
      .where("status", "==", "published")
      .select("slug")
      .get();
    return snap.docs.map((doc) => ({ slug: doc.data().slug as string }));
  } catch {
    return [];
  }
}

async function getPost(slug: string): Promise<(BlogPost & { id: string }) | null> {
  if (!canUseAdminDb) return null;

  try {
    const snap = await adminDb
      .collection("blog")
      .where("slug", "==", slug)
      .where("status", "==", "published")
      .limit(1)
      .get();
    if (snap.empty) return null;
    return toBlogPost(snap.docs[0]);
  } catch {
    return null;
  }
}

const RELATED_LIMIT = 3;
const RELATED_CANDIDATES = 12;

/**
 * Posts to keep reading.
 *
 * Ranked by shared tags first (the strongest available signal — there is no
 * view or click data), then newest, so a post is never followed by an
 * arbitrary three. Fails soft: an empty list simply hides the section, which
 * keeps the article page working when Firestore is unreachable at build time.
 */
async function getRelatedPosts(post: BlogPost & { id: string }): Promise<RelatedPostSummary[]> {
  if (!canUseAdminDb) return [];

  try {
    const snap = await adminDb
      .collection("blog")
      .where("status", "==", "published")
      .limit(RELATED_CANDIDATES)
      .get();

    return snap.docs
      .map(toBlogPost)
      .filter((candidate) => candidate.id !== post.id && Boolean(candidate.slug))
      .map((candidate) => ({
        candidate,
        sharedTags: (candidate.tags ?? []).filter((tag) => (post.tags ?? []).includes(tag)).length,
        published: Date.parse(candidate.publishedAt ?? "") || 0,
      }))
      .sort((a, b) => b.sharedTags - a.sharedTags || b.published - a.published)
      .slice(0, RELATED_LIMIT)
      .map(({ candidate }) => ({
        id: candidate.id,
        slug: candidate.slug,
        title: candidate.title,
        excerpt: candidate.excerpt,
        tags: candidate.tags,
        publishedAt: candidate.publishedAt,
        featuredImage: candidate.featuredImage,
        lang: candidate.lang,
        translations: candidate.translations
          ? Object.fromEntries(
              Object.entries(candidate.translations).map(([lang, t]) => [
                lang,
                { title: t.title, excerpt: t.excerpt },
              ]),
            )
          : undefined,
      }));
  } catch {
    return [];
  }
}

/**
 * Cap a meta description at the length search results actually show.
 *
 * Google truncates around 160 characters, so anything longer is partly wasted —
 * measured 2026-11-25, one post shipped 229. Cutting at a word boundary avoids
 * the half-word Google would otherwise leave.
 */
const DESCRIPTION_MAX = 160;

function clampDescription(text: string): string {
  if (text.length <= DESCRIPTION_MAX) return text;
  const cut = text.slice(0, DESCRIPTION_MAX);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > 0 ? cut.slice(0, lastSpace) : cut).replace(/[.,;:\s]+$/, "") + "…";
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;

  const post = await getPost(slug);
  // No metadata for a post that will 404. Returning a title and a canonical
  // built from the slug is what let `/news/<anything>` look indexable: the page
  // said "Post Not Found" while the head advertised it as a real article.
  if (!post) notFound();

  // No " — News" here: the root layout template already appends the brand, and
  // two section suffixes pushed post titles past the 60-character point where
  // results truncate one.
  const title = post.title;
  const description = clampDescription(post.metaDescription || post.excerpt || "");
  return {
    title,
    description,
    alternates: pageAlternates(`/news/${slug}`),
    openGraph: {
      title,
      description,
      type: "article",
      url: `https://creedava.com/news/${slug}`,
      images: post.featuredImage ? [post.featuredImage] : undefined,
    },
  };
}

export default async function BlogPostPage({ params }: Props) {
  const { slug } = await params;
  const post = await getPost(slug);

  // A missing or unpublished slug must be a real 404. Measured 2026-12-12:
  // `/news/<anything>` returned HTTP 200 with "Post Not Found", a canonical
  // pointing at itself and an og:title built from the slug, so Google could
  // index unlimited junk URLs under the blog.
  if (!post) notFound();

  let jsonLd: object | null = null;
  let related: RelatedPostSummary[] = [];
  if (post) {
    jsonLd = post.jsonLd || blogPostingJsonLd({
      title: post.title,
      slug,
      excerpt: post.excerpt || post.metaDescription || "",
      publishedAt: post.publishedAt,
      updatedAt: post.updatedAt as string | undefined,
      featuredImage: post.featuredImage,
      tags: post.tags,
      citations: post.references,
    });
    related = await getRelatedPosts(post);
  }

  return (
    <>
      {jsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: jsonLdHtml(jsonLd) }}
        />
      )}
      <BlogPostContent post={post} related={related} />
    </>
  );
}

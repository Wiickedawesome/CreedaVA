/**
 * /api/admin/revalidate — expire the blog caches after a publish, edit or delete.
 *
 * `/news` is ISR plus an `unstable_cache` entry (300 s each), so without this a
 * freshly published post takes up to ten minutes to appear on the live site.
 * The admin blog page calls this after every successful write.
 *
 * Next 16 requires a profile on `revalidateTag`; `{ expire: 0 }` makes the next
 * visit block on a fresh render instead of serving the stale HTML.
 */

import { revalidatePath, revalidateTag } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { getAdminUidFromSession } from "@/lib/firebase/admin-session";
import { BLOG_POSTS_CACHE_TAG } from "@/lib/constants/blog";

/** Slugs come from `slugify()`: lowercase ascii, digits and hyphens. */
const SLUG_PATTERN = /^[a-z0-9-]{1,80}$/;

export async function POST(request: NextRequest) {
  const uid = await getAdminUidFromSession();
  if (!uid) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Expected a JSON body" }, { status: 400 });
  }

  const slug = typeof body.slug === "string" ? body.slug.trim() : "";
  if (!SLUG_PATTERN.test(slug)) {
    return NextResponse.json({ error: "Invalid slug" }, { status: 400 });
  }

  revalidateTag(BLOG_POSTS_CACHE_TAG, { expire: 0 });
  revalidatePath("/news");
  revalidatePath(`/news/${slug}`);

  return NextResponse.json({ revalidated: true });
}

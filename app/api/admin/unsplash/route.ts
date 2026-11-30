/**
 * /api/admin/unsplash — one unique Unsplash cover per blog post.
 *
 * The access key stays server-side; the admin client only receives the image
 * URL and the photographer credit Unsplash requires us to display.
 */

import { NextRequest, NextResponse } from "next/server";
import { getAdminUidFromSession } from "@/lib/firebase/admin-session";
import { findCoverPhoto } from "@/lib/server/unsplash";

const MAX_QUERY_LENGTH = 200;
/** The client sends every post's cover; cap it so the body stays bounded. */
const MAX_USED_URLS = 100;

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

  const query = typeof body.query === "string" ? body.query.trim() : "";
  if (!query) {
    return NextResponse.json(
      { error: "Describe the post to search for a cover" },
      { status: 400 },
    );
  }

  const used = Array.isArray(body.used)
    ? body.used.filter((url): url is string => typeof url === "string").slice(0, MAX_USED_URLS)
    : [];

  const cover = await findCoverPhoto(query.slice(0, MAX_QUERY_LENGTH), used);
  if (!cover) {
    return NextResponse.json(
      { error: "No cover found — try again or upload one" },
      { status: 503 },
    );
  }

  return NextResponse.json({ cover });
}

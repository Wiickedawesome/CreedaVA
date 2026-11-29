import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { SESSION_COOKIE_NAME } from "@/lib/constants/security";

/** IndexNow requires the key file at the host root: `/<key>.txt`. */
const INDEXNOW_FILE = /^([a-zA-Z0-9-]{8,128})\.txt$/;

/**
 * Fast path only: redirect when no session cookie is present at all.
 *
 * This cannot validate the credential — the Edge runtime has no Admin SDK — so
 * `app/(admin)/layout.tsx` verifies it with `verifySessionCookie` before any
 * admin content is served. Keep this check here to avoid paying that round trip
 * for visitors who are not signed in at all.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname.startsWith("/admin")) {
    const session = request.cookies.get(SESSION_COOKIE_NAME);

    if (!session?.value) {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("from", pathname);
      return NextResponse.redirect(loginUrl);
    }

    return NextResponse.next();
  }

  // Rewrite the root-level key file IndexNow fetches onto the route that serves
  // it. Submitting a `keyLocation` subpath instead is rejected with HTTP 422.
  const rootFile = pathname.slice(1);
  if (INDEXNOW_FILE.test(rootFile)) {
    return NextResponse.rewrite(new URL(`/indexnow/${rootFile}`, request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/admin/:path*", "/:file"],
};


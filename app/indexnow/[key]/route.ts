import { NextResponse } from "next/server";

/**
 * IndexNow key verification.
 *
 * IndexNow fetches the key from the host root (`https://<host>/<key>.txt`) and
 * requires the key to be the entire response body. `proxy.ts` rewrites that root
 * path here, so the key never has to sit in `public/` — which App Hosting does
 * not serve reliably. Serving it from a subpath and submitting a `keyLocation`
 * instead is rejected with HTTP 422, measured 2026-11-29.
 *
 * Served dynamically because the key comes from the runtime environment and
 * App Hosting injects it per revision — a prerendered file would bake in
 * whatever value existed at build time.
 */

export const dynamic = "force-dynamic";

/** IndexNow keys are 8-128 hex chars; anything else is a misconfiguration. */
const VALID_KEY = /^[a-zA-Z0-9-]{8,128}$/;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ key: string }> },
) {
  const { key } = await params;
  const expected = process.env.INDEXNOW_KEY?.trim();

  // Match against the configured key so a random filename cannot echo an
  // arbitrary value back, which would let a scanner confirm the route exists
  // and return whatever it asked for.
  if (!expected || !VALID_KEY.test(expected) || key !== `${expected}.txt`) {
    return new NextResponse("Not found", { status: 404 });
  }

  return new NextResponse(expected, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}

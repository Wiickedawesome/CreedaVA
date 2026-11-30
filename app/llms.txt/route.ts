import { LLMS_TXT } from "@/lib/seo/llms";

/**
 * `/llms.txt` — the GEO discovery file for AI crawlers.
 *
 * Served from a route rather than `public/` because App Hosting only serves
 * files its build traces; a plain text file in `public/` returns 404 in
 * production. See `app/logo.png/route.ts` for the same pattern.
 *
 * Static by design: no request input, so Next prerenders it at build time.
 */
export const dynamic = "force-static";

export function GET(): Response {
  return new Response(LLMS_TXT, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800",
    },
  });
}

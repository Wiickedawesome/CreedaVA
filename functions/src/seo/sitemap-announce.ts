/**
 * Sitemap announcement — tells search engines a URL changed.
 *
 * The sitemap itself is generated on demand (`app/sitemap.ts`,
 * `dynamic = "force-dynamic"`) and measured healthy: 15 URLs, valid XML,
 * byte-identical across 5 requests. It is not broken. The problem was that
 * nothing ever asked Google to re-read it — `lastDownloaded` sat at
 * 2026-05-02 while three posts published after that date were never in a
 * sitemap Google had fetched.
 *
 * Two independent channels, because they fail for different reasons:
 *
 *   1. `sitemaps.submit` — the official Google mechanism. Cheap, but Google
 *      re-reads on its own schedule, so this is a nudge and not a guarantee.
 *   2. IndexNow — an immediate push that Bing (and Yandex) honour. Bing already
 *      sends a small but real share of organic traffic, and Google ignores
 *      IndexNow entirely.
 *
 * Deliberately triggered by content changes, not by a timer: polling would
 * spend quota re-announcing URLs that did not change, and the measured cause of
 * the stale sitemap was a publish event nobody reacted to.
 */

import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { logger } from "firebase-functions/v2";
import { getIntegrationConfig } from "../admin";

const SITE_URL = "https://creedava.com";
const SITEMAP_URL = `${SITE_URL}/sitemap.xml`;
const SITE_HOST = "creedava.com";

/** Google's submission window is generous; IndexNow's is the reason for a guard. */
const INDEXNOW_ENDPOINT = "https://api.indexnow.org/indexnow";

interface BlogDoc {
  slug?: string;
  status?: string;
  updatedAt?: { toDate?: () => Date };
}

/**
 * IndexNow verifies ownership by fetching `<host>/<key>.txt`, whose entire body
 * must be the key.
 *
 * The key file is NOT sent as `keyLocation`. Measured 2026-11-29: pointing
 * `keyLocation` at a subpath (`/indexnow/<key>.txt`) makes IndexNow answer
 * `422 InvalidRequestParameters — URLs are not related to your site`, and it did
 * so even for the site root, so the rejection is about the custom path and not
 * about which URLs were submitted. Omitting `keyLocation` makes IndexNow look at
 * the root, which `proxy.ts` rewrites onto the route — so the key never has to
 * live in `public/`, which App Hosting does not serve reliably.
 *
 * Reads `INDEXNOW_KEY` from the environment so the key is not a literal here; a
 * missing key skips the IndexNow half instead of failing the trigger.
 */
function readIndexNowKey(): string | null {
  const key = process.env.INDEXNOW_KEY?.trim();
  return key ? key : null;
}

/** Submit the sitemap to Search Console. Auth failure must not break the trigger. */
async function submitSitemapToGoogle(): Promise<"submitted" | "skipped" | "failed"> {
  const integration = await getIntegrationConfig("search-console");
  if (!integration?.enabled) return "skipped";

  const rawKey = integration.config.serviceAccountKey;
  if (!rawKey) return "skipped";

  try {
    const { google } = await import("googleapis");
    const key = JSON.parse(rawKey);
    const auth = new google.auth.JWT({
      email: key.client_email,
      key: key.private_key,
      scopes: ["https://www.googleapis.com/auth/webmasters"],
    });
    const searchconsole = google.searchconsole({ version: "v1", auth });
    await searchconsole.sitemaps.submit({
      siteUrl: integration.config.siteUrl || `sc-domain:${SITE_HOST}`,
      feedpath: SITEMAP_URL,
    });
    return "submitted";
  } catch (err) {
    logger.warn("[sitemap-announce] Search Console submit failed", err);
    return "failed";
  }
}

/** Push one URL to IndexNow. Bing/Yandex act on this within minutes. */
async function submitToIndexNow(urls: string[]): Promise<"submitted" | "skipped" | "failed"> {
  const key = readIndexNowKey();
  if (!key) return "skipped";

  try {
    const res = await fetch(INDEXNOW_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({
        host: SITE_HOST,
        key,
        urlList: urls,
      }),
    });
    // IndexNow answers 200 (accepted) or 202 (received, key pending validation).
    if (res.ok) return "submitted";
    logger.warn(`[sitemap-announce] IndexNow responded ${res.status}`);
    return "failed";
  } catch (err) {
    logger.warn("[sitemap-announce] IndexNow request failed", err);
    return "failed";
  }
}

/**
 * Fire when a blog document becomes — or is edited while — published.
 *
 * `onDocumentWritten` covers create, update and delete in one handler, which
 * matters because unpublishing must not announce a URL that no longer exists.
 */
// 512MiB, not 256: measured 13 OOM kills at 256–257 MiB since 2026-11-29
// (Cloud Logging, cloud_run_revision ERROR). Same class as the November
// fetchAnalyticsReport fix — the firebase-admin + googleapis client graph
// alone exceeds 256MiB at cold start.
export const announceSitemapOnBlogPublish = onDocumentWritten(
  { document: "blog/{postId}", region: "us-east4", memory: "512MiB" },
  async (event) => {
    const before = event.data?.before?.data() as BlogDoc | undefined;
    const after = event.data?.after?.data() as BlogDoc | undefined;

    const wasPublished = before?.status === "published";
    const isPublished = after?.status === "published";

    // Unpublishing or deleting is intentionally silent: the sitemap is
    // regenerated on request and drops the URL on its own.
    if (!isPublished) {
      logger.info("[sitemap-announce] not published, nothing to announce");
      return;
    }

    const slug = after?.slug;
    if (!slug) {
      logger.warn("[sitemap-announce] published post has no slug", {
        postId: event.params.postId,
      });
      return;
    }

    const postUrl = `${SITE_URL}/news/${slug}`;

    const [googleResult, indexNowResult] = await Promise.all([
      submitSitemapToGoogle(),
      submitToIndexNow([postUrl]),
    ]);

    logger.info("[sitemap-announce] announced", {
      postId: event.params.postId,
      slug,
      firstPublish: !wasPublished,
      google: googleResult,
      indexNow: indexNowResult,
    });
  },
);

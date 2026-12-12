/**
 * Brave Search API client.
 *
 * Replaces the deprecated Google Custom Search JSON API. Returns a hit shape
 * that matches what the legacy Google code returned so call sites stay simple.
 *
 * Rate limiting: the free tier is 1 query/second. We serialize calls with a
 * module-level promise chain that enforces a minimum gap between requests.
 */

const BRAVE_ENDPOINT = "https://api.search.brave.com/res/v1/web/search";
const MIN_GAP_MS = 1100; // free tier = 1 qps; pad slightly

export interface BraveHit {
  title: string;
  link: string;
  snippet: string;
  displayLink?: string;
}

/**
 * Result blocks Brave returns beside `web.results`.
 *
 * Brave does not expose whether an AI Overview was shown, so no field here
 * claims to. These count what the response actually carries.
 */
export interface BraveFeatures {
  faq: number;
  infobox: number;
  videos: number;
  discussions: number;
  news: number;
}

export interface BraveSearchResult {
  hits: BraveHit[];
  features: BraveFeatures;
}

interface BraveResponse {
  web?: {
    results?: Array<{
      title?: string;
      url?: string;
      description?: string;
      meta_url?: { hostname?: string };
    }>;
  };
  faq?: { results?: unknown[] };
  infobox?: { results?: unknown[] };
  videos?: { results?: unknown[] };
  discussions?: { results?: unknown[] };
  news?: { results?: unknown[] };
}

let lastStart = 0;
let chain: Promise<void> = Promise.resolve();

function reserveSlot(): Promise<void> {
  const next = chain.then(async () => {
    const now = Date.now();
    const wait = Math.max(0, lastStart + MIN_GAP_MS - now);
    if (wait > 0) {
      await new Promise((r) => setTimeout(r, wait));
    }
    lastStart = Date.now();
  });
  chain = next.catch(() => undefined);
  return next;
}

/**
 * Run a single Brave web search and keep the result blocks beside the web hits.
 *
 * The plain `braveSearch` below discards them for call sites that only need
 * links; discovery reads them because "a FAQ block already answers this query"
 * is a different decision from "nobody answers this query".
 */
export async function braveSearchDetailed(
  apiKey: string,
  query: string,
  count = 10,
): Promise<BraveSearchResult> {
  await reserveSlot();

  const url = new URL(BRAVE_ENDPOINT);
  url.searchParams.set("q", query);
  url.searchParams.set("count", String(Math.min(Math.max(count, 1), 20)));

  const response = await fetch(url.toString(), {
    headers: {
      "Accept": "application/json",
      "Accept-Encoding": "gzip",
      "X-Subscription-Token": apiKey,
    },
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Brave Search ${response.status}: ${body.slice(0, 200)}`);
  }
  const data = (await response.json()) as BraveResponse;
  return {
    hits: (data.web?.results ?? []).map((item) => ({
      title: item.title ?? "",
      link: item.url ?? "",
      snippet: item.description ?? "",
      displayLink: item.meta_url?.hostname,
    })),
    features: {
      faq: data.faq?.results?.length ?? 0,
      infobox: data.infobox?.results?.length ?? 0,
      videos: data.videos?.results?.length ?? 0,
      discussions: data.discussions?.results?.length ?? 0,
      news: data.news?.results?.length ?? 0,
    },
  };
}

/**
 * Run a single Brave web search. Throws on non-2xx so callers can decide
 * whether to swallow or surface the error.
 */
export async function braveSearch(
  apiKey: string,
  query: string,
  count = 10,
): Promise<BraveHit[]> {
  const { hits } = await braveSearchDetailed(apiKey, query, count);
  return hits;
}

/**
 * Keyword intelligence — pure functions, no imports.
 *
 * Zero imports on purpose: this file is also imported across the `functions/`
 * boundary by an app-side parity test, and the App Hosting build only installs
 * root dependencies.
 *
 * The scheduled agent can only rank for queries it already appears for, because
 * Search Console returns no row for a term with zero impressions. Discovery
 * therefore has to start from a seed and read the SERP instead. These functions
 * are what turn a page of search results into a decision:
 *
 *   - what KIND of pages hold the top 10 (composition)
 *   - whether that composition is beatable (winnability)
 *   - which keywords share an intent (clustering)
 *
 * Every band and score is a heuristic. It says "the top 10 is mostly agency
 * landing pages", not "you will rank". Nothing here calls a model.
 */

export type SerpPageKind =
  | "agency"
  | "guide"
  | "directory"
  | "marketplace"
  | "forum"
  | "news"
  | "other";

export interface SerpPage {
  url: string;
  title?: string;
  snippet?: string;
  /** Hostname, when the caller already resolved it. */
  domain?: string;
}

/** Counts of the result blocks Brave returns beside `web.results`. */
export interface SerpFeatures {
  faq: number;
  infobox: number;
  videos: number;
  discussions: number;
  news: number;
}

export const EMPTY_SERP_FEATURES: SerpFeatures = {
  faq: 0,
  infobox: 0,
  videos: 0,
  discussions: 0,
  news: 0,
};

export type SerpComposition = Record<SerpPageKind, number> & { total: number };

export type WinnabilityBand = "winnable" | "contested" | "unwinnable";

export interface Winnability {
  /** 0–100. Higher means the top 10 looks easier to enter. */
  score: number;
  band: WinnabilityBand;
  /** Why, in the reader's terms. Always states composition, never a promise. */
  reason: string;
}

/**
 * Hosts whose pages are aggregated by someone else's brand.
 *
 * A directory result is rarely displaced by a small site: the aggregator ranks
 * because of its domain, not because of the page. Measured lists, kept as data
 * so the classification is reviewable rather than buried in a regex.
 */
const DIRECTORY_HOSTS = [
  "g2.com",
  "capterra.com",
  "getapp.com",
  "softwareadvice.com",
  "clutch.co",
  "sortlist.com",
  "designrush.com",
  "themanifest.com",
  "goodfirms.co",
  "trustpilot.com",
  "yelp.com",
  "crunchbase.com",
  "producthunt.com",
  "gartner.com",
];

const MARKETPLACE_HOSTS = [
  "upwork.com",
  "fiverr.com",
  "freelancer.com",
  "peopleperhour.com",
  "toptal.com",
  "bark.com",
  "thumbtack.com",
  "indeed.com",
  "ziprecruiter.com",
  "glassdoor.com",
  "onlinejobs.ph",
];

const FORUM_HOSTS = [
  "reddit.com",
  "quora.com",
  "facebook.com",
  "linkedin.com",
  "stackexchange.com",
  "warriorforum.com",
  "indiehackers.com",
  "news.ycombinator.com",
];

const NEWS_HOSTS = [
  "techcrunch.com",
  "forbes.com",
  "businessinsider.com",
  "entrepreneur.com",
  "hbr.org",
  "nytimes.com",
  "cnbc.com",
  "inc.com",
  "fastcompany.com",
];

function hostMatches(host: string, list: string[]): boolean {
  return list.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

function hostOf(page: SerpPage): string {
  if (page.domain) return page.domain.toLowerCase();
  try {
    return new URL(page.url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

/** Path segments that mark editorial content rather than a service page. */
const GUIDE_PATH = /(\/blog\/|\/resources?\/|\/guides?\/|\/learn\/|\/how-to|\/articles?\/|\/insights?\/)/i;
const GUIDE_TITLE = /^(how|what|why|when|which|guide|tips|ways|benefits|pros|cons|should)\b|\bvs\.?\b|\bversus\b|\bexplained\b/i;
const AGENCY_TITLE =
  /(agency|agencies|staffing|outsourcing|hire|hiring|services|company|firm|dedicated|assistant|virtual)/i;

/**
 * What kind of page is this result?
 *
 * Host identity is checked first because a "Best VA agencies" listicle on a
 * directory is still a directory result; the aggregator owns that position.
 * Content shape is checked before "looks like a service page", because an
 * agency blog post competes as content, not as a service page.
 */
export function classifySerpPage(page: SerpPage): SerpPageKind {
  const host = hostOf(page);
  const title = page.title ?? "";
  const path = (() => {
    try {
      return new URL(page.url).pathname;
    } catch {
      return page.url;
    }
  })();

  if (hostMatches(host, FORUM_HOSTS)) return "forum";
  if (hostMatches(host, MARKETPLACE_HOSTS)) return "marketplace";
  if (hostMatches(host, DIRECTORY_HOSTS)) return "directory";
  if (hostMatches(host, NEWS_HOSTS)) return "news";

  if (GUIDE_PATH.test(path) || GUIDE_TITLE.test(title.trim())) return "guide";

  const combined = `${title} ${page.snippet ?? ""}`;
  if (AGENCY_TITLE.test(combined)) return "agency";

  // A bare marketing page with no classifying signal is still a service page.
  if (path === "/" || path.split("/").filter(Boolean).length <= 1) return "agency";

  return "other";
}

/** Count each page kind across a SERP. */
export function composition(pages: SerpPage[]): SerpComposition {
  const counts: SerpComposition = {
    agency: 0,
    guide: 0,
    directory: 0,
    marketplace: 0,
    forum: 0,
    news: 0,
    other: 0,
    total: pages.length,
  };

  for (const page of pages) {
    counts[classifySerpPage(page)]++;
  }
  return counts;
}

/**
 * Per-result weight. A same-kind page can be displaced by a better page; an
 * aggregator mostly cannot. Weights are relative, and only the ordering matters.
 */
const KIND_WEIGHT: Record<SerpPageKind, number> = {
  agency: 1,
  other: 0.5,
  guide: 0.15,
  news: 0.1,
  forum: 0,
  marketplace: 0,
  directory: 0,
};

/** Feature penalties: things that already own the answer box. */
function featurePenalty(features: SerpFeatures): number {
  let penalty = 0;
  if (features.infobox > 0) penalty += 10;
  if (features.faq > 0) penalty += 5;
  if (features.videos > 0) penalty += 5;
  if (features.discussions > 0) penalty += 5;
  return penalty;
}

function topKinds(counts: SerpComposition, limit = 2): string {
  return (Object.entries(counts) as [SerpPageKind | "total", number][])
    .filter((entry): entry is [SerpPageKind, number] => entry[0] !== "total" && entry[1] > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([kind, count]) => `${count} ${kind}`)
    .join(", ");
}

/**
 * How beatable does this SERP look?
 *
 * States the composition it measured. It never claims a ranking outcome.
 */
export function winnability(
  counts: SerpComposition,
  features: SerpFeatures = EMPTY_SERP_FEATURES,
): Winnability {
  if (counts.total === 0) {
    return {
      score: 50,
      band: "contested",
      reason: "no results were readable for this query, so the SERP was not judged",
    };
  }

  const weighted = (Object.keys(KIND_WEIGHT) as SerpPageKind[]).reduce(
    (sum, kind) => sum + counts[kind] * KIND_WEIGHT[kind],
    0,
  );
  const raw = Math.round((weighted / counts.total) * 100) - featurePenalty(features);
  const score = Math.max(0, Math.min(100, raw));

  const band: WinnabilityBand =
    score >= 60 ? "winnable" : score >= 35 ? "contested" : "unwinnable";

  const features_used: string[] = [];
  if (features.infobox > 0) features_used.push("an entity panel");
  if (features.faq > 0) features_used.push("a FAQ block");
  if (features.videos > 0) features_used.push("video results");
  if (features.discussions > 0) features_used.push("forum discussions");
  const featureNote =
    features_used.length > 0 ? `; the SERP also shows ${features_used.join(", ")}` : "";

  return {
    score,
    band,
    reason: `top ${counts.total} is ${topKinds(counts)}${featureNote}`,
  };
}

/** Priority for the keyword queue: easy and uncontested first. */
export function discoveryPriority(win: Winnability): number {
  const base: Record<WinnabilityBand, number> = {
    winnable: 70,
    contested: 45,
    unwinnable: 15,
  };
  return Math.min(100, base[win.band] + Math.round(win.score / 10));
}

export interface SerpOverlapEntry {
  keyword: string;
  /** Hostnames that ranked for this keyword, in result order. */
  domains: string[];
}

export interface KeywordCluster {
  id: string;
  keywords: string[];
  /** How many hosts the first two members share (diagnostic, not a rule). */
  sharedDomains: number;
}

function slug(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "") || "root"
  );
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const value of a) if (b.has(value)) shared++;
  return shared / (a.size + b.size - shared);
}

/**
 * Group keywords that share a SERP.
 *
 * Two terms whose top 10 overlap heavily are one intent, so writing twice for
 * them cannibalises the same ranking. Union-find over pairs above `threshold`;
 * input is sorted first so the output is deterministic for the same SERP.
 */
export function clusterBySerpOverlap(
  entries: SerpOverlapEntry[],
  threshold = 0.5,
): KeywordCluster[] {
  const sorted = [...entries].sort((a, b) => a.keyword.localeCompare(b.keyword));
  const domainSets = sorted.map(
    (entry) => new Set(entry.domains.map((domain) => domain.toLowerCase())),
  );

  const parent = sorted.map((_, index) => index);
  const find = (index: number): number => {
    let root = index;
    while (parent[root] !== root) root = parent[root];
    return root;
  };
  const union = (a: number, b: number) => {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA !== rootB) parent[Math.max(rootA, rootB)] = Math.min(rootA, rootB);
  };

  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      if (jaccard(domainSets[i], domainSets[j]) >= threshold) union(i, j);
    }
  }

  const groups = new Map<number, number[]>();
  for (let i = 0; i < sorted.length; i++) {
    const root = find(i);
    const members = groups.get(root) ?? [];
    members.push(i);
    groups.set(root, members);
  }

  return [...groups.values()]
    .map((members) => {
      const keywords = members.map((index) => sorted[index].keyword);
      const first = domainSets[members[0]];
      const second = members[1] !== undefined ? domainSets[members[1]] : new Set<string>();
      let shared = 0;
      for (const domain of first) if (second.has(domain)) shared++;
      return { id: slug(keywords[0]), keywords, sharedDomains: shared };
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}

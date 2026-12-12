/**
 * Keyword intelligence — one ranked answer from measured data.
 *
 * WHY THIS EXISTS
 * There used to be two keyword answers. The SEO agent wrote `keyword-gaps` from
 * Search Console positions and real Brave SERPs. The chat's `suggest_keywords`
 * asked Gemini to invent keywords and stamped every one `difficulty:
 * "unverified"`. Ask the same question twice and you got two different answers,
 * one of them fabricated.
 *
 * This module ranks the measured store. It never generates a keyword and never
 * estimates a number: if a term has no volume, the field is `null` and
 * `measured` says so. An honest `null` is worth more than an invented 1,200.
 *
 * Pure — no Firebase import, so it is testable and safe on either side of the
 * server/client boundary.
 */

/**
 * `discovery` is written by the `keyword-discovery` skill: seed × intent
 * modifier, read from a real SERP. It is the only source that can propose a
 * phrase we do not already rank for, which is what makes a "winnable new term"
 * possible at all.
 */
export type KeywordGapType =
  | "striking-distance"
  | "competitor-only"
  | "low-ctr"
  | "discovery";

export type WinnabilityBand = "winnable" | "contested" | "unwinnable";

export interface KeywordWinnability {
  score: number;
  band: WinnabilityBand;
  reason: string;
}

export interface KeywordSerpFeatures {
  faq?: number;
  infobox?: number;
  videos?: number;
  discussions?: number;
  news?: number;
  aiOverview?: boolean;
}

/** The subset of a `keyword-gaps` document this module needs. */
export interface KeywordGapRecord {
  id?: string;
  keyword: string;
  type: KeywordGapType;
  /** 0–100 impact × ease. Absent on some legacy rows. */
  priority?: number | null;
  /** Real average monthly searches. `null` until a volume source exists. */
  volume?: number | null;
  /** Which service answered the volume lookup, or `"unavailable"`. */
  volumeSource?: string | null;
  winnability?: KeywordWinnability | null;
  serpFeatures?: KeywordSerpFeatures | null;
  /** Keywords sharing a top-10 SERP. Used to collapse near-duplicates. */
  cluster?: string | null;
  seed?: string | null;
  modifier?: string | null;
  /** Set by `rank-history` once the term earns an impression. */
  status?: string | null;
  currentPosition?: number | null;
}

export interface KeywordOpportunity {
  keyword: string;
  type: KeywordGapType;
  /** True only when the numbers came from a real source. */
  measured: boolean;
  volume: number | null;
  volumeSource: string | null;
  winnability: KeywordWinnability | null;
  serpFeatures: KeywordSerpFeatures | null;
  cluster: string | null;
  priority: number | null;
  status: string | null;
  currentPosition: number | null;
  /** Why this term is worth writing, in one sentence a human can check. */
  reason: string;
}

/**
 * Cap the value of volume so one high-traffic head term cannot dominate.
 * 10,000 searches is already a lot for a service business; above that the
 * ranking should be decided by winnability, not head-term vanity.
 */
const VOLUME_CEILING = 10_000;

const STOPWORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "how", "in",
  "is", "it", "of", "on", "or", "our", "that", "the", "their", "to", "we",
  "what", "when", "which", "who", "why", "with", "you", "your",
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 1 && !STOPWORDS.has(token));
}

/**
 * Score a term as an answer to `topic`.
 *
 * Token overlap on the keyword plus the seed it came from, so a topic like
 * "real estate" finds `real estate virtual assistant` even though the topic
 * never appears as a modifier.
 */
export function topicRelevance(record: KeywordGapRecord, topic: string): number {
  const wanted = tokenize(topic);
  if (wanted.length === 0) return 1;

  const haystack = new Set([
    ...tokenize(record.keyword),
    ...tokenize(record.seed ?? ""),
    ...tokenize(record.modifier ?? ""),
    ...tokenize(record.cluster ?? ""),
  ]);

  let hits = 0;
  for (const token of wanted) if (haystack.has(token)) hits++;
  return hits / wanted.length;
}

/**
 * Total score for one term. Higher is better.
 *
 * Deliberately weighted toward the measured signals: the winnability score
 * first, then volume (capped), then the agent's own priority. A term we can
 * actually rank for beats a bigger term we cannot.
 *
 * The winnability SCORE is used, not its band, because two `winnable` terms at
 * 70 and 67 are not equal — an earlier version used a per-band constant and
 * ordered 67 above 70 whenever the agent's priority happened to differ.
 */
export function opportunityScore(record: KeywordGapRecord): number {
  let score = 0;

  if (record.winnability) {
    // 0–100 measured score contributes up to 60 points.
    score += Math.min(Math.max(record.winnability.score, 0), 100) * 0.6;
  }
  // A measured volume adds at most 30 points, logarithmically, so 100 and
  // 1,000 searches are meaningfully different but 1,000 and 10,000 are not.
  if (typeof record.volume === "number" && record.volume > 0) {
    const capped = Math.min(record.volume, VOLUME_CEILING);
    score += 30 * (Math.log10(capped) / Math.log10(VOLUME_CEILING));
  }
  if (typeof record.priority === "number") score += record.priority * 0.1;

  // A term already earning impressions is closer to page one than a cold one.
  if (record.type === "striking-distance") score += 12;
  // A term already ranking does not need a new article.
  if (record.status === "started-ranking") score -= 25;

  return score;
}

/** One sentence explaining the ranking, using only measured facts. */
export function opportunityReason(record: KeywordGapRecord): string {
  const parts: string[] = [];

  if (record.winnability) {
    parts.push(`${record.winnability.band} (${record.winnability.reason})`);
  }
  if (typeof record.volume === "number") {
    parts.push(`${record.volume.toLocaleString()} searches/mo`);
  } else {
    parts.push("volume not measured");
  }
  if (typeof record.currentPosition === "number") {
    parts.push(`currently position ${record.currentPosition}`);
  }
  if (record.status === "started-ranking") {
    parts.push("already ranking — improve the existing page instead");
  }

  return parts.join(" · ");
}

/**
 * Collapse terms that share a SERP, keeping the best of each cluster.
 *
 * Two phrases with the same top-10 are one piece of content, not two. Writing
 * both produces cannibalisation and neither ranks.
 */
export function dedupeByCluster(
  records: KeywordGapRecord[],
): { kept: KeywordGapRecord[]; merged: number } {
  const best = new Map<string, KeywordGapRecord>();
  let merged = 0;

  for (const record of records) {
    // No cluster id means it was never measured against another SERP, so it
    // cannot be deduped — keep it on its own keyword key.
    const key = record.cluster || `solo:${record.keyword.toLowerCase()}`;
    const current = best.get(key);
    if (!current) {
      best.set(key, record);
      continue;
    }
    merged++;
    if (opportunityScore(record) > opportunityScore(current)) best.set(key, record);
  }

  return { kept: [...best.values()], merged };
}

/**
 * Rank the whole store for a topic.
 *
 * `topic` may be empty, in which case everything is a candidate — that is the
 * "what should we write next?" case, which is the common one.
 */
export function rankOpportunities(
  records: KeywordGapRecord[],
  topic: string,
  limit = 10,
): { opportunities: KeywordOpportunity[]; considered: number; merged: number } {
  const relevant = topic.trim()
    ? records.filter((record) => topicRelevance(record, topic) >= 0.5)
    : records;

  const { kept, merged } = dedupeByCluster(relevant);

  const opportunities = kept
    .map((record) => ({
      record,
      score: opportunityScore(record) + topicRelevance(record, topic) * 20,
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.max(1, limit))
    .map(({ record }) => ({
      keyword: record.keyword,
      type: record.type,
      measured:
        typeof record.volume === "number" || Boolean(record.winnability),
      volume: typeof record.volume === "number" ? record.volume : null,
      volumeSource: record.volumeSource ?? null,
      winnability: record.winnability ?? null,
      serpFeatures: record.serpFeatures ?? null,
      cluster: record.cluster ?? null,
      priority: typeof record.priority === "number" ? record.priority : null,
      status: record.status ?? null,
      currentPosition:
        typeof record.currentPosition === "number" ? record.currentPosition : null,
      reason: opportunityReason(record),
    }));

  return { opportunities, considered: records.length, merged };
}

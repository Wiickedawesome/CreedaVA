/**
 * Topic quality gate — is this string a usable article topic?
 *
 * Exists because the SEO agent treated every tracked keyword as a topic, and the
 * `keywords` collection had accumulated three kinds of entry that must never
 * become an article:
 *
 *   1. Brand misspellings — `creeda` (51 impressions), `cre va`, `crediva`,
 *      `crevda`, `crevada`, `candreva`, `creed forum`. Someone typing a mangled
 *      version of the name is looking for us, not for an article. Writing one
 *      targets a query with no informational intent and no new audience.
 *   2. Job-seeker queries — `i want a job`, `virtual assistant jobs`,
 *      `virtual assistant salary`. Google completes "bilingual virtual
 *      assistant" with "jobs" first, so this intent is easy to swallow by
 *      accident. Those searchers want employment, not a service.
 *   3. Machine-invented agency phrases — `elite virtual assistant solutions`,
 *      `strategic virtual partner`, `value virtual assistant services`,
 *      `dedicated executive support virtual assistant`. Measured 2026-11-29:
 *      Google returns no completion at all for these, while the base phrases
 *      they were derived from (`premium virtual assistant`,
 *      `virtual assistant solutions`) are real queries.
 *
 * Deliberately conservative. A phrase is only rejected when the reason is
 * stated, and low-volume-but-plausible long tails (`compare virtual assistant
 * pricing`, `lead scoring models for small business`) are allowed through —
 * autocomplete shows *popular* completions, so absence there is a weak-volume
 * signal, not proof that nobody searches.
 *
 * Pure and dependency-free so it can be unit-tested and reused by both the
 * brief-creating and draft-writing halves of the pipeline.
 */

/** The brand name a keyword is checked for mangling against. */
const BRAND_TERM = "creedava";

/**
 * Shortest a topic may be. Anything under this is a fragment, not a query.
 */
const MIN_TOPIC_LENGTH = 3;

/**
 * Brand misspellings observed in the live `keywords` collection on 2026-11-29.
 *
 * Compared after normalisation, so `cre va`, `Cre VA` and `creva` all match the
 * same entry. Kept as an explicit list because fuzzy distance alone misses
 * forms that are far from the brand string (`candreva`, `creed forum`,
 * `creladavil`).
 */
const KNOWN_BRAND_VARIANTS = new Set([
  "creva",
  "crediva",
  "creeda",
  "crevda",
  "crevada",
  "credeva",
  "creventa",
  "creyda",
  "creladavil",
  "candreva",
  "creedforum",
  "coredevaicom",
]);

/**
 * Job-seeker intent.
 *
 * `hire` / `hiring` are deliberately absent: "hire virtual assistant" and
 * "hiring a virtual assistant on a budget" are buyers, and those are the
 * queries worth owning.
 */
const JOB_SEEKER_PATTERN =
  /\b(jobs?|careers?|salar(?:y|ies)|wages?|resume|interview|apply|applicants?)\b|\bhow to become\b|\bjob description\b/;

/**
 * Lowercase and strip everything that is not a letter or digit.
 *
 * Collapses the spacing/punctuation differences that produced duplicate rows
 * in `keywords` (`cre va` three times, `creeda` four times).
 */
export function normalizeTopic(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Levenshtein distance, used only for short single-token brand typos. */
function editDistance(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const above = prev[j];
      prev[j] = Math.min(
        prev[j] + 1,
        prev[j - 1] + 1,
        diagonal + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      diagonal = above;
    }
  }
  return prev[b.length];
}

/**
 * Is this keyword a mangled form of the brand name?
 *
 * Two tests, both narrow:
 *   - it normalises to a form already seen in production, or
 *   - it is a single short token starting with the brand's first three letters
 *     and within three edits of the brand.
 *
 * The length cap is what keeps real topics out: `creative services` normalises
 * to 16 characters and never reaches the distance check.
 */
export function isBrandVariant(keyword: string): boolean {
  const normalized = normalizeTopic(keyword);
  if (!normalized) return false;
  if (KNOWN_BRAND_VARIANTS.has(normalized)) return true;
  if (normalized === BRAND_TERM) return true;

  const isShortBrandLikeToken =
    normalized.length <= 10 &&
    normalized.startsWith(BRAND_TERM.slice(0, 3)) &&
    editDistance(normalized, BRAND_TERM) <= 3;

  return isShortBrandLikeToken;
}

/** Does this keyword come from someone looking for work rather than a service? */
export function isJobSeekerIntent(keyword: string): boolean {
  return JOB_SEEKER_PATTERN.test(keyword.toLowerCase());
}

/**
 * Why this keyword cannot be an article topic, or `null` when it can.
 *
 * Returns a short code rather than a sentence so callers can log it as a field
 * and a test can assert on it.
 */
export function topicRejectionReason(
  keyword: string | undefined | null,
): "empty" | "too-short" | "route-path" | "brand-variant" | "job-seeker" | null {
  const raw = (keyword ?? "").trim();
  if (!raw) return "empty";
  if (raw.startsWith("/")) return "route-path";
  if (normalizeTopic(raw).length < MIN_TOPIC_LENGTH) return "too-short";
  if (isBrandVariant(raw)) return "brand-variant";
  if (isJobSeekerIntent(raw)) return "job-seeker";
  return null;
}

/** Convenience wrapper for call sites that only need a yes/no. */
export function isUsableTopic(keyword: string | undefined | null): boolean {
  return topicRejectionReason(keyword) === null;
}

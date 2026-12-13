# Keyword intelligence — discovery, winnability, clustering, volume

**Status:** implemented locally, not deployed. Written 2026-12-11.

## The problem this closes

`keyword-gaps` could only ever see queries the site **already appears for**,
because Search Console returns no row for a term with zero impressions. That
makes the long tail — "alternative to Philippines virtual assistant", "virtual
assistants without an accent" — permanently invisible to an agent that is
otherwise capable of acting on it.

Separately, the chat had its own keyword suggester that invented a difficulty
rating (`low` / `medium` / `high`) from model intuition. Two screens could
therefore describe the same keyword differently, with only one of them backed by
data.

## What was added

| File | Role |
|---|---|
| `functions/src/seo/keyword-intel.ts` | Pure logic, no imports. SERP page classification, composition, winnability score + band, SERP-overlap clustering, queue priority. |
| `functions/src/seo/keyword-discovery.ts` | New skill `keyword-discovery`. Seed × intent modifier → Brave → classify → score → cluster → write `keyword-gaps` with `type: "discovery"`. |
| `functions/src/seo/keyword-volume.ts` | Optional Google Ads `generateKeywordIdeas` adapter for real average monthly searches. |
| `functions/src/brave-search.ts` | `braveSearchDetailed()` now keeps the `faq` / `infobox` / `videos` / `discussions` / `news` blocks. |
| `functions/src/seo/search.ts` | `searchDetailedWithQuota()` — same quota contract, returns the blocks. |
| `functions/__tests__/keyword-intel.test.ts` | 18 tests pinning classification, bands, edge cases, cluster determinism. |

## How the score works

Classification checks **host identity first** (a "best VA agencies" listicle on a
directory is still a directory result), then content shape (an agency's `/blog/`
post competes as content), then service-page signals.

Weights per result: `agency 1.0`, `other 0.5`, `guide 0.15`, `news 0.1`,
`forum 0`, `marketplace 0`, `directory 0`. The weighted average becomes 0–100,
then feature penalties apply: infobox −10, FAQ −5, videos −5, discussions −5.

| Score | Band | Priority |
|---|---|---|
| ≥ 60 | winnable | 70–80 |
| 35–59 | contested | 45–50 |
| < 35 | unwinnable | 15–17 |

Every stored reason states composition ("top 10 is 7 agency, 2 guide"), never a
ranking promise. `outcome-review` is still the only thing that measures whether a
fix worked.

## Free-only limits — stated, not hidden

- **Volume** comes from Google Ads. ~~Unverified: whether the existing developer
  token allows `KeywordPlanIdeaService`~~ **RESOLVED 2026-12-13** — Basic access is
  granted and `generateKeywordIdeas` answers with real volume (728 ideas on the
  probe). Developer tokens no longer exist; access belongs to the Cloud project.
  On any failure the adapter still returns `source: "unavailable"` and the gap doc
  stores `volume: null`. It never guesses. See [`ADS.md`](ADS.md).
- **Google Ads `competition` is ad competition, not organic difficulty.** It is
  deliberately not read.
- **Organic difficulty** remains a SERP-composition proxy, not a real KD score.
- **AI Overview presence** is not available from the Brave web search response.
  The skill counts FAQ / infobox / video / discussion blocks and says so.
- **Competitor backlinks** have no free index. GSC and Bing only describe links
  **to your own** site.
- **CrUX** returns no data at this traffic level (recorded in
  `GSC_AUDIT_2026-11-29.md`). Not wired, deliberately.

## Cost

One Brave query per candidate. 6 seeds × 8 modifiers = 48 candidates, capped at
**24 per run** with a resume cursor, and a candidate probed within 30 days is
skipped. Worst case ~96 queries/month against a 2,000/month free tier.

## Chat and dashboard

- `keyword-gaps` is read with `orderBy("priority")` only — a single-field index,
  so no index deploy is needed.
- `ai-knowledge-seo.ts` renders discovered gaps as their own passage kind, so
  "what should we write about next?" answers from real discovery output.
- `get_keyword_opportunities` accepts `type: all | striking-distance | discovery`
  and returns `winnability`, `volume`, `volumeSource`, `cluster`, `serpFeatures`.
- The `/admin/seo` rotation lists the new skill (Tue 03:00 Belize).

## Prompt measurement

- `PROMPT_VERSION` + `promptFingerprint()` in `lib/utils/ai-design-2026.ts`.
- `__tests__/lib/utils/prompt-contract.test.ts` adds an **output** gate: a
  synthetic article must clear every `visualGaps` floor; a paragraphs-only body
  must fail; no fabricated-credibility phrase may appear.
- Honest limit: this does not call a model. A true eval needs API calls, which
  cannot run inside `npm test`.

## One keyword pipeline

> **SUPERSEDED 2026-12-12.** The two AI suggestion paths described below were
> deleted. `suggestKeywords()` in `lib/firebase/ai.ts` is gone, the chat's
> `suggest_keywords` tool is gone, and the admin Keywords page no longer prompts a
> model at all — it ranks `keyword-gaps` through
> `lib/utils/keyword-intelligence.ts`. There is now one keyword source and it is
> measured. See the sixth pass in `BLOG_AUDIT_2026-12-12.md`.

`SEOKeyword.difficulty` gained `"unverified"`. Both AI suggestion paths (admin
Keywords page and the chat `suggest_keywords` tool) now emit `unverified` and
their prompts say difficulty is measured by the agent, not guessed. The "By
Difficulty" chart includes the band so the percentages still total 100%.
Search-Console-sourced keywords keep position-derived difficulty, because that
is a measurement.

**What actually replaced this:** `difficultyFromBand()` maps the measured
winnability band to low / medium / high. That mapping is SERP composition, not a
vendor difficulty index, and the code says so.

## Verified

`tsc` clean (app + functions) · eslint clean · **672 app tests** · **183
functions tests** · `next build` clean · functions-load smoke registers
`seoAgentTueDiscover`.

## Not verified

- The skill has never executed against the live Brave/Ads APIs.
- Ads volume permission is unknown.
- Nothing is deployed.

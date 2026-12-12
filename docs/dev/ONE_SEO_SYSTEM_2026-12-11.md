# One SEO system — A / B / C

**Status:** implemented locally, not deployed. 2026-12-11.
Follows `KEYWORD_INTELLIGENCE_2026-12-11.md` (items 2–6) and the
one-audit change recorded in `AI_AUDIT_FINDINGS.md`.

## A — Retired the third SEO surface

`functions/src/scheduled-seo.ts` (`weeklyAISEOReview`, Mon 09:00 Belize) is
**deleted**. It was a third SEO review that repeated what the agent already does:

| weeklyAISEOReview | Existing agent equivalent |
|---|---|
| 7d vs 14d Search Console comparison | `rank-history` (Mon 03:30) |
| ranking drops / gains | `findings` + `seo-lessons` (outcome review) |
| new keywords | `keyword-gaps` striking distance |
| low CTR queries | `keyword-gaps` `low-ctr` code |

It wrote to `ai-insights`, and that collection was broken in **both** directions:

- The writer stored `{title, description, severity, area}`.
- The only reader, `lib/utils/ai-insights.ts`, queried
  `where("specialistId", "==", ...)` — a field the writer never set.
- That reader (`recordContentPerformance`, `getContentInsightsForSpecialist`)
  had zero call sites.

So: write-only collection, dead reader, third SEO surface. Both files deleted.
`ai-insights` data is left untouched (harmless legacy documents); the
`AIInsight` type in `lib/types/content.ts` stays because it documents the
stored shape.

Docs corrected in the same pass: `ARCHITECTURE.md`, `FIREBASE.md`.

## B — Prompt rules are now generated, not restated

`functions/` is a separate TypeScript project (`rootDir: "src"`) and cannot
import `lib/`. The agent's blog writer had therefore restated
`BLOG_BODY_RULES_2026` by hand in compressed prose — the two surfaces could
drift, and had.

New: `scripts/sync-content-rules.mjs` copies `lib/utils/ai-design-2026.ts`
**verbatim** into `functions/src/seo/content-rules.ts` with a DO-NOT-EDIT
header — the same pattern as `sync-blog-thumbnails.mjs`.

Guards, three layers:

1. The script refuses to generate if the source gains an `import`, a `@/` alias,
   or template interpolation (a verbatim copy would stop being correct).
2. `npm run sync:content-rules:check` fails on drift; wired into
   `check:preflight` **and** the CI `app` job's new "Generated-copy drift" step.
3. `functions/__tests__/content-rules.test.ts` asserts the file *ends* with the
   source byte for byte and that every rule still exports.

`content-writer.ts` now pushes `BLOG_BODY_RULES_2026` instead of its hand-written
summary. The JSON shape, thumbnail allow-list and topic gate are unchanged.

**Superseded:** the hand-written prompt also said "SEO title under 60 chars".
That constraint now comes from `SEO_META_LIMITS` (see C).

## C — One definition of good metadata

`SEO_META_LIMITS` lives in `lib/utils/ai-design-2026.ts`:

```ts
{ titleMin: 30, titleMax: 60, descriptionMin: 70, descriptionMax: 170,
  brandSuffix: "Virtual Assistant Services" }
```

- `functions/src/seo/onpage.ts` measures against it (was two local constants).
- `lib/firebase/ai-engine.ts` `generatePageSEO()` interpolates it into the prompt
  (was the literal prose "under 60 chars" / "under 160 chars").
- `functions/__tests__/onpage.test.ts` imports `titleMin` instead of mirroring 30.

There is still exactly **one** AI metadata generator (`generate_page_seo` →
`generatePageSEO`). The audit's `desiredTitle()` is a deterministic *suggestion*
attached to a finding, not a second generator, and both now use the same limits.
The tool description was corrected to say the draft is not a measurement and
that the audit's measured suggestion wins.

## Verified

- `tsc --noEmit` clean · `npm --prefix functions run build` clean
- eslint clean (repo)
- **672 app tests** · **187 functions tests** (was 183)
- `next build` clean
- functions-load smoke: `weeklyAISEOReview` absent, `seoAgentTueDiscover` present
- `sync:content-rules:check` passes

## Not verified / open

- Nothing deployed. Deploying removes `weeklyAISEOReview` from Cloud Functions.
- The generated `content-rules.ts` is committed; a source edit without running
  the script now fails CI, which is intended.
- Still duplicated by necessity (different bundles, no shared import):
  `lib/types/findings.ts` ↔ `functions/src/seo/findings.ts`. Already pinned by a
  parity test.

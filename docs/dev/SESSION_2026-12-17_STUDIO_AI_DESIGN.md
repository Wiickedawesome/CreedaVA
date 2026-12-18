# 2026-12-17 — Image studio: the AI designs every post (template picker removed)

**Status:** deployed. Commit `4d2476c` → App Hosting
`build-2026-12-18-001` / `rollout-2026-12-18-001` `SUCCEEDED`, 100% traffic on
`creeda-va-host-build-2026-12-18-001`; version `1.0.4`. Supersedes the
template-picker build in `SESSION_2026-12-17_STUDIO_CANVIX.md`.

## Why this replaced the Canvix template picker

The template picker shipped earlier the same day was measured against the
complaint ("it repeats the same designs / only makes quotes") and failed:

- 366 Canvix templates = **122 designs × 3** (original, Aurora recolour, Ink
  font swap). The square (feed) bucket reached **18 distinct designs**, of
  which 5 were quote cards and 9 were locked to other topics (Fitness, Taco,
  Coffee, Wedding…). Portrait had 5, story 9, landscape 19 (17 slide covers).
- `avoid` excluded the **slug**, not the design — the model just picked the
  base's two variants next. **8 live clicks on one brief → 4 designs**:
  `notes-app-chic`, `notes-app-chic-ink`, `notes-app-chic-aurora`,
  `minimal-quote-post`, `grand-opening`, `grand-opening-ink`,
  `grand-opening-aurora`, `monday-motivation`.
- The pipeline never chose shapes, layout or colours — it only swapped text
  in a pre-made template.

## What it does now

The art director model (`gemini-3.5-flash-lite`, temperature 1.0) designs the
post from scratch: background, shapes, positions, colours, fonts, logo and
every word. Satori draws the result in real fonts.

### New / rewritten

| Path | Role |
|---|---|
| `lib/brand/design-system.ts` | `PALETTE` (the `--mk-*` tokens, guarded by a test against `app/globals.css`) and `CANVAS_DESIGN_RULES` — the design skill: colour rules, type scale, spacing, 8 layout patterns, element vocabulary, logo usage. |
| `lib/brand/creative-design.ts` | Design document model + validator: clamps coordinates/font sizes/opacity, rejects non-palette colours, falls back to a real font, drops invisible shapes, keeps one logo, adds the brand mark (tone chosen by background luminance) when the model omits it. `designToPage()` converts to the Canvix element model. |
| `lib/brand/creative-pipeline.ts` | One prompt: brief + canvas + `BRAND_RULES` + `CANVAS_DESIGN_RULES` + font list + memory + JSON schema. Returns `{ plan: { composition, caption, hashtags }, design, image }`. Failure reasons unchanged (`planning-failed`, `malformed`, `render-failed` keeps the plan). |
| `lib/brand/creative-memory.ts` | Learning store: `brand-creatives/{format}/items` in Firestore (no composite index). Every generation is saved (`brief`, `composition`, `design`, `verdict: null`); `readDesignMemory(format)` returns latest 4 approved, 6 rejected and 8 recent. Best-effort — Firestore failure never blocks a render. |
| `lib/brand/canvix-render.tsx` | `renderPage(page, width, height)` (was `canvixImage(template, …)`), adds an `image` element (the logo mark) and exports `fontFamilies()`. `TextOverrides` removed. |
| `app/api/brand/creative/route.ts` | Reads memory → `buildCreative(ai, brief, format, memory)` → remembers the design → returns `{ id, plan, image }`. `avoid` is gone (memory replaces it). |
| `app/api/brand/creative/feedback/route.ts` | **New.** `POST { format, id, verdict: "approved" \| "rejected" }` → `setDesignVerdict`. |
| `app/(admin)/admin/studio/page.tsx` | Vote buttons ("Looks good" / "Not this"), shows the composition line, no client-side `avoid` state. |

### The design skill (prompt)

- Palette is the marketing `--mk-*` set only (cream paper, white, deep green,
  ink, accent teal, navy sparingly). Flat colour; one gradient max.
- House type trio: Poppins 700 headlines, Inter body, DM Mono uppercase
  eyebrows; one accent family at most.
- 72 px safe margin, 35–45% whitespace, one alignment axis.
- 8 layout playbooks (hero left, centred statement, stat card, split band,
  corner burst, stacked editorial, frame, diagonal) — pick one and vary.
- Element vocabulary: text, rect, ellipse, triangle, star, line, sticker,
  logo. Logo rules: always exactly one, 44–80 px, tone `paper` on dark /
  `brand` or `ink` on light, 72 px margin.
- 52 fonts listed with the weights actually available (bold is dropped by the
  validator when a family has no 700 cut).

### The learning loop

1. Generation is saved to the format's memory with `verdict: null`.
2. The next prompt lists: approved designs (latest one also as full JSON to
   match the level), rejected compositions, and the last 8 recent
   compositions to avoid. "Design another" therefore moves layout across
   reloads and browsers.
3. Vote in the studio sets the verdict; future prompts learn from it.

## Verification

| Check | Result |
|---|---|
| `npx tsc --noEmit` | 0 |
| `npm run lint` | 0 |
| `npm test` | **733 passed / 74 files** |
| `npx next build` | ok; `/api/brand/creative` + `/api/brand/creative/feedback` present |
| Live Gemini smoke — feed, story, landscape | 3/3 rendered PNGs |
| Live variation — 3 feed generations with memory | 3 different layouts (hero-left paper, stacked editorial brand-deep, stat card) |

### Live outputs (OCR'd)

- **feed** — frame layout: paper card on brand-deep. OCR: `CreedaVA |
  BILINGUAL COVERAGE | Never miss another call after hours. | Small teams stop
  losing leads without hiring anyone. … | Real people, not software` +
  ✅ logo present.
- **story** — stacked editorial on paper. OCR: `CreedaVA | 24/7 BILINGUAL
  PHONE COVERAGE | Stop losing calls after hours. | … | Get bilingual
  coverage`.
- **landscape** — hero left. OCR: `CreedaVA | BILINGUAL PHONE COVERAGE | Stop
  losing calls after hours | Real people in Belize answering phones in English
  and Spanish …`.
- **variation 1–3** — OCR confirms three different headlines/eyebrows and the
  `CreedaVA` mark in each.

Not verified: the authenticated route in production (auth + limiter + memory
against real Firestore), and in-browser vote clicks. The route/memory logic is
covered by unit tests with mocked auth/Firestore.

## Also removed

- `lib/brand/canvix/templates/*` (122 templates + variants), `lib/brand/canvix-templates.ts`,
  `lib/brand/canvix/editor-utils.ts` — dead once the picker went.
- Tests: `canvix-templates.test.ts`, old `canvix-render.test.ts` /
  `creative-pipeline.test.ts` (replaced by `creative-design.test.ts`,
  `design-system.test.ts`, `creative-memory.test.ts`, new renderer and pipeline
  tests, feedback route test).

## Deploy

`git push` of `4d2476c` at 00:27Z auto-created `build-2026-12-18-001`
(`source.codebase.hash = 4d2476cd03df423dc1c8aecb59ed60e4df0aed1b`), which
reached `READY`; `rollout-2026-12-18-001` reached `SUCCEEDED` and Cloud Run
traffic is `percent: 100` on `creeda-va-host-build-2026-12-18-001`.

| Target | Result |
|---|---|
| Next.js app | live (auto-rollout), version `1.0.4` |
| Firestore / Storage rules, indexes | not deployed: unchanged; the new `brand-creatives/{format}/items` writes use the Admin SDK, no rule or composite index needed |
| Functions | not deployed: unchanged |

Verified after the rollout: CI `50192488` and CodeQL `50192488382` success;
`SITE_URL=https://creedava.com npm run smoke:prod` passed; `/api/brand/creative`
and `/api/brand/creative/feedback` both answer `401` unauthenticated (live).
Source maps not uploaded — the 2026-12-16 chunk-name mismatch is still open.

## What else could make it better (not built)

1. **Geometric QA / self-review:** after render, check text boxes for overlap or
   off-canvas clipping locally, and retry once. Or send the PNG to a vision
   model for a one-shot critique.
2. **Photos:** the old `creative-photo.ts` (Unsplash) was removed; an `image`
   element with search would add real photography variety.
3. **Iterate on a design:** the response already returns `design`; accept an
   "edit this" instruction and send the JSON back to the model.
4. **Multiple variants per click:** 2–3 concepts, then pick.
5. **Asset library:** service glyphs / logos / stock shapes from the site.

## Pass 2 — photos, layout QA, refinement, two concepts (2026-12-17, v1.0.5)

Items 1 (local half), 2, 3 and 4 from the list above are built. 1 (vision half)
and 5 are not — see the end of this section.

### Photos (Unsplash — same key as the blog)

- `lib/server/unsplash.ts`: new `unsplashPhotoUrl(photoId, width, height)` and
  `findPhoto(query, size, usedUrls)` — orientation-aware (`orientationFor`:
  >1.15 landscape, <0.87 portrait, else squarish), `simplifyQuery` retry,
  tracks the download, skips URLs already in `usedUrls`. Blog functions
  (`findCoverPhoto`, `chooseUnusedPhoto`) untouched; the functions parity test
  still pins the shared strings.
- `lib/brand/creative-design.ts`: new element `{ type: "image", x, y, width,
  height, query, radius, src?, credit? }`. `parseImage` requires a `query`
  (≤80 chars), clamps position/size, radius up to half the short side, rotation
  ±30°; a model-supplied `src` is accepted only if `unsplashPhotoId()` reads a
  real Unsplash id. `parseCredit` accepts only `https://unsplash.com/…` URLs.
- `lib/brand/canvix-render.tsx`: `ImageEl` — border radius, opacity, rotation.
- `lib/brand/creative-photo.ts`: `resolveDesignPhotos(design, usedUrls)` asks
  Unsplash for a box 1.5× the element size, fetches the photo as a data URL
  (8 s timeout, must be `image/*` and ≥ 1000 bytes), reuses `el.src` on a
  refinement, drops the element when the fetch fails, and returns the
  photographer credits. `photosUsedInMemory(memory)` keeps approved and recent
  designs' photos out of the next generation.
- Prompt: new §6 PHOTOGRAPHS in `CANVAS_DESIGN_RULES` — plain-noun queries,
  0–1 photo typical (max 2), ≥ 30 % of the canvas, corner radius 20–40, never
  text on a photo.

### Layout QA + one repair pass

- `lib/brand/creative-qa.ts`: `designIssues(design, width, height)` — text
  under 14 px, text outside the 40 px safe margin (estimated from character
  count × font size), text/photo boxes overlapping by more than 120 px²,
  photos under 80 px.
- `buildCreative` renders the parsed design, and if there are issues, asks
  once more with `buildCorrectionPrompt` (issues listed) and keeps the
  correction only when it has fewer issues.

### Refinement ("Change this design")

- `buildRefinePrompt` sends the previous design JSON (capped at 20 000 chars)
  plus the instruction; prompt says to keep an image element's `src`/`credit`
  as they are. `POST /api/brand/creative` takes `{ brief, format, instruction,
  previous }`; an `instruction` without a `previous` object is a 400.
  `instruction` is capped at 400 chars.

### Two concepts per click

- `app/api/brand/creative/route.ts`: `CONCEPTS = 2`; the loop calls
  `buildCreative` twice (or once with `concepts: 1` in the body, or for a
  refinement), remembers each design, and feeds the first concept's
  `composition` into the second call's memory so the two differ. Response is
  `{ ...firstConcept, concepts: [...] }`; a failure on the second concept still
  returns the first.
- `app/(admin)/admin/studio/page.tsx`: two thumbnail cards to switch between
  concepts; caption, hashtags, vote, download and refine act on the selected
  one; photo credits link to the photographer on Unsplash.
- Cost note: a normal click is now two planning calls + up to two correction
  calls; the studio limit (`checkImageGenerationLimit`, 10/hour) is unchanged.

### Verification (2026-12-17)

| Check | Result |
|---|---|
| `npx tsc --noEmit` | clean |
| `npm run lint` | clean |
| `npm test` | 76 files / 758 tests passed |
| `functions` unsplash parity | 17 passed |
| `npx next build` | succeeded |
| Live Gemini + Unsplash smoke (temp test, deleted) | 1 feed design with a real photo (Petr Macháček, `photo-1553775282-…`) and 1 refinement keeping the same photo |

Still not built: **vision self-review** (built in pass 3 below), and the **asset
library** (site glyphs/logos as shapes).

### Deploy (v1.0.5)

`git push` of `d4fa946` auto-created `build-2026-12-18-003`; `rollout-2026-12-18-003`
reached `SUCCEEDED`, traffic `percent: 100` on
`creeda-va-host-build-2026-12-18-003`. CI `50196061374` and CodeQL `50196060348`
success; `smoke:prod` passed; both studio endpoints answer `401` unauthenticated.
No env, rule, index or function change — the route reuses the existing
`UNSPLASH_ACCESS_KEY` secret.

## Pass 3 — vision self-review, concept-counted budget (2026-12-17, v1.0.6)

The studio now looks at every PNG it produces before returning it, and the image
budget counts design concepts instead of clicks.

### Vision self-review (`lib/brand/creative-vision.ts`)

- `reviewDesign(ai, pngBase64, brief, format, composition)` sends the rendered
  PNG as an inline `image/png` part with a six-point checklist (legibility,
  layout, photo, brand, facts, finish) and asks for
  `{ verdict: "pass" | "fix", issues: [...], fix: "..." }` at temperature 0.2.
- Model: `VISION_MODEL = "gemini-3.5-flash-lite"` — the same cheap model as the
  planner. Measured 2026-12-17 against a live PNG: it describes the post
  correctly from the image, and on a deliberately broken render it flags the
  fault it was built to flag (low-contrast headline, dead space, unreadable
  logo).
- `parseReview` accepts only actionable "fix" verdicts (a "fix" with no concrete
  issue is a pass); issues are capped at 4 × 240 chars.
- Advisory: if the vision call fails, `review` comes back `null` and the design
  still returns — the studio shows "self-review could not run — check it".

### What the pipeline does with a "fix"

`buildCreative` draws, reviews, and when the verdict is "fix":

1. one correction pass (`buildCorrectionPrompt`, same as geometry QA) — the
   prompt now also says to keep an image element's `src`/`credit`;
2. re-resolve photos (the existing photo keeps its URL via `src`), re-render;
3. a second vision review — the correction is kept only when that second look
   passes or has fewer issues. Otherwise the first render stands.

So a normal concept is 1 planning call + 1 vision call; a failed review adds up
to 1 correction + 1 confirming review. `creative-pipeline.test.ts` covers the
flow with a fake AI client (pass, confirmed fix, rejected fix, vision failure).

### Studio

`review` is on each concept (top-level and in `concepts[]`). Under the image the
studio shows "Self-review passed …", "Self-review flagged: …" (in the error
colour) or "The self-review could not run …".

### Budget: counts concepts, 20 / hour

`app/api/ai/rate-limit.ts`: `consumeWindow` takes `units`; `checkImageGenerationLimit(uid, units)`
charges 1 per concept asked for (2 for a fresh click, 1 for a refinement or
`concepts: 1`). `IMAGE_GENERATIONS_PER_HOUR` is 20 (was 10) — the same
ten fresh clicks/hour as before, now with vision review on every concept. The
budget check moved after body validation so invalid requests do not spend it.

### Verification (2026-12-17)

| Check | Result |
|---|---|
| `npx tsc --noEmit` | clean |
| `npm run lint` | clean |
| `npm test` | 78 files / 774 tests passed |
| `npx next build` | succeeded |
| Live vision smoke (temp test, deleted) | 2 concepts reviewed — 1 pass, 1 flagged (missing CTA, omitted 24/7 point); a broken synthetic render flagged for contrast, dead area and logo |

### Deploy (v1.0.6)

`git push` of `5602cbe` auto-created `build-2026-12-18-005`; `rollout-2026-12-18-005`
reached `SUCCEEDED`, traffic `percent: 100` on
`creeda-va-host-build-2026-12-18-005`. CI `50199760342` and CodeQL `50199759886`
success; `smoke:prod` passed; both studio endpoints answer `401` unauthenticated.
No env, rule, index or function change — the vision review reuses
`GEMINI_API_KEY`.

## Pass 4 — single-line text alignment (pill CTA), type scale up a notch (2026-12-18, v1.0.7)

**Trigger:** the team's 2026-12-18 `feed` generations (saved in
`brand-creatives/feed/items`: `nqc0tkrJJqmrbRKWkNE0` brand-deep hero,
`NwAnvEdugzwOEq1v3yHj` cream editorial) came back with the pill CTA label
hugging the pill's left edge — "the words aren't in the pill". The team also
asked for slightly bigger, bolder type.

### Root cause — Satori skips `textAlign` on single-line text

Both design documents were correct: the label box had the pill's x and width
with `align: "center"`. `lib/brand/canvix-render.tsx` passed `textAlign` to
Satori, but Satori only offsets a line by `textAlign` when the text wrapped
into more than one line — its text layout guards the alignment offset with
`if (Z.length > 1)` (`node_modules/next/dist/compiled/@vercel/og/index.node.js`).
A single-line centred or right-aligned box therefore renders flush left:

| Design | Pill box | Label | Text rendered (before) | After the fix |
|---|---|---|---|---|
| `nqc0tkrJJqmrbRKWkNE0` | x 72–512, 440×72, r 36 | "Real people, not software", 22 px, centre | x 77–345 (gaps 5 / 167) | x 156–426 (gaps 84 / 86) |
| `NwAnvEdugzwOEq1v3yHj` | x 72–452, 380×72, r 36 | "Delegate Operations", 24 px, centre | x 105–343 (gaps 33 / 109) | x 143–379 (gaps 71 / 73) |

Before spans are OCR boxes on the delivered PNGs; after spans are `sharp`
pixel spans on the same design documents re-rendered locally (OCR agreed
within a few px).

### Fix (`lib/brand/canvix-render.tsx`)

`TextEl` now sets `alignItems` from `el.align` — `center` → `center`, `right` →
`flex-end`; left keeps the default. Flex alignment moves the one-line text box
inside the element width; `textAlign` still aligns the lines of a wrapped
block. Regression tests added in `__tests__/lib/brand/canvix-render.test.ts`
(pixel spans via `sharp`): a centred single-line pill label and a right-aligned
line must sit within 12 px of centred / flush right, and a wrapped centred
block must stay centred on 540.

### Type scale up a notch (`lib/brand/design-system.ts`, `creative-pipeline.ts`)

Same review: the type was readable but sat at the bottom of its range and the
canvas had room. Ranges moved up ~15 % — deliberately "a little bit":

| Element | Before | After |
|---|---|---|
| Headline | Poppins 700, 64–112 px | 76–120 px, "start near 96 px on a square" |
| Subhead | Inter 400/700, 24–44 px | Inter 700, 32–44 px (own line) |
| Body copy | (same line as subhead) | Inter 400, 28–36 px |
| Eyebrow / label | DM Mono 700, 18–22 px | 20–24 px |
| CTA pill | not specified | Inter 700, 26–30 px; pill 80–96 px tall, radius = height / 2, label centred |

Whitespace guidance 35–45 % → 30–40 %; "round up when borderline"; text-fit
example now 96 px ≈ 17 chars. `HARD_RULES` adds "Follow the §2 type scale; when
a size feels borderline, go bigger and bolder, not smaller." The vision review
(item 1 Legibility) now asks whether pill/button text sits centred with padding
on both sides.

### Also fixed — runbook diagnostic printed the token

`docs/dev/PRODUCTION_RUNBOOK.md` told you to `print(...['tokens']['access_token'])`
— the token value on stdout. It now prints the token's length and whether it
is the `blocked_by_reauth_policy` placeholder. `scripts/upload-sourcemaps.mjs`
prints a one-line hint pointing at the ADC workaround when the upload fails
(a 403 means the CLI login cannot access `creeda-va`).

### Verification (2026-12-18)

| Check | Result |
|---|---|
| `npx tsc --noEmit` | clean |
| `npm run lint` | clean |
| `npm test` | 78 files / 776 tests passed |
| Re-render of both saved designs (temp test, deleted) | pill labels centred — gaps 84/86 and 71/73 |
| `npm run crashlytics:sourcemaps` (1.0.7) | 90/90 paired, 89 maps uploaded, 0 failed |
| Live home chunks vs uploaded 1.0.7 objects | 16 of 17 covered (polyfills `0cz1d0mv5g_q7.js` has no map) |
| `SITE_URL=https://creedava.com npm run smoke:prod` | passed |
| `/api/brand/creative`, `/api/brand/creative/feedback` (POST, unauth) | `401` both |

### Deploy (v1.0.7)

`git push` of `7b50244` auto-created `build-2026-12-18-009`;
`rollout-2026-12-18-009` reached `SUCCEEDED`, traffic `percent: 100` on
`creeda-va-host-build-2026-12-18-009`. CI `50307331818` success; `smoke:prod`
passed; both studio endpoints answer `401`. No env, rule, index or function
change.

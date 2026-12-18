# 2026-12-17 — Image studio rebuilt on the vendored Canvix template library

> **SUPERSEDED the same day** by
> [`SESSION_2026-12-17_STUDIO_AI_DESIGN.md`](SESSION_2026-12-17_STUDIO_AI_DESIGN.md).
> The template picker only reached ~18 distinct feed designs and repeated them
> on live clicks; it was replaced by an AI art director that designs each post
> from scratch. Kept as a record of the measurement.

**Status:** committed `b7ab31d`, App Hosting build `build-2026-12-17-001`
(version `1.0.3`). Deploy verification is recorded at the bottom of this file.

## Why

The studio used a hand-built template set: a few dozen compositions plus an
AI-written layout. The brief was for Canva/Figma-grade variety — "I don't just
want 10-12 templates" — so the studio now draws from the **vendored Canvix
template library** (MIT): 122 base templates and 244 computed variants (Aurora
recolour, Ink font swap) = **366 designs** across **52 font families**. Same
Satori renderer (`next/og` `ImageResponse`), no second app.

Element types the library actually uses: text 3207, rect 717, line 453, ellipse
324, sticker 204, path 159, triangle 24, star 9. `fillGradient` appears on
rect/ellipse (15×). Every social template is single-page; only `v07` (2 pages)
and `v08-decks` (8 pages) have more, and those are decks — page 1 is the cover.

## What changed

**New**

| Path | What it does |
|---|---|
| `lib/brand/canvix/` | Vendored library: `templates/`, `types.ts`, `helpers.ts`, `fields.ts`, `variants.ts`, `index.ts`, `LICENSE`, `README.md`. `editor-utils.ts` trimmed to `GraphicDef` + `GRAPHICS`; `aiProvenance.brief` typed `unknown` (the unvendored import was removed). |
| `lib/brand/canvix-render.tsx` | Satori adapter. Handles text, rect, ellipse, triangle, star, path, line, emoji sticker; `fillGradient`; rotation (origin top-left) and opacity. `canvixFonts()` loads only the families the page uses; `clean()` drops `undefined` (Satori throws on them); shapes drawn as SVG data URLs. |
| `lib/brand/canvix-templates.ts` | Format buckets and text slots. `FORMAT_CATEGORIES`: feed/portrait/story = `social`; landscape = `social` + `presentation`. Candidate counts: **feed 54, portrait 15, story 27, landscape 57**. |
| `scripts/fetch-canvix-fonts.mjs` | Downloads the 52 families from Google Fonts into `public/fonts/canvix/` as TTF (Satori cannot read WOFF2): 85 manifest entries across 82 files + `manifest.json`, ~12 MB. 400 fallback where a family has no 700; Prata italic does not exist upstream (falls back to regular and renders). |

**Rewritten**

- `lib/brand/creative-pipeline.ts` — three steps: pick a template, fill its text
  boxes + caption + hashtags, render page 1. `PLANNER_MODEL =
  gemini-3.5-flash-lite`; temperatures 1.0 (pick) and 0.9 (fill). Failure
  reasons: `planning-failed`, `malformed`, `render-failed` (keeps the plan).
- `lib/brand/creative.ts` — trimmed to formats, limits, `BRAND_RULES`,
  `creativeFilename`. 461 → ~75 lines.
- `app/api/brand/creative/route.ts` — accepts `avoid` (last 8, newest kept),
  returns `{ plan, image }`.
- `app/(admin)/admin/studio/page.tsx` — appends each shown template to a `seen`
  list (max 8) sent as `avoid`; shows the template name under the image;
  `photoDropped` removed.

**Deleted:** `lib/brand/creative-render.tsx` (780 lines), `lib/brand/creative-photo.ts`,
`lib/brand/fonts.ts`, `public/fonts/Roboto-{400,700,900}.ttf`,
`__tests__/lib/brand/creative-photo.test.ts`.

**Also in this release:** footer LinkedIn icon moved beside the logo in the
brand column (`components/layout/footer.tsx`).

**Tests added/rewritten:** `canvix-templates.test.ts` (122/366 counts, font
manifest coverage, 4 buckets, category assertions, ≥10 candidates per format),
`canvix-render.test.ts` (8 real renders to PNG, text override), `creative.test.ts`
(rewritten), `creative-pipeline.test.ts` (prompts, pick + avoid, fill clamp,
hashtags, malformed, end-to-end render), `route.test.ts` (updated shape and
avoid filtering).

## The audit found and fixed four defects

| # | Defect | Fix |
|---|---|---|
| 1 | `templatesForFormat` filtered by size only — portrait pulled in `cafe-menu` / `wedding-invitation`, landscape pulled in 51 presentation covers + 36 thumbnails + 21 print + 3 document (117 candidates) | `FORMAT_CATEGORIES` filters by category per format |
| 2 | `pickTemplate` accepted a slug named by the model even when it was in `avoid` | Avoided templates are removed from the menu before prompting and never matched; `buildPickPrompt` no longer takes `avoid` |
| 3 | Fill prompt never told the model the template's text is sample copy — it could keep `$845,000`, `$12 tacos`, dates | Rule added: never reuse the template's names, numbers, prices, dates or claims unless the brief has them too |
| 4 | Studio sent only the last slug as `avoid` | Accumulates the last 8 |

## Verification

| Check | Result |
|---|---|
| `npx tsc --noEmit` | exit 0 |
| `npm run lint` | exit 0 |
| `npm test` | **726 passed / 71 files** |
| `npx next build` | succeeded; `/api/brand/creative` present |
| Live Gemini smoke, 4 formats | 4/4 rendered a PNG (see below) |

### Live smoke — real Gemini, real render, OCR'd

Brief: *"Book a free 15-minute call with a Belize virtual assistant before
Friday — limited onboarding slots this month."*

| Format | Template picked | Size | OCR of the PNG |
|---|---|---|---|
| feed | `no-excuses-bootcamp` — Fitness Bootcamp | 1080×1080 | `FREE` / `15-MIN` (OCR read 19-MIN) / `Book before Friday …` (low-contrast run on the volt shape) |
| portrait | `quote-post-bold` — Bold Quote Post | 1080×1350 | `Book Now` / `Belize VA` / `@creedava` |
| story | `ends-tonight-story` — Flash Sale Story | 1080×1920 | `BELIZE VAS` / `BOOK BY FRIDAY` / `LIMITED ONBOARDING SLOTS THIS MONTH` / `CLAIM YOUR FREE CALL TODAY` |
| landscape | `webinar-announce` — Webinar Announcement | 1200×630 | `BELIZE VIRTUAL ASSISTANTS` / `Book a Free 15-Min Call` / `Connect with real bilingual professionals before Friday…` / `BOOK MY CALL` / `ENGLISH & SPANISH SUPPORT` |

Captions and hashtags came back clean for all four (no invented numbers, no
contact details).

## Finding — the template's decoration stays with the template (should-fix)

**Severity: should-fix. Not fixed in this release — needs a decision.**

The feed smoke picked `no-excuses-bootcamp` (a fitness bootcamp design) for a
virtual-assistant brief. The copy is fine (`FREE` / `15-MIN` / `Book before
Friday…`), but the template's **💪 emoji sticker** is not a text slot and stays.
Measured in the rendered PNG: the sticker box (`x 700, y 180, 220×220`) holds
12,851 pixels of `rgb(255,220,93)` — the Twemoji skin tone. The pick prompt
gives the model only the slug and the display name, so it saw "Fitness Bootcamp"
and chose it for the punchy composition anyway.

Proposed fix (one line in `buildPickPrompt`): tell the model a template's
decorations are fixed, and that names mentioning a topic (Fitness, Taco, Real
Estate, Wedding…) mean the design was drawn for that topic. Alternatively
remove/override topic-locked stickers. Not applied — because it changes what
the art director is allowed to pick, and that is the user's call.

## Known limits (nice-to-have, not blocking)

- **Landscape is the thinnest bucket**: 57 candidates, but 51 are presentation
  covers — Canvix has only two 16:9 social designs (`webinar-announce`,
  `webinar-announcement`, + variants = 6). A LinkedIn-banner size (1584×396)
  would help.
- **Page 1 only**: carousels are not supported; decks render their cover.
- **Emoji stickers (204) come from the Twemoji CDN** via Satori's
  `emoji: "twemoji"` (`cdn.jsdelivr.net`, verified HTTP 200 from this machine;
  App Hosting egress not verified).
- **`public/fonts/canvix/` is ~12 MB of TTF served publicly** — required,
  because Satori reads from `process.cwd()/public` at render time. Buffers are
  cached per process.
- **Aurora variants do not recolour `fillGradient`** (upstream Canvix quirk,
  3 templates).
- **Real generation was not exercised through the authenticated route** — the
  smoke called `buildCreative` directly with the same `GoogleGenAI` client the
  route builds. The route's auth, limiter, and `avoid` plumbing are covered by
  unit tests only.

## Deploy

`git push` of `b7ab31d` at 23:34Z auto-created `build-2026-12-17-001`
(`source.codebase.hash = b7ab31d32f24c99e2540792652d7289d0a1198e2`), which reached
`DEPLOYING` → `rollout-2026-12-17-001` `SUCCEEDED`; Cloud Run traffic is
`percent: 100` on `creeda-va-host-build-2026-12-17-001`.

| Target | Result |
|---|---|
| Next.js app | live (auto-rollout), version `1.0.3` |
| Firestore / Storage rules, indexes | not deployed: unchanged |
| Functions | not deployed: unchanged |

Verified after the rollout:

- CI run `50184266673` and CodeQL `50184264335` — success
- `SITE_URL=https://creedava.com npm run smoke:prod` → passed (`/`,
  `/robots.txt`, `/llms.txt`, `/sitemap.xml`, `/manifest.webmanifest` 200;
  `/api/session` 401 expected)
- Source maps: **not uploaded** — the 2026-12-16 known issue (the map build's
  chunk names differ from the deployed build's) is still open, so an upload
  would add another mismatched set.

Two operational notes for the next deploy:

- The `builds` list is paginated **oldest first** just like `rollouts`:
  `builds?pageSize=200` returns November builds. Follow `nextPageToken` to the
  end before concluding a push did not build.
- The active gcloud account `info@guianegocios.net` is denied on the
  `creeda-va` project (`run.services.get` and `firebaseapphosting.builds.list`
  both 403). `gcloud --account=john@creedava.com` has access.

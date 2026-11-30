# Blog & organic content audit — measured 2026-11-29

Search Console performance read for `sc-domain:creedava.com` over 90 days
(2026-09-01 → 2026-11-29), followed by a code and data review of how page metadata is
produced.

## Headline

**The site has no non-brand organic visibility at all.** Every query that earned an
impression is a misspelling of the brand name. Content depth is not the first problem —
discovery is.

| Metric | Value |
|---|---|
| Total clicks | **19** |
| Total impressions | **549** |
| Average CTR | **3.5 %** |
| Average position | **6.8** |

Position 6.8 is **page one**. Ranking is not the blocker; nobody is searching for the
service and finding the site.

## Every ranking query is a brand typo

The complete top-query list, verbatim:

| Query | Clicks | Impressions | Position |
|---|---|---|---|
| `cre va` | 1 | 185 | 6.0 |
| `creeda0` | 0 | 179 | 6.2 |
| `credvaya` | 0 | 80 | 3.9 |
| `crieda` | 0 | 80 | 10.5 |
| `creventa` | 0 | 40 | 8.2 |
| `creladavil` | 0 | 30 | 3.0 |
| `credeva` | 0 | 30 | 5.0 |
| `coredevai.com` | 0 | 30 | 19.3 |
| `crevada` | 0 | 30 | 76.7 |
| `creyda` | 0 | 20 | 5.0 |
| *(+ 10 more, all brand variants)* | 0 | ≤10 each | — |

Not one query contains a service term: no "virtual assistant", no "bilingual", no
"Belize", no "hire". **All 549 impressions are brand-typo traffic**, and 19 clicks came
from people who already knew the name and misspelled it.

This is the single most important fact in the audit, and it reframes everything else: no
amount of on-page tuning fixes an absence of demand capture. The site needs pages that
answer what buyers actually search for.

## The two blog posts earn nothing

Neither post appears in the Pages report at all:

| Page | Clicks | Impressions |
|---|---|---|
| `/` | 14 | 318 |
| `/about` | 4 | 306 |
| `/services` | 0 | **113** |
| `/join` | 1 | 80 |
| `/forum` | 1 | 53 |
| `/news` | 0 | 43 |
| `/privacy` | 0 | 30 |
| `/news/creedava-right-choice` | — | **0** |
| `/news/boost-growth-…-dashboard` | — | **0** |

Both posts are indexed and in the sitemap, but produce **zero impressions**. Their real
length was measured, and the "~789 words" figure quoted earlier in this workspace was
wrong:

| Post | Words | `<h2>` | `<h3>` | Internal links | Lists | Images | External citations |
|---|---|---|---|---|---|---|---|
| `creedava-right-choice` | **1422** | 12 | 0 | 7 | 4 | 4 | **0** |
| `boost-growth-…-dashboard` | **1993** | 12 | 3 | 7 | 6 | 4 | **0** |

So the posts are long enough, well-structured, and internally linked. **Length was never
the problem.** The only genuine content gap is **zero external citations** — the 4
"external links" on each page are share buttons, not references. With 32 total backlinks
(26 of them LinkedIn) and no citations, there is no authority signal either.

## Real defect: page titles are keyword-free on 10 of 12 pages

Measured live:

| Path | Live title | Verdict |
|---|---|---|
| `/` | `Virtual Assistant Services \| CreedaVA` | ✅ the only keyword-bearing title — and it takes 14 of 19 clicks |
| `/about` | `About \| CreedaVA` | ❌ |
| `/services` | `Services \| CreedaVA` | ❌ money page |
| `/pricing` | `Pricing \| CreedaVA` | ❌ |
| `/contact` | `Contact \| CreedaVA` | ❌ |
| `/faq` | `FAQ \| CreedaVA` | ❌ |
| `/news` | `News \| CreedaVA` | ❌ |
| `/join` | `Join \| CreedaVA` | ❌ |
| `/forum` | `Forum \| CreedaVA` | ❌ |
| `/terms` | `Terms of Service \| CreedaVA` | acceptable |
| `/privacy` | `Privacy Policy \| CreedaVA` | acceptable |

The correlation is hard to ignore: the one title containing a service keyword is the one
page that converts impressions into clicks.

### Why the titles are weak — it is data, not code

`getPageSEO()` (`lib/firebase/seo.ts`) reads a Firestore `page-seo` document per route and
only falls back to the page's hand-written `metadata()`. The stored titles are worse than
the fallbacks they override:

| Path | Code default (unused) | Firestore (wins) |
|---|---|---|
| `/services` | `Virtual Assistant Services` | `CreedaVA — Services` |
| `/news` | `News & Insights` | `CreedaVA — News` |
| `/forum` | `Community Forum` | `CreedaVA — Forum` |

`stripBrandDuplication()` (`lib/utils/page-title.ts`) then removes the brand so the root
layout's `title.template` can append `| CreedaVA`. Net effect: every keyword in the code
defaults is discarded and the SERP shows a bare section name.

## Dormant defect: 9 of 11 stored descriptions are crawler garbage

Eight descriptions in `page-seo` are the SEO agent's scraped navigation text:

```
"Skip to main contentCreedaVAHomeServicesPricingAboutNewsContactESSign InGet StartedESCreedaVAProfessional virtual assistant services that help busines…"
```

**This is not live.** `isUsableMetaValue()` (`lib/utils/meta-guard.ts`) correctly rejects
both known corruption shapes (`skip to (main )?content`, concatenated nav labels,
`"@context"`, trailing `...`), so `getPageSEO()` falls back to the good hand-written
description. Verified page by page — no live `<meta name="description">` contains scraped
nav text.

It is still a **landmine**: the junk sits in the collection the admin Metadata editor
writes to, it will leak again if the guard is ever relaxed, and it makes the editor show
garbage for 9 of 11 rows. Cleared in this pass.

The guard itself is sound and well documented — this audit does not change it.

## Not a defect, checked and dismissed

- **`/join?rwg_token=…` appears twice in the Pages report.** These are parameterised
  duplicates of `/join`. Verified they carry a correct
  `<link rel="canonical" href="https://creedava.com/join"/>`, so Google will consolidate
  them. Nothing to fix.
- **`/pricing` and `/contact` not indexed.** Covered by
  `docs/dev/GSC_AUDIT_2026-11-29.md`; indexing was requested 2026-11-29.
- **Post length.** Disproved above — 1422 and 1993 words.
- **Duplicate `<h1>`.** Exactly one `<h1>` per page, including the posts.

## Fixes applied — 2026-11-29

Data-only (Firestore `page-seo`), so no deploy was needed.

### 1. Cleared all 9 polluted descriptions

Set `description` to an empty string, which makes `nonEmpty()` fall through to the
page's own good `metadata()` description. Live output is unchanged — the guard was
already doing this at render time — but the stored junk and the 9-row mess in the admin
editor are gone.

Affected: `/`, `/about`, `/services`, `/pricing`, `/contact`, `/faq`, `/join`, `/privacy`,
`/terms`. Untouched because already clean: `/news`, `/forum`.

### 2. Replaced keyword-free titles

Stored without the brand, because the template appends it. Each keeps the final title
under ~50 characters so the SERP does not truncate.

| Path | Old live | New live |
|---|---|---|
| `/services` | `Services \| CreedaVA` | `Bilingual Virtual Assistant Services \| CreedaVA` |
| `/about` | `About \| CreedaVA` | `Belize Virtual Assistant Agency \| CreedaVA` |
| `/pricing` | `Pricing \| CreedaVA` | `Virtual Assistant Pricing & Plans \| CreedaVA` |
| `/contact` | `Contact \| CreedaVA` | `Contact Our Virtual Assistant Team \| CreedaVA` |
| `/faq` | `FAQ \| CreedaVA` | `Virtual Assistant FAQ \| CreedaVA` |
| `/join` | `Join \| CreedaVA` | `Book a Free Consultation \| CreedaVA` |
| `/news` | `News \| CreedaVA` | `News & Insights \| CreedaVA` |
| `/forum` | `Forum \| CreedaVA` | `Community Forum \| CreedaVA` |
| `/` | `Virtual Assistant Services \| CreedaVA` | unchanged — already correct |

`/join` is a consultation-booking page (`<h1>Book a Free Consultation</h1>`), not a jobs
page, so its title now says what it does.

### Verified live after the change — all 11 titles

```
/          Virtual Assistant Services | CreedaVA
/about     Belize Virtual Assistant Agency | CreedaVA
/services  Bilingual Virtual Assistant Services | CreedaVA
/pricing   Virtual Assistant Pricing & Plans | CreedaVA
/contact   Contact Our Virtual Assistant Team | CreedaVA
/faq       Virtual Assistant FAQ | CreedaVA
/news      News & Insights | CreedaVA
/join      Book a Free Consultation | CreedaVA
/forum     Community Forum | CreedaVA
/terms     Terms of Service | CreedaVA
/privacy   Privacy Policy | CreedaVA
```

Re-reading Firestore afterwards: **0 polluted descriptions remain**, and every `title`
holds the new value.

### Why the change was not instant — two caches, not one

Worth knowing before diagnosing a "failed" metadata change:

1. `getPageSEO` is wrapped in `unstable_cache(..., { revalidate: 60 })`. A Firestore write
   takes up to **60 s** to be picked up.
2. Every marketing page also declares `export const revalidate`, which makes it ISR:
   **3600 s** for `/about`, `/services`, `/pricing`, `/contact`, `/faq`, `/join`,
   `/terms`, `/privacy`; **300 s** for `/news` and `/forum`.

ISR serves the **stale** page on the first request and regenerates in the background, so
the first fetch after a change still shows the old title and the next one shows the new
one. `/about` needed exactly two requests. Do not redeploy because the first `curl`
looked unchanged.

## What this audit does NOT fix

Titles and descriptions move CTR for pages Google already shows. They cannot manufacture
impressions for queries the site has no page for. With **zero** non-brand queries in 90
days, the binding constraint is **topical coverage**: there is no page targeting
"hire a virtual assistant", "virtual assistant cost", "bilingual virtual assistant", or
"virtual assistant for real estate", and no page earns an external citation.

Honest expectation: these fixes are worth a small CTR lift on the ~550 existing brand
impressions, not a step change in traffic. A step change needs new pages built against
real search demand plus links, which is a content programme, not a patch.

## Suggested next steps — not started

1. **Target the demand that exists.** Build pages for the phrases buyers actually type.
   The `/services` page already has sector sections (agencies & marketing, small
   business) that deserve their own indexable URLs rather than one long page.
2. **Add real citations** to the two existing posts. Every claim about hours saved or cost
   should link to SBA, BLS or similar — already linked from `/services`, so the pattern
   exists.
3. **Confirm the new titles after deploy.** The `page-seo` values are cached through
   `unstable_cache`, so allow for revalidation before assuming a change failed.
4. **Re-measure in 30 days** and compare impressions per query, not clicks. Clicks at
   n=19 are noise.

## Sector page 1 of 6 built — `/services/real-estate`

Step 1 above is now started. The real-estate sector blurb was promoted from an anchor on
`/services` to its own indexable URL, chosen first because the existing copy already named
concrete work (listings, leads, transactions) so no capability had to be invented.

| File | Purpose |
|---|---|
| `app/(marketing)/services/real-estate/page.tsx` | Route, `generateMetadata`, JSON-LD |
| `app/(marketing)/services/real-estate/real-estate-content.tsx` | Server-rendered sections, no client JS |
| `lib/i18n/en.ts` → `realEstate` | English copy (~700 words visible) |
| `lib/i18n/es.ts` → `realEstate` | Spanish mirror, not placeholder |
| `app/sitemap.ts` | New entry, priority `0.8`, `monthly` |

Content structure: hero → three work areas (listings / leads / documents) → how the week
runs → what every engagement includes → five-item FAQ → closing CTA to `/join`.

### Verified locally before commit

Built with `npm run build` and served with `next start`, then measured on the rendered
HTML:

| Check | Result |
|---|---|
| HTTP | `200` |
| `<title>` | `Virtual Assistant for Real Estate \| CreedaVA` |
| Canonical | `https://creedava.com/services/real-estate` |
| `<h1>` count | **1** |
| `<h2>` | 8 (6 page sections + 2 in chrome) |
| `<h3>` | 7 |
| FAQ `<details>` | **5** |
| JSON-LD | `FAQPage` (5 `Question`) · `Service` · `BreadcrumbList` (3) · `WebPage` |
| Spanish (`Cookie: creedava-lang=es`) | `<h1>` renders *"Tus propiedades avanzan más rápido"*, Spanish FAQ present |
| `tsc --noEmit` | clean |
| `eslint` | clean |
| `npm test` | **615/615 passing**, 54 files |

### Deliberate decisions worth keeping

- **`<details>` for the FAQ, not a client accordion.** Works before hydration and keeps
  answers in the DOM for crawlers — which is the whole point of the page. The route ships
  no client JS.
- **`FAQPage` markup emitted in `page.tsx`, not via `AICitationReadiness showSection`.**
  This page already renders the questions visibly, and Google requires FAQ markup to be
  backed by visible content on the same URL. `showSection` would have rendered a second,
  differently styled FAQ block below the first.
- **Section tone is `deep`, not `brand`.** `MarketingTone` is
  `"paper" | "white" | "deep" | "navy" | "tint"` — `brand` does not exist.
- **Licensing boundary is stated, not implied.** FAQ 1 says plainly that assistants are not
  licensed agents and that advice, negotiation and licensing stay with the agent. This is a
  regulated buyer; implying otherwise would be a misrepresentation.
- **Citation sources limited to the two `.gov` URLs already used by `/services`.** No new
  external URL was introduced without being checked.

### Known limitation

Metadata stays English under a Spanish cookie, because every marketing page serves EN and
ES from one URL and only the English URL is crawlable (`lib/firebase/seo.ts` documents
this). The **body** localises; the `<title>` and description do not. That is the site-wide
pattern, not new to this page — changing it means language-specific URLs, which is a
larger decision.

### Honest expectation

This creates one indexable URL for a phrase nobody on the site targeted. It cannot be
predicted to rank; sector pages of this size typically need 4–8 weeks and at least a few
internal links pointing at them before they move. The next leverage is **internal links
from `/services` and the two blog posts to this page**, which do not exist yet — the
sector card on `/services` still anchors nowhere.

## Internal links wired — same day

The gap above is closed. `SECTOR_PAGES` in `lib/constants/services.ts` maps an
`IndustryId` to its own route:

```ts
export const SECTOR_PAGES: Partial<Record<IndustryId, string>> = {
  "real-estate": "/services/real-estate",
};
```

`IndustryCard` (`components/marketing/industries-section.tsx`) reads it twice: the card
heading becomes a `<Link>` when an entry exists, and a **"Sector guide"** row is prepended
to the card's link list. Sectors without a page render exactly as before — plain heading,
no extra row.

Deliberately a **partial map**, not a second copy of the sector list: adding
`agencies: "/services/agencies"` plus the route is the entire change for the next sector.

### Verified on the rendered page

| Check | Result |
|---|---|
| `href="/services/real-estate"` on `/services` (EN) | **2** — heading + "Sector guide" |
| Heading anchor text | `Real estate` |
| Any *other* `/services/<sector>` link | none — correct, only one page exists |
| Spanish (`creedava-lang=es`) | label `Guía del sector` ×2, heading `Bienes raíces` |
| `sitemap.xml` | contains `https://creedava.com/services/real-estate` |
| `tsc` / `eslint` | clean |
| `npm test` | **620/620**, 54 files (was 615) |
| `npm run build` | compiled, both routes registered |

### Tests added, and proven not vacuous

Three assertions in `__tests__/lib/constants/services.test.ts`:

1. Every `SECTOR_PAGES` path appears in `sitemap.xml` (Admin SDK mocked to unavailable so
   `sitemap()` takes its static branch instead of hanging on a real Firestore read).
2. Every `SECTOR_PAGES` key is a real `IndustryId` — a renamed sector cannot leave a dead
   key behind.
3. `es.realEstate` and `en.realEstate` have identical key shapes, and both locales define
   `sectorGuideLabel`.

Test 1 was **verified to fail** by temporarily deleting the sitemap entry (1 failed, 13
passed), then restored (14 passed). A test that cannot fail proves nothing.

### Measurement note

Running `next start` locally logs
`[sitemap] dynamic content query failed: invalid_rapt`, then serves the static pages. That
is the documented fallback in `app/sitemap.ts` behaving correctly: the local ADC session
needs re-authentication, and the sitemap must never 500 because Firestore was unreachable.
Production reads with the runtime service account and includes blog, landing and forum
posts — which is why the live sitemap had 14 URLs while the local one had 12.

## Measurement notes

- The Search Console API returns **403 `ACCESS_TOKEN_SCOPE_INSUFFICIENT`** for a
  `gcloud auth print-access-token` token: it carries `cloud-platform`, not
  `webmasters.readonly`. The queries had to be read from the UI's Queries tab instead.
  Firestore reads work fine with the same token.
- `page-seo` is the real source of truth for titles and descriptions. Reading the page
  component tells you what *would* render if the Firestore document were missing.

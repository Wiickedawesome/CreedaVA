# Structured Data Audit — creedava.com

**Date:** 2026-11-29
**Scope:** Every `application/ld+json` block on 12 public routes, all 8 generators in `lib/utils/structured-data.ts`
**Method:** Fetched each live route and parsed the actual emitted JSON; cross-referenced every generator against its call sites
**Status:** **All findings resolved 2026-11-29** — F1–F6 applied and verified on a production build; F7 was a false finding (see the correction in its section).

> **Sections below are the original audit, left as written** so the findings stay auditable.
> Applied-state and evidence live in [Resolution](#resolution--applied-2026-11-29).

---

## Resolution — applied 2026-11-29

All changes are in one commit. Verified against `npm run build` + `next start`, by parsing the
emitted JSON-LD on the served pages (not by reading source).

| # | Finding | Applied | Measured after |
|---|---|---|---|
| F1 | `forumPostingJsonLd` dead | Called from `app/(marketing)/forum/[id]/page.tsx` | Page-level test proves `DiscussionForumPosting` is emitted with the thread's own id/title/author/reply count; no `datePublished` when the document has none; nothing emitted when the thread cannot load |
| F2 | `contactPageJsonLd` dead | Called from `app/(marketing)/contact/page.tsx` | `/contact` JSON-LD blocks: `Organization`, **`ContactPage`**, `WebPage` |
| F3 | `info@creedava.com` is not a mailbox | Replaced with `contact@creedava.com`, sourced from `DEFAULT_SENDER_ADDRESS` | `grep -c 'info@creedava.com'` over every fetched page → **0** |
| F4 | Organization emitted 3× with no `@id` | One canonical exported `ORGANIZATION` + `ORGANIZATION_ID`; every other generator now emits `{"@id": …}` | Organization nodes per page: `/` 3→**1**, `/services` 3→**1**, `/pricing` 3→**1**, `/news` 2→**1**. `/contact` legitimately carries a second node because its `mainEntity` shares the `@id` |
| F5 | `logo` is SVG-only | Points at `${SITE}/apple-icon` (180×180 PNG) | Rendered `logo` is `https://creedava.com/apple-icon` on every page |
| F6 | `potentialAction` advertises a search that does not exist | Deleted, with the reason recorded in the generator | `SearchAction` occurrences across all fetched pages: **0** |

A regression guard was added to `__tests__/lib/utils/structured-data.test.ts`: every generator
that names the company must emit `{"@id": ORGANIZATION_ID}`, so a future edit cannot quietly
re-introduce a fourth inline copy.

**Suite:** 628 passed / 55 files (was 620 / 54). `tsc --noEmit` and `eslint` clean.

---

## Live inventory — measured, not inferred

| Route | Blocks | Types emitted |
|---|---|---|
| `/` | 4 | Organization, WebSite(+SearchAction), FAQPage(4 Q), WebPage |
| `/about` | 2 | Organization, WebPage |
| `/services` | 3 | Organization, Service, WebPage |
| `/services/real-estate` | 5 | Organization, Service, BreadcrumbList(3), FAQPage(5 Q), WebPage |
| `/pricing` | 4 | Organization, Service, BreadcrumbList(2), WebPage |
| `/contact` | 2 | Organization, WebPage |
| `/faq` | 2 | Organization, FAQPage |
| `/news` | 2 | Organization, WebPage |
| `/news/[slug]` | 2 | Organization, BlogPosting |
| `/join` | 2 | Organization, WebPage |
| `/forum` | 2 | Organization, WebPage |
| `/forum/[id]` | 1 | **Organization only** |
| `/terms`, `/privacy` | 2 each | Organization, WebPage |

Every block parsed as valid JSON. **Zero syntax errors, zero broken `@context`.**

---

## Findings

### F1 — MEDIUM: `forumPostingJsonLd` is dead code

`lib/utils/structured-data.ts:176` defines a complete `DiscussionForumPosting` generator —
headline, author, datePublished, text, `InteractionCounter` for reply count. **It is called
from nowhere.**

```
grep forumPostingJsonLd  →  only its own definition
```

Measured on a live thread (`/forum/tPYg3AO5YiyhSeALm2t0`): **1 block, `Organization` only.**
`DiscussionForumPosting` does not appear anywhere in the HTML.

Consequence: forum threads have no page-level entity. Google and AI crawlers see a page of
text attributed to no discussion. The visible thread even carries a real reply count and
author (`Posted by John Chuc · 287d ago`), which is exactly what the generator was built to
express.

**Fix:** call `forumPostingJsonLd()` in the thread route with the fields the page already has.
Low risk — the generator exists and is typed.

### F2 — MEDIUM: `contactPageJsonLd` is dead code

`lib/utils/structured-data.ts:202` defines a `ContactPage` generator. **Zero call sites.**

Measured on `/contact`: `Organization` + `WebPage`. No `ContactPage`.

`/contact` is the conversion destination — the booking CTA, the phone number, the form — and
it is described to crawlers as a generic `WebPage` that any page could be. `ContactPage` is
the type that says "this is where you contact this business".

### F3 — MEDIUM: the dead `contactPageJsonLd` publishes a mailbox that does not exist

`lib/utils/structured-data.ts:215`:

```ts
email: "info@creedava.com",
```

**`info@creedava.com` is not a Workspace group.** The Admin console Groups list contains
exactly: `admins@`, `billing@`, `contact@`, `feedback@`, `join@`, `legal@`, `privacy@`,
`sales@` — plus `gcp-*` role groups. No `info@`. A grep of the Groups page returns 0 hits.

Where `info@` *does* appear:
- `integrations/email` → `aliases` (an app-level allow-list, not a deliverable mailbox)
- two admin UI dropdowns (`admin/customers`, `admin/marketing/campaigns`)

So the address is selectable in the dashboard but **not known to receive mail**. Dead code
today, so nothing leaks. But wiring up F2 as-is would publish a contact address that bounces
— worse than publishing none.

**Fix F3 before F2.** Use `contact@creedava.com` (a real group, and already
`DEFAULT_SENDER_ADDRESS`).

### F4 — LOW/MEDIUM: Organization is emitted three times per page with no `@id`

Measured `Organization` node count: `/` = 3, `/services` = 3, `/pricing` = 3,
`/services/real-estate` = 3, `/about` = 2.

They are not references — each is a **full inline copy** (name, alternateName, url, logo,
telephone, contactType, availableLanguage), repeated as `WebSite.publisher`,
`Service.provider`, `WebPage.publisher`, and `BlogPosting.author`/`publisher`.

There is exactly one `@id` in the entire file, and it is on `mainEntityOfPage`, not on the
Organization. So each page asserts "this company" three separate times without saying the
three are the same company. Entity resolution then has to guess.

**Standard fix:** give the Organization `"@id": "https://creedava.com/#organization"`, and
replace the inline copies with `{ "@id": "https://creedava.com/#organization" }`. One node,
referenced. This also shrinks every page's markup.

### F5 — LOW: `logo` is SVG-only, and a suitable raster already exists

`lib/utils/structured-data.ts:28` → `logo: "https://creedava.com/icon.svg"`.

Measured: `/icon.svg` returns 200, `image/svg+xml`, 6840 bytes, 458.8 × 458.8. Valid and
square, but Google's logo handling prefers a raster.

`/apple-icon` already returns **200, `image/png`, 180 × 180, 3231 bytes** — a real raster
above Google's 112 × 112 floor. (Note the URL has no extension: `/apple-icon.png` is a 404.)

**Fix:** point `logo` at the PNG, or emit an `ImageObject` with explicit width/height so the
crawler does not have to fetch the file to learn its size.

### F6 — LOW: `WebSite.potentialAction` advertises a search that does not exist

`websiteJsonLd()` declares:

```json
"target": "https://creedava.com/forum?q={search_term_string}"
```

Verified there is **no search behind that URL**:
- zero `searchParams` / `useSearchParams` / `URLSearchParams` / `location.search` reads
  anywhere under `app/(marketing)/forum`
- `/forum?q=test` returns 200 with the full unfiltered thread list
- the `/forum` UI has no search input (only title and content inputs for posting)

Google also retired the sitelinks searchbox rich result in November 2024, so this no longer
earns anything even when it works.

**Fix:** delete `potentialAction`. It is a claim the site cannot honour.

### F7 — ❌ FALSE FINDING: the main `/services` Service node has no `url`

> **Retracted 2026-11-29.** This finding was wrong. `serviceJsonLd` already defaults
> `url: opts.url ?? `${SITE}/services``, so `/services` — the route that omits `url` — is
> precisely the route where the default produces the correct value. Verified by parsing the
> live `/services` page: the Service node carries `"url": "https://creedava.com/services"`.
> Nothing was changed. The audit read the call site and not the generator's default parameter.

`/pricing` and `/services/real-estate` both call `serviceJsonLd({… url })`. `/services` calls
it **without** `url`, so the Service entity on the primary services page has no address — it
cannot be linked to, cited, or distinguished from the two sector-level Service nodes.

---

## Verified correct — do not "fix" these

| Item | Evidence |
|---|---|
| **No FAQ markup without visible FAQ** | `/about`, `/services`, `/pricing`, `/contact` emit **no** `FAQPage`. Only `/`, `/faq`, `/services/real-estate` do, and all three render real FAQ content on the page. `AICitationReadiness` defaults `showSection: false`, which emits only `webPageJsonLd`. The earlier guard held. |
| **BlogPosting `image` is real and large enough** | Resolves to `images.unsplash.com/photo-1553877522-…?w=1200&h=675` — ≥1200 px wide, as Google requires for Article. Not the SVG fallback. |
| **BlogPosting dates present** | `datePublished 2026-03-18`, `dateModified 2026-11-29`. |
| **BreadcrumbList shapes** | `/pricing` 2 levels, `/services/real-estate` 3 levels, both with `position` and absolute `item` URLs. |
| **All JSON parses** | 12 routes, every block parsed. No `PARSE_ERR`. |
| **`article`/`h1` discipline** | 1 `<h1>` per page; the sector page has 8 `<h2>` and 5 `<details>`. |

---

## What this audit did NOT verify

- **Rich Results Test / Schema Validator were not run.** Validation here is JSON-well-formedness
  plus my reading of the shapes against schema.org requirements — not Google's validator.
- **No Googlebot crawl after any change.** Effect on rich results is unmeasured by definition.
- **Search Console "Enhancements" reports were not read.** The Overview showed the panel but the
  table was not captured, so any existing enhancement errors are unknown.
- **`/satisfaction/[token]` was not fetched** — it needs a real token, and the token is the
  bearer credential.

---

## Recommended order

All items the audit recommended were applied on 2026-11-29. The original approval notes are
kept so the reasoning stays visible.

| # | Action | Approval | State |
|---|---|---|---|
| 1 | Fix `info@` → `contact@` in `contactPageJsonLd` (**before** wiring it up) | No — dead-code correctness | ✅ done |
| 2 | Wire `forumPostingJsonLd` into `/forum/[id]` (F1) | Yes — page change | ✅ done |
| 3 | Wire `contactPageJsonLd` into `/contact` (F2) | Yes — page change | ✅ done |
| 4 | Add `@id` to Organization, replace inline copies with references (F4) | Yes — touches every page | ✅ done |
| 5 | Point `logo` at the 180×180 PNG (F5) | Yes | ✅ done |
| 6 | Delete `potentialAction` (F6) | Yes | ✅ done |
| 7 | Add `url` to the `/services` Service node (F7) | Yes | ❌ not needed — already present |

---

## Net assessment

The markup is **valid and honest**. Nothing claims content that is not on the page, which is
the failure mode that actually gets manual actions. The FAQ retirement was handled correctly.

The substance is thinner than the block count suggests: three of the four "extra" types
(`WebSite`, `Service`, `BlogPosting`) only appear on one or two routes, two generators are
written but never called, and the company entity is repeated three times per page instead of
being declared once and referenced. That is a **wiring gap, not a design error** — the
generators already exist and are typed; nothing has to be invented.

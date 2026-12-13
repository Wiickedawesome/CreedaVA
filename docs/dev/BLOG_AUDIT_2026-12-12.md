# Blog audit — 2026-12-12 (manual, every post read)

Everything below was read directly out of the `blog` collection and the live site,
not inferred from code or scripts. 8 documents exist. Bodies are on disk in
`/tmp/blogaudit/*.html` for this session.

This audit exists because the previous pass changed the **generator** and called
the blog fixed while all 8 existing posts still failed the standard. That was
wrong, and the divergence it created is finding A.

---

## A. There are three incompatible generations of post

The blog is not one product. It is three, produced by three code paths that
disagree with each other.

| Generation | Posts | Citations | FAQ block | `source` | `author` |
|---|---|---|---|---|---|
| 1. Hand-written | `creedava-right-choice`, `boost-growth-integrate-bi-...` | **none** | **4** | — | CreedaVA Team |
| 2. Admin AI (Nov 30–Dec 1) | `true-cost-diy-admin-...`, `stop-being-busy-...`, `january-reset-...`, `human-va-vs-ai-...`, `bilingual-real-time-...` | `[1] [2] [3]` text + `references` stored | **none** | — | **null** |
| 3. SEO agent | `ready-to-grow-contact-...` (published) | **none at all** | 5 | `seo-agent` | CreedaVA Team |

Generation 3's `references` field is absent — see finding B for why.

---

## B. The SEO agent *cannot* cite. It is not a model failure.

`functions/src/seo/content-writer.ts` contains **no occurrence of the word
`references`**. Its JSON schema asks for exactly:

```
title, excerpt, content, tags, metaDescription
```

But `BLOG_BODY_RULES_2026`, which that same prompt injects, says:

> "Return the matching entries in the `references` array, in the order the
> markers first appear"

So the agent is instructed to return a field its output schema does not have.
Every post the agent writes is therefore source-less by construction. The admin
path asks for `references` and gets them; the agent path cannot.

**This is the root cause of the owner's observation that new posts look
different from old ones.**

---

## C. Citations are dead text in all 8 posts

Count of `href="#source-N"` across every body: **0**.

`Sources` in `blog-post-content.tsx` renders `<li id="source-1">`, so the targets
exist. Nothing links to them. A reader sees `[1]` and has no way to reach the
source. Example from `true-cost-diy-admin-...`:

```
…spend an average of 41% of their time on administrative tasks … [1].
```

and worse, a citation fired *inside* a metric strip:

```
<div class="mk-stat"><strong>$1,200</strong><span>average missed revenue per week [2]</span></div>
```

The renderer (`article-body.ts`) preserves `<a href="#source-1">` correctly — it
was tested by reading `safeUrl` and the `a` branch. The anchor is lost in the
model output, not the renderer.

---

## D. Fabricated statistics — 13 of 17 unsourced, including on a published post

Every figure shown in a metric strip or bar chart, with whether it carries a
citation:

| Post | Figures | Unsourced |
|---|---|---|
| `true-cost-diy-admin-...` | 41% admin time, $1,200/week | 1 of 2 |
| `creedava-right-choice` | 2 languages, 3 packages, 5–7 days | 3 of 3 (**defensible**: service facts) |
| `boost-growth-...` | 30 days, 15 min, 4 reviews | 3 of 3 (**defensible**: service facts) |
| `stop-being-busy-...` | 60% admin, 25% less strategy | 1 of 2 |
| `january-reset-...` | 20+ hrs, 15% productivity, 520 hrs/yr | 3 of 3 |
| `human-va-vs-ai-...` | — | 0 |
| **`ready-to-grow-contact-...`** | **40% cost savings, 20+ hrs reclaimed, 90% satisfaction** | **3 of 3 — PUBLISHED** |
| `bilingual-real-time-...` | 25% churn, 15% LTV, 30% response | 3 of 3 |

The two hand-written posts use *service facts* ("2 languages", "5–7 days"). The
AI posts use *performance claims* — exactly the "invented credibility" that
`BLOG_BODY_RULES_2026` bans in the same document that asks for the strips.

**The gate makes this worse.** `article-visuals.ts` requires a metric strip or
bar chart and `MIN_VARIETY = 4`, so the model is pushed to fill strips, and no
check exists that the figures are sourced. The pass that raised the floors added
pressure to fabricate.

---

## E. Soft 404s — every unknown slug returns HTTP 200

Measured on the live site:

| URL | Status | H1 |
|---|---|---|
| `/news/stop-being-busy-start-growing-time-audit` (real draft) | **200** | Post Not Found |
| `/news/january-reset-operational-support-new-year` (real draft) | **200** | Post Not Found |
| `/news/total-nonexistent-slug-xyz` | **200** | Post Not Found |
| `/news/2VimkTbbLnOJsWYAduSa` (a document id) | **200** | Post Not Found |

`getPost()` correctly filters `status == "published"`, so drafts are not
exposed — but `page.tsx` never calls `notFound()`. Each miss ships a
**self-referencing canonical** and an `og:title` derived from the slug
(`content="2VimkTbbLnOJsWYAduSa"`). Google can index unlimited junk URLs.

Sitemap is clean: only the 3 published posts appear. Listing page is clean: only
3 article links.

---

## F. Unsplash attribution missing on all 3 published posts

`featuredImageCredit` is rendered when present (`blog-post-content.tsx:471`), so
this is a data problem, not a rendering one:

- `creedava-right-choice` — `null`
- `boost-growth-...` — `null`
- `ready-to-grow-contact-...` — `null`

All three display `images.unsplash.com` photographs. Unsplash's API terms require
attribution wherever the photo is shown.

## G. Spanish coverage: 1 of 8

Only `ready-to-grow-contact-...` has `translations.es`. The site ships `en.ts` and
`es.ts`. The admin publish path calls `translateBlogInBackground`; **the SEO agent
never triggers translation** — nothing in `functions/src/seo/` references it. So
agent-written posts stay English-only until someone opens and publishes them by
hand.

## H. Stored metadata violates the limits the code enforces

`SEO_META_LIMITS.descriptionMax = 170`. Stored `metaDescription` lengths:

| Post | Length |
|---|---|
| `boost-growth-...` | **229** |
| `human-va-vs-ai-...` | **215** |
| `bilingual-real-time-...` | **199** |
| `january-reset-...` | **188** |
| `true-cost-diy-admin-...` | **180** |
| `stop-being-busy-...` | **174** |
| `creedava-right-choice` | 170 |
| `ready-to-grow-contact-...` | 160 |

Six exceed the limit. The public page silently clamps at 160 at render time, so
the *stored* values are wrong data that the audit and the UI will keep reporting
on.

## I. Depth still below the new contract

| Post | Words | `<h2>` | Images | Status |
|---|---|---|---|---|
| `bilingual-real-time-...` | 1022 | 7 | 3 | draft |
| `stop-being-busy-...` | 1193 | 7 | 3 | draft |
| `creedava-right-choice` | 1224 | 8 | 2 | **published** |
| `true-cost-diy-admin-...` | 1252 | 6 | 3 | draft |
| `january-reset-...` | 1337 | 5 | 3 | draft |
| `human-va-vs-ai-...` | 1582 | 6 | 3 | draft |
| `boost-growth-...` | 1801 | 8 | 2 | **published** |
| `ready-to-grow-contact-...` | 1879 | 6 | 3 | **published** |

Contract: 1,500–3,000 words, 8–14 `<h2>`, 4–6 images, ≥4 visual kinds.
**5 of 8 under 1,500 words. 0 of 8 reach 4 images. 0 of 8 reach 8 sections
except two.**

## J. Cross-post image reuse already happened

26 distinct image URLs across the blog; **3 URLs used by 2 posts each**:

- `photo-1551288049-bebda4e38f71` — `boost-growth-...` cover + body elsewhere
- `photo-1498050108023-c5249f4df085` — `human-va-vs-ai-...` cover **and** body
  image of the published `ready-to-grow-contact-...`
- `photo-1556745753-b2904692b3cd` — `ready-to-grow-contact-...` cover + body elsewhere

`images` is `{}` (empty) on `creedava-right-choice`, `boost-growth-...` and
`human-va-vs-ai-...`, so the exclusion list only knew about their covers.

## K. Provenance is empty on every post

0 of 8 have `promptVersion` or `promptFingerprint`. Expected — no post has been
created since the field shipped — but it means **no existing post can be traced
to the prompt that wrote it**.

## L. Stale and future dates shipped in copy

- `january-reset-operational-support-new-year` — metaDescription opens
  **"Start 2025 strong!"** (written November 2026)
- `bilingual-real-time-support-client-retention` — "for agencies **in 2027**"

## M. Things that are actually fine

Verified, so they do not need work:

- Slugs are real and readable on all 8 (doc ids are not slugs).
- Drafts are excluded from the page, the listing and the sitemap.
- `Sources` renders and would work if the body linked to it.
- The article renderer preserves permitted markup; no `<style>`, SVG or inline
  styles leaked into any post.
- `blogPostingJsonLd` is generated for published posts (verified on the live
  page: `"@type":"BlogPosting"` present).
- Admin edits merge, so provenance is not destroyed by an edit.

---

## Root causes, ranked

1. **The rules are shared; the output schemas are not.** `BLOG_BODY_RULES_2026` is
   injected into four prompts, and each prompt independently decides which JSON
   fields exist. The agent dropped `references`. Fix the schema, not the prose.
2. **Nothing checks the output against the rules.** The only gate is
   `visualGaps`, which counts shapes and never checks whether a number is
   sourced or whether a citation is a link. A rule with no test is a wish.
3. **Every write path is a separate implementation.** Admin save, admin AI,
   agent writer, internal linker, translator — five code paths, no shared
   post-processing step.

---

# Fixes applied in this pass (code only — no content was rewritten)

Live documents were **not** touched. Everything below either repairs rendering
without changing stored data, or changes what future posts will be.

## 1. The agent can now cite (root cause of B)

`functions/src/seo/content-writer.ts` asks for `references` in its JSON schema,
with the reason stated in the prompt itself. `BlogDraft` carries the field, and
the draft write stores it, so `Sources` will render and the body can link to it.

## 2. Citations are clickable on every post, including the old ones (C)

`lib/utils/blog-citations.ts` → `linkCitations(html, referenceCount)`, called in
`blog-post-content.tsx` **before** `rebuildArticleBody`. This repairs the 5 posts
that already store `references` without rewriting their documents, and it covers
any future writer that forgets the anchor.

A marker pointing past the last stored reference is left as literal text: a link
to a source that does not exist looks verified and is not. Idempotent, so running
it on a body that already has anchors is a no-op.

## 3. Unsourced figures are removed before a draft is saved (D)

`functions/src/seo/blog-body.ts` → `stripUnsourcedFigures()`. Any
`mk-stats`/`mk-bars` block whose figures carry no citation is deleted, because a
chart of invented numbers is what put "90% Client Satisfaction" on a live page.

- `mk-stat` reads its figure from `<strong>`; `mk-bar` from `<strong>` too, with
  `<span>` as the row label — the two blocks are read separately because the
  order is opposite.
- A mockup is never touched: it is a frame for the reader's own numbers, not a
  measured claim.
- The drop count is logged, so a shrinking article is visible rather than silent.

On the app side `unsourcedFigures()` feeds the admin save toast, so an author
sees `3 unsourced figures ("40%", "20+", "90%")` instead of shipping them.

## 4. Soft 404s are real 404s (E)

`app/(marketing)/news/[slug]/page.tsx` now calls `notFound()` when `getPost`
returns null. No more HTTP 200 with a self-canonical and an `og:title` derived
from the slug.

## 5. Descriptions are clamped where they are written (H)

`content-writer.ts` clamps `metaDescription` to 160 at a word boundary, matching
the app's render clamp. Storing 229 characters is storing a value the site will
never use.

## 6. Parity guards

`functions/__tests__/blog-body.test.ts` reads `lib/utils/blog-citations.ts` and
fails if the two copies drift — the same arrangement already used for
`thumbnails.ts` and `content-rules.ts`. It also asserts the citation regex and
anchor shape match, so the duplication cannot rot silently.

---

# Still open — needs an owner decision

> **Superseded.** Everything in this table except item 8 was closed later the same
> day. Kept for the history; the measured state is in *Current open items* at the
> end of this document.

| # | Item | Status after the 2026-12-12 second pass |
|---|---|---|
| 1 | The 3 published posts still fail the contract | **FIXED** — all 8 rewritten to 1,511–2,158 words |
| 2 | The live `ready-to-grow` post still shows 40% / 90% / 20+ | **FIXED** — the blocks were removed from storage and verified absent on the live page |
| 3 | 5 drafts still under 1,500 words, none at 4 images | **FIXED** — 0 under the floor, 8 of 8 at 4 images |
| 4 | 4 posts still lack a cover credit | **FIXED** — 8 of 8 credited, each with a unique photo |
| 5 | 6 stored `metaDescription` values still exceed 170 | **FIXED** — 0 of 8 exceed it now |
| 6 | 7 of 8 posts are English-only | **FIXED** — 8 of 8 carry `translations.es` |
| 7 | No such thing as "rewrite an existing post" | **FIXED** — `rewriteBlogPost(slug)` |
| 8 | 5 of 8 posts are still `draft`, so they 404 | **OPEN** — a publishing decision, not a defect |

## Corrections to the first pass

Two claims in the first pass were wrong and are corrected here:

- Finding L said "agencies in 2027" was stale copy. It is **not**: the audit ran
  in December 2026, so 2027 is the upcoming year. Only the `2025` references in
  `january-reset-operational-support-new-year` were actually stale, and they are
  now corrected to 2027.
- Finding F said every published post showed an Unsplash cover with
  `featuredImageCredit: null`. That was right for the 3 published posts, but the
  first pass's decoder could not read a map-typed field, so it wrongly reported
  the same for the drafts. Four drafts did carry credits. The measured state is
  now: **8 of 8 credited.**

---

# Second pass (2026-12-12) — the image defect the first pass missed

De-duplication of Unsplash photos **had never worked**. It compared two
different id spaces:

| | |
|---|---|
| Unsplash API `photo.id` | `8YG31Xn4dSw` |
| CDN path slug (what stored URLs contain) | `photo-1537511446984-935f663eb1f4` |

The exclusion list was built from stored URLs — slugs — and compared against
`photo.id`. It could never match, so every post took the top search result for
its keyword. Measured before the fix: **4 URLs shared across the 8 posts, 7
excess uses**, and `human-va-vs-ai-assistant-creedava-hybrid` showed its own
cover again inside its body.

Three further faults surfaced while fixing it:

1. **The curated top-up pool did not exclude the cover.** `usedImages` holds
   other posts' images only, so a short search could hand the cover back as a
   body image.
2. **Multi-segment CDN paths were truncated.** 3 of 30 results for "Business
   Intelligence" had paths like `/39/lIZrwvbeRuuzqOoWJUEn_…-5.jpg` and
   `/flagged/photo-1553267252-…`. Taking the first segment produced the key
   `39`, whose URL is a **404**, and collapsed every `flagged` photo into one
   key. Identity is now the whole path, which is both a working URL and unique.
3. **Long queries return zero results.** Measured against the live API:

   | Query | Free results |
   |---|---|
   | `virtual assistant business support` | 12 |
   | `virtual assistant` | 12 |
   | `Virtual Assistant AI Assistant Small Business` | **0** |
   | `CreedaVA: The Right Choice for Your Business Growth` | **0** |

   A zero-result search is not an error, so it fell through to the curated pool
   and stored a cover with `credit: null`. **Every uncredited post had been
   searched with a title-length phrase.** There is now a one-shot retry with a
   three-word query.

## Measured before → after

| Property | Before | After |
|---|---|---|
| Posts with a cover credit | 4 / 8 | **8 / 8** |
| `metaDescription` over 170 | 6 / 8 (max 229) | **0 / 8** |
| Image URLs used more than once | 4 URLs, 7 excess uses | **0** |
| Uncited metric blocks | 8 blocks across 7 posts | **0** |
| Posts showing a fabricated figure | 7 / 8 | **0** |
| Posts with balanced `<div>` markup | — | **8 / 8** |

The published `creedava-right-choice` post was also shipping invented prices
(`$4,800 / $3,200 / $1,600`) inside a metric strip, which the content rules ban
outright ("never publish a rate or starting at $X"). That block is gone.

`stripUnsourcedFigures` needed a structural fix too: it matched a fixed trailing
`</div>` plus a lookahead for the next block tag, so a metric strip closing
inside a wrapper **survived**. It now walks nested `<div>` tags, which makes the
gate independent of surrounding markup.

## Verified on the live site after deploy

| Page | Result |
|---|---|
| `creedava-right-choice` | 200, `mk-stats`/`mk-bars` **0**, credit rendered |
| `boost-growth-integrate-bi-daily-va-dashboard` | 200, **0**, credit rendered |
| `ready-to-grow-contact-creedava-virtual-assistants-today` | 200, **0**, credit rendered, 3 body images |

Gates after the change: `tsc` clean in both projects, eslint clean, **700 app
tests / 61 files**, **242 functions tests / 17 files**.

# Third pass — the rewrite that was actually asked for

The first two passes repaired everything *around* the posts and left the
articles themselves untouched. That was not the request. `rewriteBlogPost(slug)`
now exists, and all 8 posts were rewritten with it.

## What it preserves and what it replaces

| Preserved | Replaced |
|---|---|
| `slug` (the URL) | `content` |
| `title` (the H1, already indexed) | `images`, `references` |
| `status` (published stays published) | `featuredImage` + credit |
| `author`, `lang`, `translations`, `createdAt` | `metaDescription`, prompt stamps |

Every original is backed up in `docs/dev/backups/` before it is overwritten.

## Measured, before → after

| Property | Before | After |
|---|---|---|
| Posts under 1,500 words | 5 / 8 | **0 / 8** |
| Posts with 8+ `<h2>` sections | 3 / 8 | **8 / 8** |
| Posts with 3+ images | 5 / 8 | **8 / 8** |
| Posts storing references | 3 / 8 | **8 / 8** |
| Posts with citation anchors in the body | 0 / 8 | **8 / 8** |
| Colliding image URLs | 4 | **0** |

Live on creedava.com, verified after cache expiry:

| Page | Citation links | Source anchors |
|---|---|---|
| `creedava-right-choice` | 48 | 12 |
| `boost-growth-integrate-bi-daily-va-dashboard` | 6 | 6 |
| `ready-to-grow-contact-creedava-virtual-assistants-today` | 14 | 8 |

## Three defects found while making the rewrite work

1. **`gemini-2.5-flash` had no `maxOutputTokens` and no thinking budget.**
   Thinking tokens consumed the output window, truncating the article *and* the
   JSON. Four attempts returned 996–1,368 words against a 1,500 floor no matter
   how the prompt was worded, and truncated replies failed to parse. This is the
   most likely reason every earlier generated post was thin. Now 32k tokens with
   thinking disabled.
2. **A malformed reply threw out of the whole loop.** It is one failed attempt.
3. **The no-regression guard judged by word count.** It rejected three rewrites
   that had **zero** contract gaps purely for being shorter than what was
   stored — but length past the floor is not the goal, clearing the gaps is.

## One defect this pass introduced, and fixed

Storing revision timestamps as `Date` produced Firestore `Timestamp` objects,
which cannot cross the server→client boundary. **Two published pages returned
HTTP 500** until they were rewritten as ISO strings. Verified restored: all three
return 200.

## Still open

Nothing in the article contract is outstanding. Measured 2026-12-12 after the
third, fourth and fifth passes:

| Field | Measured |
|---|---|
| word count | 1,511–2,158 (en), floor 1,500 |
| `<h2>` | 8–11 |
| body images | 4 each, 32 distinct across 32 slots |
| references | 5–12 |
| citation anchors | present in all 8 |
| `translations.es` | 8 of 8, structurally matched |
| `metaDescription` | 135–160, ceiling 170 |
| cover credit | 8 of 8 |
| invented metric blocks | 0 in either language |
| distinct visual signatures | 8 of 8 |

The one thing still owed is a **publishing decision**, not a fix: 5 of the 8
posts are `draft`, and a draft correctly 404s. Their content is finished.


---

# Fourth pass — the images and the invented dashboards

Two things the third pass got wrong, both found by looking at the live page
rather than at a pass/fail count.

## 1. The cover was a Hindu shrine

`ready-to-grow-…` shipped a **Ganesha shrine with a tanpura** as its cover. The
cause was mine: the rewrite passed the post **title** as the image search term,
and Unsplash returns **zero** results for a 4+ word query, so the fallback cut it
to three words — `ready grow contact` — which is not a description of anything,
and Unsplash answered with a shrine. The retry logic fed itself garbage and
nothing checked the result.

Worse, the alt text was **fabricated by the model**, which had never seen the
picture. It described "a clean desk setup" for whatever photo it was told about.

**Fixed at the source**, not just in the data:

| Change | Why |
|---|---|
| Queries are built from **tags**, not titles | A title contains the brand; Unsplash has no concept of it |
| Brand words (`creedava`, `belize`, `va`, `contact`) stripped | They waste a word in a 3-word budget and return nothing |
| Every candidate **reviewed visually** before use | The only check that would have caught the shrine |
| Alt text **written by a human**, not the model | A model cannot describe a picture it has not seen |

The 40 images now in use were reviewed on contact sheets and assigned by hand.

## 2. Every post shipped a fake dashboard

Each of the 8 posts had an `mk-mockup` panel full of **invented operating data**
presented as a real dashboard — none measured, none cited:

| Post | Claimed |
|---|---|
| `boost-growth-…` | "CreedaVA Operations · Daily BI Panel" — `$4,250` pipeline velocity, `98.4%` SLA |
| `january-reset-…` | `142` unresolved holiday tickets, `38` bilingual inquiries |
| `bilingual-…` | `42` inquiries, `1.8m` first reply, `99%` satisfaction |
| `true-cost-…`, `creedava-right-choice`, `human-va-…`, `stop-being-busy-…`, `ready-to-grow-…` | `18`/`12`, `28`/`4`, `18`/`4`, `35 hrs`/`5 hrs`, `42`/`3` |

Tables had the same defect: "Saves 15+ weekly hours" (a result claim about us),
`2–6 hours` / `12–24 hours` / `Under 5 minutes` (latency claims about competitors
and us), `$3,500+ plus benefits`, `30+ admin hours`. Three invented rates also
survived in prose: `$15-an-hour work`, `80% as good as yours`, `typically around
2,000 hours`.

Every mockup kept its shape — so posts still carry four kinds of visual — but its
numbers became an em dash and its title says whose numbers they are. **A template
is honest; a fake dashboard is not.**

Deliberately kept: the documented **5–7 day onboarding** ramp, `Week 1–4`
sequence labels, and the `stop-being-busy` cost table, which is arithmetic from a
rate the article states in the paragraph above it (`$100/hour`) rather than data.

## 3. I deleted all 8 Spanish bodies, and restored them

The first fix patched `translations.es.content` with a body key literally named
`"translations.es.content"`. Firestore treated the dotted key as a field path, so
the write did not land in the `es` map while the `updateMask` removed the real
`content`. **All 8 Spanish translations were destroyed.**

Restored from a snapshot taken immediately before the write, verified complete
(8/8, correct `h2` and image counts) before anything was written back, then the
figure fixes were re-applied — writing `translations` as **one whole map**. That
is the second time today this lesson was paid for: `featuredImageCredit` failed
the same way. A map is written whole.

## Final measured state

| Property | Before today | Now |
|---|---|---|
| Posts meeting every contract item | 0 / 8 | **8 / 8** |
| Words | 1,022–1,879 (5 thin) | **1,504–2,160** |
| Sections | 6–10 | **8–11** |
| Images per post | 2–3 | **4** |
| Stored references | 0 / 8 on published | **5–12 per post** |
| Citation links live | 0 | **6 / 14 / 48** |
| FAQs | 5 missing | **3–4 per post** |
| Spanish | 1 / 8 | **8 / 8**, structurally matched |
| Descriptions over 170 | 6 | **0** |
| Cover credits | 4 / 8 | **8 / 8** |
| Colliding images | 4 URLs, 7 uses | **0** |
| Invented figures in mockups | 8 / 8 posts | **0** |
| Images missing alt text | many | **0** |

Verified live on all three published pages: HTTP 200, citations rendering,
`mockNumeric=0`, credit present, 3 FAQ blocks, 7 images.




## The citation fix is deployed but cannot be seen live yet

Measured after the deploy: **none of the 3 published posts stores `references`.**
All 5 posts that do store them are drafts, and drafts now return a real 404.

So `linkCitations` is deployed and proven by test — including one that runs the
real `linkCitations → demoteBodyH1 → rebuildArticleBody` pipeline on a stored body
shape and asserts the anchors survive the whitelist rebuild — but **no published
page shows a clickable citation until a post with references is published.**

That makes publishing one of the 5 drafts the natural next step, and it should be
the first thing checked afterwards: open it and confirm `[1]` is a link.

---

# Deployed and verified (2026-12-12)

| Commit | Contents |
|---|---|
| `2204c4d` | Audit + citation/unsourced-figure/404 fixes |
| `3c36157` | Admin preview links citations the same way |
| `2397092` | No metadata for a post that 404s |

| Target | Verified |
|---|---|
| Functions | deployed; `seoAgentSun`, `seoAgentRun`, `onSeoRunRequested` updated with the new writer |
| App Hosting | `creeda-va-host-build-2026-12-12-003` |
| `/news/total-nonexistent-slug-xyz` | **404** (was 200 + self-canonical) |
| `/news/stop-being-busy-start-growing-time-audit` (real draft) | **404** (was 200 + self-canonical) |
| `/news/creedava-right-choice` (published) | 200 |

---

# Verification

| Gate | Result |
|---|---|
| `npx tsc --noEmit` | clean |
| `npx tsc -p functions/tsconfig.json --noEmit` | clean |
| `npm run lint` | clean |
| app tests | **696 passed / 61 files** (was 680) |
| functions tests | **231 passed / 17 files** (was 211) |
| `npm run build` | clean |
| `npm run sync:content-rules:check` | in sync |
| `npm run sync:thumbnails:check` | in sync |



---

# Composition variety (2026-12-12, later)

## The defect

`visualVariety()` only asked a post for **four distinct kinds**. Every post cleared
it, so the gate reported green while the blog looked automated, because it never
asked whether the mix already existed.

Measured before:

| | |
|---|---|
| `mock` | 8 of 8 posts |
| `bars` | **0 of 8** |
| `stats` | 1 of 8 |
| identical ordered signature | 7 of 8 were the same four kinds |

Body images were genuinely unique (32 distinct across 32 slots) — the images were
never the problem; the **structure** was.

## The fix

1. **`visualSignature(html)`** in `functions/src/seo/blog-body.ts` — kinds in
   reading order, repeats kept. A sorted set cannot distinguish
   `img,tbl,flow,mock` from `img,flow,tbl,mock`; a reader can.
2. **`compositionClashes(signature, existing)`** — how many posts already own
   that mix.
3. **Rewrites reject a duplicate mix.** `rewriteBlogPost` reads the other posts'
   signatures and pushes a gap when the draft reproduces one, so the retry loop
   can see the clash and act on it. New drafts get the same guidance through
   `compositionGuidance()`.
4. **`scripts/vary-composition.mjs`** re-framed the existing figure in each post
   (dry-run default, `--apply`). Only the frame changes — every value and label
   is the one already in the post, so nothing was invented, and the
   `mk-mockup-title` line is carried over verbatim so the illustrative gate still
   recognises it. `translations` is written as one whole map.

## Result

| | before | after |
|---|---|---|
| `mock` | 8 | 3 |
| `stats` | 1 | 3 |
| `bars` | 0 | 3 |
| distinct ordered signatures | — | **8 of 8** |
| en/es frame parity | — | 8 of 8 |

Word counts unchanged (1,511–2,158 en; 1,938–2,696 es) — this rewrote frames, not
prose. Every figure still carries its `Illustrative example · …` label.

**Honest limit:** the eight posts now have eight distinct *signatures*, but only
seven distinct kind-**sets** — `boost-growth` and `stop-being-busy` both read
`tbl + flow + bars` in that order. Widening further means adding figures, which
means new numbers; the frames were re-framed from data already published, and
inventing more to satisfy a count would be the same defect in a new costume.

## Also fixed: the latent HTTP 500

`revisions[].at` was written as a `Date`, which Firestore stores as a
`Timestamp` and a server component cannot serialize into an RSC payload. That is
what made two published pages return 500 before the stored values were repaired
by hand. Now written as `now.toISOString()`, with a comment recording why.

## Verification

| Gate | Result |
|---|---|
| `npx tsc --noEmit` | clean |
| `npx tsc -p functions/tsconfig.json --noEmit` | clean |
| `npm run lint` | clean |
| app tests | **700 passed / 61 files** |
| functions tests | **255 passed / 17 files** |
| live signature check (Firestore REST) | 8 distinct of 8, labels present, en/es parity 8/8 |

---

# Sixth pass — one keyword source, and real semantic retrieval

## 1. There were two keyword systems. One of them invented its answers.

| | source | difficulty | output |
|---|---|---|---|
| chat `suggest_keywords` | Gemini | `"unverified"` — a label on a guess | invented phrases |
| agent → `keyword-gaps` | Search Console + Brave SERP | measured | real rows |

Ask the same question twice and you got two different answers, one fabricated.
`suggest_keywords` is now **deleted** (tool, handler, generator, lazy wrapper).
The single keyword tool is `get_keyword_opportunities`.

`lib/utils/keyword-intelligence.ts` ranks the measured store:

- **winnability score** (0–100) drives the order, not the band. An earlier
  version used a per-band constant, so two `winnable` terms at 70 and 67 sorted
  by the agent's priority instead of their measured score.
- volume second, **log-capped** so a head term cannot dominate.
- terms sharing a SERP **merge** — two articles competing for one query rank for
  neither. Measured: 3 merged on the live store.
- every row carries a checkable `reason`, and says **"volume not measured"**
  rather than showing `0`, which reads as a measurement.
- an empty store returns an empty list with a note. It never falls back to
  generation.

## 2. `keyword-discovery` had never run, and then skipped half its candidates

It was deployed 2026-12-12 with its first scheduled run on Dec 15. Measured
before: **0** discovery rows, 22 gaps all `competitor-only`.

Running it manually exposed a second defect. The cursor is an offset into a
candidate list that shrinks by exactly the number of terms a run probed:

| run | candidates after filter | offset | result |
|---|---|---|---|
| 1 | 48 | 0 | probed 24, stored offset 24 |
| 2 | 24 | 24 | `completed, probed 0, remaining 0` |

24 candidates were never probed and the summary said there was nothing left. An
offset past the end now means "start over"; the filter, not the cursor, prevents
re-probing.

**After both fixes: 48 of 48 probed, 48 discovery rows, 19 winnable.** New
top terms that were previously unreachable:

| score | term |
|---|---|
| 90 | insurance virtual assistant without an accent |
| 90 | bilingual virtual assistant services |
| 82 | insurance virtual assistant for small business |
| 77 | real estate virtual assistant without an accent |
| 77 | insurance virtual assistant same time zone |
| 77 | bilingual real estate virtual assistant |

Note `virtual assistant same time zone` scored **38, contested** — the phrase
exists in the set but is not winnable on its own. Saying so is the point.

## 3. RAG was lexical; it is now semantic

Retrieval was token overlap: synonym-blind, and a whole 2,000-word post scored on
a single matching word. Lengthening the posts made it worse.

- `lib/utils/text-chunks.ts` splits on paragraph, then sentence, then word, with
  150-char overlap so a split never separates a fact.
- Embeddings use **`gemini-embedding-001` at 768 dims**. `text-embedding-004` is
  retired — measured `404 ... is not found for API version v1beta`. The current
  models expose `embedContent` only, not `batchEmbedContents`, so the backfill
  loops with bounded concurrency.
- `app/api/knowledge` does **exact kNN** over the stored vectors. No ANN index is
  required at 382 chunks, which is why this shipped now rather than after an
  infrastructure change. Past tens of thousands of chunks this becomes
  `findNearest` behind a vector index; the vectors are already the right shape.
- Lexical ranking is kept as an **explicit fallback**, never the primary path.

Measured retrieval quality:

| query | best score | top hit |
|---|---|---|
| cheap offshore helper | 0.707 | a staffing post — the old scorer gave **0** |
| do you speak spanish | 0.682 | CreedaVA — bilingual advantage |
| how much does it cost | 0.654 | CreedaVA — pricing and plans |
| recipe for sourdough bread | 0.510 | *(below floor — no sources returned)* |
| how do I fix a leaking pipe | 0.551 | *(below floor)* |

The 0.6 floor sits in a measured gap, not a guess.

`ai-embeddings` is covered by the default-deny rule; it is written by the
backfill through the Admin API and read only by the admin SDK in the route.

## 4. The Ads blocker, measured precisely

`integrations/google-ads` **exists**, `enabled: true`, and its `config` is
**empty**. `lastTestMessage`: `"No refresh token or refresh handler callback is
set."` That is why `keyword-discovery` reports
`volumeSource: unavailable, volumeError: ads credentials are incomplete`.

The account being paused is not the blocker — a paused account still answers
planning and reporting calls. The integration form has never been filled. It
needs five values from `/admin/settings`:

`developerToken`, `clientId`, `clientSecret`, `refreshToken`, `customerId`.

Until then every `volume` field is `null` and the ranker says so.

## Verification

| Gate | Result |
|---|---|
| `npx tsc --noEmit` | clean |
| `npx tsc -p functions/tsconfig.json --noEmit` | clean |
| app tests | **726 passed / 63 files** |
| functions tests | **259 passed / 18 files** |
| `npm run build` | clean, `/api/knowledge` registered |
| live discovery | 48 of 48 candidates probed, 19 winnable |
| live vectors | 382 chunks embedded |

# Seventh pass — closing the two holes the sixth pass left open

The sixth pass built the pieces but left the loop unrun. Two gaps, both measured
on 2026-12-12.

## 1. The corpus went stale the moment anyone edited a post

`ai-embeddings` was populated once by `scripts/backfill-embeddings.mjs`. Nothing
watched `blog`, so an edit changed the live page and left the vectors on the old
text. Chat would cite the previous version of a post indefinitely. The only
repair was re-running the script by hand.

`functions/src/blog-embeddings.ts` — `syncBlogEmbeddings`, an `onDocumentWritten`
trigger on `blog/{postId}`:

| Case | Behaviour |
|---|---|
| Body text changed | re-chunk, re-embed **only** the chunks whose text differs |
| Status toggle / tag edit | nothing — text is unchanged, zero embedding calls |
| Body shortened | prune the now-orphaned chunks |
| Post deleted, or no body left | delete every chunk of that post |

It embeds **before** it writes, so a failure mid-embed cannot leave the corpus
with deletions and no replacements. `MAX_CHUNKS_PER_POST = 60` bounds the timeout.

The backfill script now writes `postDocId` and `lang` on post chunks, and the
trigger queries `where("postDocId", "==", postId)`. Without that field the trigger
could not find the chunks it owns.

### First deploy OOM'd — measured, not guessed

`memory: "256MiB"` failed with `Memory limit of 256 MiB exceeded with 258 MiB used`
on a 34-chunk post before any vector was written. The floor is the Node 24 runtime
plus `firebase-admin`, not the payload, so `512MiB` is stable headroom rather than
a post-size guess. The rest of the project runs at 512MiB–1GiB.

### The corpus itself needed a migration

All 382 pre-existing chunks had **no `postDocId`**, because they predate the
trigger. Two consequences, both real:

1. The trigger's `where("postDocId", ...)` saw an empty set for every post, so the
   first edit of each post would re-embed **all** its chunks rather than the
   changed ones.
2. It also left **6 permanently-stale chunks** — a post that had been shortened
   kept its old tail chunks with no owner and no way to prune them. They were
   live retrieval candidates holding superseded text.

Fixed by `node scripts/backfill-embeddings.mjs --apply --force` (389 chunks, all
stamped) and by deleting the 6 unowned leftovers. `--apply` alone would not have
worked: it skips chunks whose text is unchanged, and `postDocId` is metadata.


## 2. A winnable keyword found on Tuesday waited until Sunday

`writeDiscoveryBriefs` only existed inline in the Sunday synthesizer, in the same
run that then called the writer. One failure cost a week, and there was no way to
ask for an article about a term you already knew was winnable.

Extracted to `functions/src/seo/discovery-briefs.ts`, so both callers share it. The
new **`content-draft`** skill does the same two steps on demand:

`chooseGap` → `writeDiscoveryBriefs` → `writeBlogDraftsFromBriefs`

- **Zero search queries.** It reads `keyword-gaps`, spends Gemini tokens only on
  drafting, which the writer already owned.
- **A requested keyword no gap covers returns `null`.** Drafting something else
  instead would silently answer a different question — the exact failure this
  pipeline exists to remove. A test caught the first version doing that.
- **A consumed brief is never resurrected.** `writeDiscoveryBriefs` reads the
  existing doc and only sets `status: "draft"` when there is nothing there.
- Drafts land as `status: "draft"` and 404 until an admin publishes them.

Reachable three ways: the `content-draft` skill on `seoAgentRun`, the
`seoAgentRequestRun` queue, and the `write_blog_draft` chat tool.

### The duplicate that could not be avoided

`functions/` is a separate TypeScript project and cannot import from `lib/`, so
the chunker exists twice: `lib/utils/text-chunks.ts` and
`functions/src/seo/text-chunks.ts`. `text-chunks-parity.test.ts` reads the app copy
with `readFileSync` and fails if `CHUNK_SIZE`, `CHUNK_OVERLAP`, the id format, or
the chunking behaviour drift. Same pattern as `thumbnails.ts` and `blog-body.ts`.

## Verification

| Gate | Result |
|---|---|
| `npx tsc --noEmit` | clean |
| `npx tsc -p functions/tsconfig.json --noEmit` | clean |
| app tests | **726 passed / 63 files** |
| functions tests | **282 passed / 20 files** (was 259/18) |
| `npx eslint` on every touched file | clean |
| `npm run build` | clean |
| `npm --prefix functions run build` | `syncBlogEmbeddings` and `runContentDraft` present in `lib/` |

### Deployed and proven live (2026-12-12)

`syncBlogEmbeddings` deployed; `syncblogembeddings-200446` Eventarc trigger is
wired to `blog/{postId}`.

| Path | Test | Measured result |
|---|---|---|
| create with a short body | throwaway `blog/__probe_trigger`, 22 chars | trigger ran, nothing written — correct |
| body becomes embeddable | 4,550-char body | 6 chunks written, `postDocId`/`lang`/`kind: post`/768 dims, correct URL |
| delete | removed the probe doc | all 6 chunks gone (404) |
| corpus migration | `--apply --force` | 389 chunks, 0 bad dimensions, 0 missing vectors, 0 empty text |
| after two drafts written | trigger fired on each save | 435 chunks, 427 owned, 0 duplicates, 0 unowned |

`content-draft` proven through the real queue: a `queued` `agent-run-requests`
row ran to `completed` in 11s with `gapsConsidered: 70`, `briefsWritten: 1`,
`draftsWritten: 1`, keyword `alternative to philippines virtual assistant`
(winnable, score 60), and produced `blog/why-us-small-businesses-…` as a draft.

### The short draft was caused by a short plan, not a disobedient model

The draft above measured **1,142 words and 5 `<h2>`** against the documented
1,500–3,000 words and 8–14 `<h2>`. That looked like the model ignoring the
length rule. It was not.

Per-section counts: **170, 192, 165, 214, 197** — every one inside the
documented 170–250 band. The model obeyed to the letter. It wrote five sections
because the outline it was told to use had **five headings**, and a five-heading
plan at that per-section budget can only produce 850–1,250 words. The floor was
unreachable by construction.

Three defects allowed it:

| Defect | Before | Now |
|---|---|---|
| Outline shorter than the floor | `fallbackOutline` 5, `defaultOutline` 6, floor 8 | 9 each |
| Arithmetic only in the rewrite prompt | new-draft prompt was a bare one-line request | same per-section arithmetic in both |
| No measurement on the draft path | one call, empty `demand`, saved whatever came back | retries on `articleGaps`, keeps the longest |

A fourth followed from the first: `writeDiscoveryBriefs` only wrote
`recommendedOutline` on create, so every brief stored before the fix kept its
five-heading plan. It now refreshes any outline shorter than the floor. A short
outline is a defect, not a style choice.

**Proven live after deploying, same model, same code path:** keyword
`bilingual insurance virtual assistant` produced **2,634 words, 9 sections
(230–309 words each), 9 references, 5 images, 4 visual kinds, 8 citation
anchors**. No retry was logged, so the outline alone cleared the contract on the
first attempt.

**The stored-brief refresh was proven the same way.** The one existing
`draft-generated` brief built from the old five-heading outline was put back in
the queue and re-run. Its outline refreshed from 5 to 9 headings and the
regenerated article measured **2,242 words, 9 sections (178–298 each), 6
references, 4 images, 5 visual kinds, 6 anchors** — also on the first attempt,
with no retry. The original 1,089-word draft was deleted first, so the short
article no longer exists.

## Not done

- **The curated passages still need the script.** `STATIC_SOURCES` in
  `scripts/backfill-embeddings.mjs` have no document to watch.
- **New drafts are English-only.** Nothing writes `translations.es` on the agent
  path; the eight existing Spanish bodies came from
  `scripts/fill-blog-faq-and-spanish.mjs`, which is manual. A draft written today
  publishes monolingual unless someone remembers to run it.

# Eighth pass — the audit that found four silent defects

Run after the seventh pass, when asked whether the whole SEO system was unified,
working, not fake, and on the best technology. It was not all four, and every
answer below is measured rather than inferred.

## 1. `serp-analysis` produced nothing for two Wednesdays, and said it was fine

| Run | Probed | Gaps written | Status recorded |
|---|---|---|---|
| 2026-08-12 → 2026-11-25 (16 runs) | 9–11 | 9–11 | completed |
| 2026-12-02 | **0** | **0** | completed |
| 2026-12-09 | **0** | **0** | completed |

Cause: the skill ordered `keywords` by `impressions` in the query. **Firestore
silently excludes documents that are missing the ordered field**, and 0 of 30
`keywords` documents carry that field, so the query returned zero rows. The skill
then reported `reason: no-tracked-keywords` — inside a run recorded as
`completed`.

It had worked for 16 consecutive weeks. Nothing in the file's git history (one
commit, 2026-08-10) or in the documents' `createdAt`/`updatedAt` values explains
the change, and that remains unexplained. The read no longer depends on it:
ordering happens in memory, where a missing number cannot drop the keyword.

Two related defects surfaced with it:

- `keywords` documents carry **neither `rankingPage` nor `impressions`**, so
  every competitor comparison was made against a word count of zero, inflating
  every priority. Both now come from `rank-history`, which is the measured source.
- `skipped` was folded into `completed` when a run was recorded, which is exactly
  what let a fortnight of no-ops look healthy. Preserved now; the admin dashboard
  already had the badge.

**Proven live after deploying:** 20 keywords probed, 19 gaps written.

## 2. Models were two generations behind

Verified against the live model list rather than assumed. `gemini-3.8-flash` is
the newest text model; the SEO writer, the `/api/ai` route and its fallback,
remote config, the Spanish backfill and the brand planner are all current.

Two traps came out of doing it properly:

- **Gemini 3.x spends output on thinking by default.** A 23-token JSON reply was
  truncated at 256 output tokens; with `thinkingBudget: 0` it completes. SDK
  0.24.1 does not type the field, so it is attached explicitly.
- **`gemini-3.8-flash` emitted invalid JSON at character 8,506** of a long
  article. Prompt wording does not prevent that; `responseMimeType:
  "application/json"` does. A malformed response now costs one attempt instead of
  the whole draft, which was a regression introduced by the retry loop itself.

**`gemini-embedding-002` is listed by the API and does not work** — `404 models/
gemini-embedding-002 is not found for API version v1beta, or is not supported for
embedContent`. The list endpoint is not evidence that a model is callable, and a
swap would invalidate all 435 stored vectors. Embeddings stay on
`gemini-embedding-001`, and the reason is now written next to the constant.

## 3. Every generated image was invisible to de-duplication

The writer emits HTML, so it escapes `&` as `&amp;` inside `src` attributes.
Resolved Unsplash URLs hold a bare `&`, so `content.includes(url)` was **false for
every image the model actually used**. Consequences, all silent:

- `images` stored as `[]`, so the next post's exclusion list was empty and could
  reuse the same photos;
- no Unsplash download was reported, against their terms;
- the image still rendered, because browsers decode `&amp;`, so nothing looked
  broken.

`bodyReferencesUrl()` in `blog-body.ts` now matches either form. **Proven live:**
a regenerated draft stored 6 images, all of them real body images.

## 4. A dead second blog writer

`generateSEOBlogPost` → `generateAndSaveBlogPost` → `lazyGenerateAndSaveBlogPost`
had zero callers and prompts hardcoding "2025". Removed, with its test.

## Verification

| Gate | Result |
|---|---|
| app tests | **725 passed / 63 files** |
| functions tests | **294 passed / 23 files** (was 282/20) — **now 299/24**, see note below |
| `npx tsc --noEmit` | clean both projects |
| `npx eslint` on every touched file | clean |
| live SERP | 20 probed / 19 gaps (was 0/0) |
| live draft on 3.8-flash | 1,615 words, 9 sections, 6 images all recorded, first attempt |

> **Later measurement (same day):** `npm --prefix functions test` reports
> **299 passed / 24 files**. Five tests and one file were added after this table
> was written. Re-measured at the end of the session recorded in
> [`SESSION_2026-12-12.md`](SESSION_2026-12-12.md).

## Still open

Tracked in [`SESSION_2026-12-12.md`](SESSION_2026-12-12.md#still-open) — that list
is the current one and adds the reaper gap and the four unreviewed drafts.

- **Ads volume** — `integrations/google-ads` has an empty `config`. Needs
  `developerToken`, `clientId`, `clientSecret`, `refreshToken`, `customerId`,
  **and Basic developer-token access**, without which real volume is impossible.
- **New drafts are English-only** — nothing writes `translations.es` on the agent
  path; `scripts/fill-blog-faq-and-spanish.mjs` is manual.
- **One abandoned run** — a `rank-history` run has said `in-progress` since
  2026-11-30. Nothing reaps a run whose process died.
- Two drafts from this session await review:
  `hiring-a-bilingual-insurance-virtual-assistant-…` (2,634 words) and
  `why-us-small-businesses-are-finding-a-better-alternative-…` (2,242 words),
  plus `real-estate-virtual-assistant-without-an-accent-…` (1,615 words) and
  `alternative-to-philippines-outsourced-administrative-support-…` (1,770 words).

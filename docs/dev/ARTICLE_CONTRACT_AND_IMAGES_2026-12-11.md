# Article Contract & Image Uniqueness — 2026-12-11

Follows `ONE_SEO_SYSTEM_2026-12-11.md` and `KEYWORD_INTELLIGENCE_2026-12-11.md`.
This pass raises what a generated post is allowed to be, records which prompt
produced each post, and stops the blog repeating the same twelve photos.

Status: **DONE and DEPLOYED 2026-12-12** (commit `af64b1d`). Everything below is
verified against the live project, not just the source.

## Deployment record (measured 2026-12-12)

| Target | State |
|---|---|
| CI on `af64b1d` | App + Functions jobs both **success** |
| Functions | 56 total; `weeklyAISEOReview` **deleted**; `seoAgentTueDiscover`, `seoAgentRequestRun`, `onSeoRunRequested` **created** |
| `UNSPLASH_ACCESS_KEY` | mounted on `seoagentsun-00034-ziq`, `seoagentrun`, `onseorunrequested` |
| Firestore | rules released, indexes deployed |
| App Hosting | build `91bef804` from revision `af64b1d`, ready revision `creeda-va-host-build-2026-12-12-001` |
| Site | `creedava.com` → 200, `creeda-va.web.app` → 200 |

Deploy gotcha worth remembering: the Firebase CLI was authenticated as
`info@guianegocios.net` with a dead refresh token, while `john@creedava.com` was
the active gcloud account. `firebase login:list` reporting *any* account makes
the CLI ignore Application Default Credentials — the stale account has to be
logged out first, and ADC then needs `GOOGLE_CLOUD_QUOTA_PROJECT=creeda-va` or
the Firebase API returns 403.

---

## Why

Two measured facts drove this:

1. `BLOG_BODY_RULES_2026` asked for **1,200–1,600 words, 6–9 `<h2>` and 3–5
   images**. The owner's standard is 1,500–3,000 words averaging ~2,000, with
   more than text.
2. `THUMBNAIL_PHOTOS` holds **exactly 12 photos** and `pickFeaturedImage()`
   accepted no exclusion list. The SEO agent called it with no `used` argument,
   so a blog needing 4–6 body images per post had twelve photos to draw from
   and no mechanism to avoid repeats — **inside a single post or across posts**.
   The admin path already avoided repeats (Unsplash API + `used[]`); the agent
   path did not.

---

## 1. The article contract (task 2)

`lib/utils/ai-design-2026.ts` → `BLOG_BODY_RULES_2026`:

| | before | after |
|---|---|---|
| words | 1,200–1,600 | **1,500–3,000, aim ~2,000** |
| `<h2>` sections | 6–9 | **8–14** |
| body images | 3–5 | **4–6** |
| visual kinds | at least 3 | **at least 4** |
| repeated image | not mentioned | **forbidden — each URL at most once** |

`lib/utils/article-visuals.ts` — the gate now measures the same numbers the
prompt asks for:

| constant | before | after |
|---|---|---|
| `MIN_WORDS` | 800 | **1500** |
| `MAX_WORDS` | — | **3000** (new; flags padding) |
| `MIN_SECTIONS` | 4 | **6** |
| `MIN_FIGURES` | 2 | **3** |
| `MIN_VARIETY` | 3 | **4** |

`ArticleVisuals` gained `repeatedImages`, so a body showing the same photo twice
produces `"repeats an image N× — every picture must be different"`.

`MIN_WORDS` is the bottom of the band, not the average: a 1,600-word post is a
legitimate short article, and this is advice shown as a toast, never a save
blocker.

### Prompts that were restating the old shape

Four prompts described the article body independently. Three of them injected
`BLOG_BODY_RULES_2026` *and* restated a stale copy of it — the same drift the
generated-copy guard exists to prevent. The restatements are gone; each now
points at the injected rules:

- `lib/firebase/ai.ts` → `generateBlogPost` (default `length` was the literal
  `"1,200-1,600 words"`)
- `lib/firebase/ai-engine.ts` → `generateSEOBlogPost`
- `app/(admin)/admin/blog/page.tsx` → the AI `buildPrompt`

`functions/src/seo/content-writer.ts` was already clean (it pushes the generated
rules) and was left alone.

### Consequence to accept

Every existing post in `blog` is under 1,500 words, so the thin-content toast
will fire on each of them the next time they are opened and saved. That is
correct — it is describing posts written to the old standard — and it does not
block saving. Re-running the writer is what raises them.

---

## 2. Prompt provenance (task 3)

A quality change is untraceable if the documents do not say which prompt wrote
them. Both write paths now stamp:

```
promptVersion:     PROMPT_VERSION      // "2026.12.11"
promptFingerprint: promptFingerprint() // 8 hex chars over the actual rule text
```

- `functions/src/seo/content-writer.ts` writes both onto the `blog` document.
- `app/(admin)/admin/blog/page.tsx` sets them on the form when AI generation
  succeeds, so they persist through the normal `add`/`edit`.
- `BlogPost.prompt?: { version, fingerprint }` is the shared shape
  (`lib/types/content.ts`), optional because pre-existing posts have no record.

`version` is a date and cannot distinguish two edits made on the same day; the
fingerprint can, which is the reason both exist.

---

## 3. Image uniqueness (task 4)

`lib/constants/blog-images.ts` is the source of truth; `functions/src/seo/thumbnails.ts`
is generated from it by `npm run sync:thumbnails` (already enforced by
`check:preflight` and CI).

New/changed API — mirrored in both files:

```ts
pickFeaturedImage(text: string, exclude: Iterable<string> = []): string
pickBodyImages(count: number, exclude: Iterable<string> = []): { url, label }[]
```

- Exclusion matches on **photo id**, not full URL, so a 1200×675 cover and an
  800×450 body image count as the same photo.
- `pickFeaturedImage` prefers an unused photo, then falls back to score order
  once every photo is used — a repeated cover beats no cover.
- `pickBodyImages` returns **distinct** unused photos and returns *fewer* than
  asked when the pool runs out, so the caller can report the real number instead
  of promising images that do not exist.

`functions/src/seo/content-writer.ts`:

- `loadUsedImages()` reads `featuredImage` + `images` from up to 300 `blog`
  docs, once per run, via a projected `.select(...)` query. A failed read logs
  and continues with `[]` — a repeated cover is cosmetic, a skipped draft is a
  lost week.
- Each draft's own images are appended to the list, so the next brief in the same
  run cannot pick them.
- The prompt no longer receives the whole allow-list. It receives **one reserved
  cover plus six unused body URLs** and the rule "each at most once, and the
  cover is not a body image". Letting the model choose freely was what produced
  the same photo twice in one article.

### Then the 12-photo pool stopped being the binding constraint

The exclusion logic makes the *existing* photos rotate instead of repeating
immediately, but with twelve photos and 4–6 images per post the pool covers
roughly two posts before it must reuse. That limit was closed the same day —
see the next section.

The admin path was already unique per post: `/api/admin/unsplash` receives
`used: posts.map(p => p.featuredImage)` and `findCoverPhoto(query, usedUrls)`
skips them.

---

## 4. The agent now searches Unsplash (measured fix for the 12-photo limit)

Measured before the change: `UNSPLASH_ACCESS_KEY` existed in Secret Manager
(version 1, `enabled`) and was bound in `apphosting.yaml` for the Next app, but
**no function declared it in `secrets: [...]`** — so `process.env.UNSPLASH_ACCESS_KEY`
was undefined inside every Cloud Function. The agent therefore could not search
Unsplash even though the admin editor could.

What was added:

- `functions/src/seo/params.ts` → `UNSPLASH_ACCESS_KEY = defineSecret(...)`.
- `functions/src/seo/unsplash.ts` — a function-side client: `searchUnsplashPhotos`,
  `pickUnusedPhotos`, `trackUnsplashDownloads`, `unsplashCdnUrl`, `unsplashPhotoId`.
  Returns `[]` on any failure and never throws, so a search error degrades to the
  curated pool instead of losing a week of drafts.
- Bound in `seo-schedules.ts` (`seoAgentSun` — the only schedule that writes
  drafts — and `seoAgentRun`) and in `seo-run-requests.ts`
  (`onSeoRunRequested`, because chat can request the synthesizer).
- `content-writer.ts` → `resolveImages()`: one search returns the **cover plus
every body slot** (7 photos), so the cover is structurally guaranteed not to be
  a body image. The cover is written from our own selection, not from the
  model's `featuredImage` field — the model can no longer collide the two.
- `featuredImageCredit` and `images` are now written on the draft, so the cover
  carries the photographer attribution the Unsplash terms require and the body
  images feed the next brief's exclusion list.
- Tracking calls are made only for photos that actually reached the post.

Fallback order: Unsplash → curated pool → curated pool with repeats allowed
(logged). The curated pool remains the offline path and the source of the
blog's twelve evergreen thumbnails.

`functions/__tests__/unsplash.test.ts` pins 15 behaviours, including a
**cross-project parity check**: it reads `lib/server/unsplash.ts` and asserts the
size constants (1200×675), `content_filter: "high"` and the premium filter still
match the function copy. The two files cannot import each other (separate TS
projects), so the test is the guard.

---

## Gates measured

| Gate | Result |
|---|---|
| `npx tsc --noEmit` | clean |
| `npm --prefix functions run build` | clean |
| `npm run lint` | clean |
| `npm test` | **680 passed / 60 files** |
| `npm --prefix functions test` | **211 passed / 16 files** |
| `npm run build` | clean |
| `npm run sync:content-rules:check` | in sync |
| `npm run sync:thumbnails:check` | in sync (12 photos) |

Tests added/updated: `article-visuals.test.ts` (fixtures re-sized to the new
floors, new cases for repeats and for over-length), `prompt-contract.test.ts`
(`goodArticle()` grown to clear 1,500 words / 3 images / 4 kinds),
`ai-system-prompt.test.ts`, `functions/__tests__/content-rules.test.ts`
(assert the new contract text), `blog-content.test.ts` (new
`pickFeaturedImage` exclusion + `pickBodyImages` cases), and
`functions/__tests__/unsplash.test.ts` (new).

## What is not done

- **Google Ads volume still blocked** — `integrations/google-ads` `config` map is
  empty, unchanged by this pass. See `KEYWORD_INTELLIGENCE_2026-12-11.md`.
- **Backlink index not chosen** — there is no first-party backlink data source;
  this needs a paid provider decision (see the same doc).
- **No live post has been regenerated** at the new length yet. The 1,500–3,000
  band is verified against fixtures and the prompt text; the first Sunday
  synthesizer run on the deployed code is the real test.

# 2026-12-16 — React #418 hydration fix (post dates, forum relative time)

**Status:** deployed. Hydration fix commit `578a5dd` → App Hosting
`build-2026-12-16-005` (`rollout-2026-12-16-005` SUCCEEDED). Follow-up fix and
version bump `5ed6ef8` → `build-2026-12-16-007` (`rollout-2026-12-16-007`
SUCCEEDED), the code release currently serving. Docs-only pushes (`3693f49`
build 006, `fec44b0` build 008, and later doc commits) roll forward
automatically with the same bundle. Source maps uploaded for both releases
(558 files each; version `1.0.2` for the follow-up).

---

## What fired

Crashlytics new-issue alert `CPa16tbIh6rDtwE` at `2026-12-16T14:45:47Z`:

> Minified React error #418; args[]=text
> at r1 (https://creedava.com/_next/static/chunks/09tk3l8c5-hi9.js:1:57605)

The blog post **Human VA vs. AI Assistant: CreedaVA's Hybrid Power**
(`human-va-vs-ai-assistant-creedava-hybrid`) was published at
`2026-12-16T14:42:34.243Z` (Firestore `blog/kC3NMh6QdfN33gD3q07n`, status
`published`) and the page returned HTTP 200 with the full body — **the post did
not fail to publish**. Three minutes later the alert fired while the post page
was being viewed.

The chunk in the stack is the production `react-dom` runtime: offset `57605`
is `throwOnHydrationMismatch`, offset `58633` is
`prepareToHydrateHostTextInstance`, which calls it with `fromText = true` when
`textContent` differs from what the client rendered. `#418` + `args[]=text` is
therefore a **text-node hydration mismatch**, not a server or save failure.

## Root cause — post dates formatted in the browser's timezone

`formatDate()` was duplicated in:

- `app/(marketing)/news/[slug]/blog-post-content.tsx`
- `app/(marketing)/news/news-list.tsx`

and called `new Date(iso).toLocaleDateString(...)` with no `timeZone`. The
server renders in UTC; the browser formats in local time. The related post
*Ready to Grow? Contact CreedaVA Virtual Assistants Today!* has
`publishedAt = 2026-11-30T03:33:48.274Z`:

- Server HTML: `November 30, 2026`
- Browser in `America/New_York`: `November 29, 2026` (verified with Node:
  `TZ=UTC` vs `TZ=America/New_York`)

Every `/news` and `/news/[slug]` page that shows that date mismatched for any
negative-offset visitor. The new post's own date (`14:42Z`) was fine in US
timezones; it was the related card that tripped hydration.

## Fix

- New `lib/utils/blog-date.ts` — `formatPostDate()` pins `timeZone: "UTC"`.
  Both news components use it; the duplicated helpers were removed.
- New `lib/utils/relative-time.ts` — `timeAgo(date, labels, nowMs)` and
  `toDate(val)` shared by the forum components. `timeAgo` no longer calls
  `Date.now()` internally.
- Forum had the same class of bug: `/forum` and `/forum/[id]` are
  server-rendered (the live HTML contained `303d ago`) but `Date.now()` was
  read during render, so cached HTML (`revalidate = 300`) disagreed with the
  hydrated client whenever the minute/hour/day bucket flipped.
  - `lib/firebase/forum-server.ts` — `forumServerNow()` supplies the server
    render time.
  - `app/(marketing)/forum/page.tsx` and `app/(marketing)/forum/[id]/page.tsx`
    pass `initialNow={forumServerNow()}`.
  - `hooks/useHydratedNow.ts` — starts from `initialNow` (so the first client
    render matches the HTML), switches to `Date.now()` on mount and refreshes
    every 60 s. Prop threaded through `ForumContent` → `ForumList` and
    `ForumThreadContent` → `ThreadContent`.

## Verification

| Check | Result |
|---|---|
| `npx tsc --noEmit` | clean |
| `npm run lint` | clean |
| `npm run build` | succeeded |
| `npm test` | **742 passed / 68 files** (3 new test files, 7 new tests: `blog-date`, `relative-time`, `useHydratedNow`) |
| Live headless Chromium, `timezoneId: America/New_York`, `/news` + post page | HTTP 200, no `#418`/pageerror; dates render as `November 30, 2026` (UTC) |
| Live `/forum` HTML | contains `303d ago` and the serialized `initialNow`; hydration produces no `#418` |
| Live JS chunks | contain `timeZone:"UTC"` |

Not verified: Crashlytics side — the existing issue group `CPa16tbIh6rDtwE`
should stop receiving new events; confirm it goes quiet over the next day.

## Deploy

`git push` of `578a5dd` at `18:14Z` auto-created `build-2026-12-16-005`
(`source.codebase.hash = 578a5dd16628`), which reached `READY` and
`rollout-2026-12-16-005` `SUCCEEDED`. Source maps uploaded on the deployed
commit via `npm run crashlytics:sourcemaps` (firebase-tools 15.35.0, 558 files
uploaded, local maps deleted).

## Observation — fixed in follow-up

During live verification the browser's App Check token exchange returned 403
(`content-firebaseappcheck.googleapis.com/...:exchange`), so the client
Firestore read failed. That exposed a pre-existing behavior: on read failure
`ForumList.loadThreads()` set `threads` to `[]` and `ThreadContent.loadThread()`
set `thread` to `null`, replacing the server-rendered content with
"No posts yet" / "Thread not found".

**Fixed in follow-up commit `5ed6ef8`** (deployed as `build-2026-12-16-007`):
failed refetches now keep the already-rendered server content; only a
successful empty/not-found response clears it. `loadReplies` likewise keeps
replies instead of clearing them. Covered by
`__tests__/app/forum/forum-fallback.test.tsx` (2 tests). `package.json` and
`package-lock.json` bumped `1.0.1` → `1.0.2`, so Crashlytics labels this
release separately; source maps uploaded with `--app-version 1.0.2`.

Post-deploy live check in headless Chromium (`America/New_York`): `/forum`,
`/forum/tPYg3AO5YiyhSeALm2t0`, and the new post all return 200 with no
`pageerror`; even with the App Check exchange returning 403, the SSR thread
stays on screen after hydration (304d ago).

## Resolved 2026-12-18 — Crashlytics source maps keyed to different chunk names

**Severity:** should-fix. Found 2026-12-16 while verifying this deploy; fixed
2026-12-18 and re-uploaded for `1.0.6`.

The original note blamed `productionBrowserSourceMaps` for changing chunk
names. That was wrong. A plain flag-off local build also produced names the
live site did not serve — the local **build environment** was what differed.
Three facts, each verified by rebuilding until the flag-off names matched the
live HTML (measured 2026-12-18: 90/90 home chunks and 27/27 across `/`,
`/pricing`, `/services`, `/about`, `/contact`, `/blog`, `/news`, `/forum`,
`/login`, `/privacy`, `/terms`):

1. App Hosting sets the `NEXT_PUBLIC_*` variables from `apphosting.yaml`
   (`.env.local` has a different `NEXT_PUBLIC_ENABLE_APP_CHECK` and
   `NEXT_PUBLIC_RECAPTCHA_ENTERPRISE_SITE_KEY`, plus an empty VAPID key).
2. App Hosting injects `__FIREBASE_DEFAULTS__` into `@firebase/util`'s
   postinstall stub, so the live bundle inlines the web app config
   (`node_modules/@firebase/util/dist/postinstall.mjs` / `.js`).
3. App Hosting disables the Next image optimizer unless the config sets
   `images.unoptimized` to false — visible as `unoptimized:!0` in the live
   bundle's inlined `process.env.__NEXT_IMAGE_OPTS`.

Turning source maps on is a third, secondary effect: the `sourceMappingURL`
comment changes every chunk hash, and some chunks pick up `e.i(47167)`
(process polyfill) includes. So the two builds no longer share chunk names.

The fix is a two-build script (`scripts/upload-sourcemaps.mjs`, 2026-12-18):

- build 1 — matching env, source maps off → the chunk names production serves;
- build 2 — same env, `CRASHLYTICS_SOURCE_MAPS=true` → the `.js.map` files;
- pair the two builds chunk-by-chunk (content match, then an alignment that
  tolerates same-length minifier renames and the `e.i(47167)` include
  insertions — 78/90 paired by content, 12/90 by alignment, 90/90 total);
- translate each map's generated positions into the deployed chunk's line and
  column, stage `<deployed-name>.js` + `<deployed-name>.js.map`, upload with
  `--clean`.

Measured upload for `1.0.6`: 89 map objects `…-1.0.6-_next-static-chunks-<served-name>.js.zip`
in `firebasecrashlytics-sourcemaps-53722795216-us-central1`, every name
matching the deployed chunks and no duplicates. The one unmapped chunk is
`0cz1d0mv5g_q7.js` (the 112 KB polyfills bundle), which Turbopack emits
without a source map. Every aligned pair passes the translated-position check
(≥ 0.98; untranslated pairs collapse to ~0.04).

`next.config.mjs` gained `images.unoptimized: process.env.CRASHLYTICS_BUILD_MATCH === "true" ? true : undefined`
so only the map upload build sees the App Hosting optimizer default; deployed
builds are unchanged.

Auth note: the upload needs the Firebase CLI authenticated as an account with
access to `creeda-va` (the org's default login `info@guianegocios.net` gets
403).

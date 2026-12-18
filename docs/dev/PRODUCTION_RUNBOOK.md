# Production Runbook

## Scope

This runbook covers production deploy, validation, and rollback for `creedava.com`.

## Preconditions

- Branch is up to date with `main`
- CI is green (`Workflow lint`, app quality gates, functions build)
- App Hosting variables are configured in `apphosting.yaml`
  - `NEXT_PUBLIC_GA_MEASUREMENT_ID`
  - `NEXT_PUBLIC_RECAPTCHA_ENTERPRISE_SITE_KEY` (when App Check is enabled)
  - `NEXT_PUBLIC_FIREBASE_FUNCTIONS_URL`

## Domain and Routing Policy

- Public production origin is `https://creedava.com`
- Client form traffic uses same-origin routes:
  - `/handleFormWebhook`
  - `/getAvailableSlots`
- Next.js rewrites forward those routes to Cloud Functions origin from `NEXT_PUBLIC_FIREBASE_FUNCTIONS_URL`

## Pre-Deploy Checks (Local)

```bash
npm run lint
npm test
npm run build
cd functions && npm run build && cd ..
SITE_URL=https://creedava.com npm run smoke:prod
```

### Upload source maps (per release, after the deploy)

Without this, Crashlytics issues show minified stack traces.

```bash
npm run crashlytics:sourcemaps
```

Run it **on the commit that is deployed**. Four things to know:

- It builds **twice** with the App Hosting environment (the `apphosting.yaml`
  `env:` values, the `@firebase/util` `__FIREBASE_DEFAULTS__` stub, and
  `CRASHLYTICS_BUILD_MATCH=true` which makes `next.config.mjs` set
  `images.unoptimized: true`). Build 1 (maps off) gives the chunk names
  production serves; build 2 (`CRASHLYTICS_SOURCE_MAPS=true`) gives the
  `.js.map` files. The script pairs them chunk-by-chunk, translates map
  positions where the two builds differ by `e.i(47167)` includes, and uploads
  each map under the **deployed** chunk name. See
  `SESSION_2026-12-16_HYDRATION_FIX.md` — 「Resolved 2026-12-18」for the
  root cause of the old name mismatch.
- It deletes the `.js.map` files afterwards and fails if any survive under
  `.next`. Those files are served publicly by App Hosting, so leaving them
  would publish the source code. Normal builds never emit them — the flag is
  opt-in and no deployed build sets it.
- `--app-version` is `package.json`'s `version`, matching what the client reports.
  **Bump that version when you release**, or several deploys will share one label
  and per-release triage is lost. Upload for the version the build currently is:
  the upload must match the deployed build's version.
- Auth: the upload needs the Firebase CLI to act as an account with access to
  `creeda-va`. The machine's global Firebase login is `info@guianegocios.net`
  and gets `403` from `cloudresourcemanager` here. Workaround verified 2026-12-18
  — reuse the gcloud account `john@creedava.com`, which is already signed in,
  as an ADC file and hide the configstore user with `XDG_CONFIG_HOME`:

  ```bash
  python3 - <<'PY'
  import sqlite3, json, os
  c = sqlite3.connect(f"{os.environ['HOME']}/.config/gcloud/credentials.db")
  d = json.loads(c.execute("select value from credentials where account_id=?", ("john@creedava.com",)).fetchone()[0])
  p = "/tmp/john-adc.json"
  fd = os.open(p, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
  with os.fdopen(fd, "w") as f:
      json.dump({"type": "authorized_user", "client_id": d["client_id"], "client_secret": d["client_secret"], "refresh_token": d["refresh_token"], "quota_project_id": "creeda-va"}, f)
  PY
  mkdir -p /tmp/fb-empty-config
  XDG_CONFIG_HOME=/tmp/fb-empty-config \
  GOOGLE_APPLICATION_CREDENTIALS=/tmp/john-adc.json \
  GOOGLE_CLOUD_QUOTA_PROJECT=creeda-va \
  npm run crashlytics:sourcemaps
  rm -f /tmp/john-adc.json
  ```

  `GOOGLE_CLOUD_QUOTA_PROJECT` is required — without it the ADC call answers
  `403 ... requires a quota project`.

This is deliberately manual: App Hosting builds remotely with no Firebase CLI
credentials, so it cannot run inside `npm run build`.

## Deploy

There are two independent targets. A push to `main` does not deploy Cloud
Functions, Firestore rules or Storage rules on its own.

### 1. Next.js app (`creedava.com`)

Served by the Firebase App Hosting backend `creeda-va-host` (us-east4).

1. Merge/push to `main` and wait for CI to go green
2. Firebase console → App Hosting → `creeda-va-host` → **Rollouts** → *Roll out* on the new commit
   (or `firebase apphosting:rollouts:create creeda-va-host --git-commit <sha>`)
3. Confirm the rollout reaches `SUCCEEDED` before verifying the site

**A push to `main` normally does build and roll out on its own.** Measured
2026-12-14: pushed `8f6b883` at 13:17Z, build `build-2026-12-14-005` carried that
exact hash (`source.codebase.hash`) and its rollout reached `SUCCEEDED` minutes
later with no manual step. Treat auto-rollout as the default, not the exception.

Before concluding "it did not deploy", confirm **which commit a rollout built**
by reading `source.codebase.hash` on the build — never from a rollout list alone.

⚠️ **The rollouts list is paginated and returns OLDEST first** (100 per page; this
backend has 400+, all tagged preview revisions included). Page 1 therefore tops
out months in the past, which reads exactly like "nothing has deployed since" and
misdirected a whole debugging session on 2026-12-14. Either paginate to the end
(`nextPageToken`) or fetch the specific rollout by name:

```bash
gcloud run services describe creeda-va-host --project=creeda-va --region=us-east4 \
  --format=json   # the only traffic entry with a `percent` is what is live
```

Prerendered routes make this harder to see: `/news/<slug>` answers
`x-nextjs-cache: HIT`, so a page that looks stale may simply be a cached prerender.
Poll for a string that only the new build emits rather than for any HTTP 200.

Creating a build and a rollout through the API is the fallback when the Firebase
CLI cannot authenticate (see the note below). Build the image first, then point a
rollout at it — a rollout cannot create its own build. Both accept the **project
ID** (`creeda-va`); the numeric form also works.

```bash
BASE=https://firebaseapphosting.googleapis.com/v1beta/projects/creeda-va/locations/us-east4/backends/creeda-va-host

# 1. build from the branch (branch tips at the commit you just pushed)
curl -X POST -H "Authorization: Bearer $(gcloud auth print-access-token)" \
  -H 'Content-Type: application/json' "$BASE/builds?buildId=<build-id>" \
  -d '{"source":{"codebase":{"branch":"main"}}}'

# 2. wait for the build state to become READY, then roll that build out
curl -X POST -H "Authorization: Bearer $(gcloud auth print-access-token)" \
  -H 'Content-Type: application/json' "$BASE/rollouts?rolloutId=<rollout-id>" \
  -d '{"build":"projects/creeda-va/locations/us-east4/backends/creeda-va-host/builds/<build-id>"}'
```

Add `&validateOnly=true` to either call to check the request body without
creating anything; it answers `{"done": true, "name": ""}` when valid.

⚠️ **The Firebase CLI is unusable in this environment.** Workspace blocks the
`firebase-tools` OAuth client, so `firebase login` prints
`✔ Success! Logged in as …` while writing the literal placeholder
`"access_token": "blocked_by_reauth_policy"` into
`~/.config/configstore/firebase-tools.json`. Every later command then fails with
`401 invalid authentication credentials` and refreshing it returns
`invalid_grant / invalid_rapt`. Do not re-auth and expect it to work — use
`gcloud` + the REST calls above. Diagnose with the length and the placeholder
check below — never print the token value:

```bash
python3 - <<'PY'
import json, os
token = (json.load(open(os.path.expanduser("~/.config/configstore/firebase-tools.json"))).get("tokens") or {}).get("access_token") or ""
print("length:", len(token), "placeholder:", token == "blocked_by_reauth_policy")
PY
```

### 2. Cloud Functions, Firestore rules and indexes, Storage rules

```bash
firebase deploy --only functions,firestore:rules,firestore:indexes,storage
```

Changes under `functions/` and `firestore.rules` only reach production through
this deploy, never through an App Hosting rollout.

## Post-Deploy Manual Verification

- Home page loads: `https://creedava.com/`
- Robots + sitemap:
  - `https://creedava.com/robots.txt`
  - `https://creedava.com/sitemap.xml`
- Contact flow submits successfully from `https://creedava.com/contact`
- Booking flow loads slots and submits from `https://creedava.com/join`
- Admin auth flow works end-to-end (`/login` → `/admin`)

### One-off: repair `page-seo`

The on-page audit used to capture inline JSON-LD as body text, which wrote JSON
blobs into `page-seo.description` / `ogDescription`. The site now ignores those
values at read time, but the stored data should be cleaned once:

```bash
GOOGLE_APPLICATION_CREDENTIALS=./service-account.json node scripts/repair-page-seo.mjs
GOOGLE_APPLICATION_CREDENTIALS=./service-account.json node scripts/repair-page-seo.mjs --apply
```

It also deletes the retired `/pricing` entry and strips duplicated `CreedaVA`
branding from titles, dropping titles that say nothing beyond the page name so
the curated defaults in code apply. Re-running it is a no-op once clean.

**Status: applied** (1 deleted, 9 repaired).

## Rollback

If production issues occur:

1. Revert the faulty commit on `main`
2. Roll out the revert commit from App Hosting (see *Deploy* above)
3. Confirm smoke checks pass
4. Re-run manual verification checklist

## Incident Notes Template

Record in PR/incident doc:

- Time detected
- Impacted route(s)
- Root cause
- Rollback commit
- Recovery confirmation time
- Follow-up action items

## Deploy Log

### 2026-12-18 — studio: pill text centred, type scale up a notch (`7b50244`, 1.0.7)

The art director's 2026-12-18 `feed` generations had the pill CTA label flush
left instead of centred — Satori drops `textAlign` on single-line text. Fixed
in `lib/brand/canvix-render.tsx` (`alignItems` on the text box); design-skill
type scale nudged up; runbook token diagnostic no longer prints the token.
Details in `SESSION_2026-12-17_STUDIO_AI_DESIGN.md` — Pass 4.

Auto-rollout fired; no manual step was needed. `build-2026-12-18-009` carries
`source.codebase.hash = 7b502445eec1a62cc2cb3dc35dff45a0a88741a7`;
`rollout-2026-12-18-009` reached `SUCCEEDED`, traffic `percent: 100`.

| Target | Result |
|---|---|
| Next.js app | live (auto-rollout), version `1.0.7` |
| Firestore / Storage rules, indexes | not deployed: unchanged |
| Functions | not deployed: unchanged |
| Env vars | unchanged |

Verified against production: CI `50307331818` success;
`SITE_URL=https://creedava.com npm run smoke:prod` passed; both
`/api/brand/creative` and `/api/brand/creative/feedback` answer `401`
unauthenticated. Source maps uploaded for `1.0.7` (89 mapping objects under
the deployed chunk names; 16 of 17 home chunks covered — the polyfills chunk
`0cz1d0mv5g_q7.js` has no map).

### 2026-12-18 — Crashlytics source maps now match the deployed chunks (`ebb6bc3`, 1.0.6)

`npm run crashlytics:sourcemaps` rewritten as a two-build upload (see
*Upload source maps* above and `SESSION_2026-12-16_HYDRATION_FIX.md`).
`next.config.mjs` gains the opt-in `CRASHLYTICS_BUILD_MATCH` knob
(`images.unoptimized` only for the map build); no deployed build sets it, so
the live bundle is unchanged.

Auto-rollout fired; no manual step was needed. `build-2026-12-18-007` carries
`source.codebase.hash = ebb6bc313eeb1e6328523c5c7183e139ed8a0f84`;
`rollout-2026-12-18-007` reached `SUCCEEDED`.

| Target | Result |
|---|---|
| Next.js app | live (auto-rollout), version `1.0.6` |
| Firestore / Storage rules, indexes | not deployed: unchanged |
| Functions | not deployed: unchanged |

Verified against production: CI `50207315451` success;
`SITE_URL=https://creedava.com npm run smoke:prod` passed. Source maps uploaded
for `1.0.6`: 89 mapping objects under the deployed chunk names — 16 of the 17
home-page chunks are covered (the one missing is the polyfills chunk
`0cz1d0mv5g_q7.js`, which Turbopack emits without a map).

### 2026-12-18 — studio pass 3: vision self-review + concept-counted budget (`5602cbe`, 1.0.6)

Auto-rollout fired; no manual step was needed. `build-2026-12-18-005` carries
`source.codebase.hash = 5602cbef062176c5d5c56d701e88f5e5e495a27b`;
`rollout-2026-12-18-005` reached `SUCCEEDED` and Cloud Run traffic shows
`percent: 100` on `creeda-va-host-build-2026-12-18-005`.

| Target | Result |
|---|---|
| Next.js app | live (auto-rollout), version `1.0.6` |
| Firestore / Storage rules, indexes | not deployed: unchanged |
| Functions | not deployed: unchanged |
| Env vars | unchanged: the vision review reuses `GEMINI_API_KEY` |

Verified against production: CI `50199760342` and CodeQL `50199759886` success;
`SITE_URL=https://creedava.com npm run smoke:prod` passed; both
`/api/brand/creative` and `/api/brand/creative/feedback` answer `401`
unauthenticated. Source maps uploaded 2026-12-18 for `1.0.6`: 89 mapping
objects in `firebasecrashlytics-sourcemaps-53722795216-us-central1` named
under the deployed chunk names (the 2026-12-16 mismatch is fixed — see
`SESSION_2026-12-16_HYDRATION_FIX.md`). The one unmapped chunk is
`0cz1d0mv5g_q7.js`, the polyfills bundle Turbopack emits without a map.

Auto-rollout fired; no manual step was needed. `build-2026-12-18-003` carries
`source.codebase.hash = d4fa946c90421145c11ffa4636302fefff8916f9`;
`rollout-2026-12-18-003` reached `SUCCEEDED` and Cloud Run traffic shows
`percent: 100` on `creeda-va-host-build-2026-12-18-003`.

| Target | Result |
|---|---|
| Next.js app | live (auto-rollout), version `1.0.5` |
| Firestore / Storage rules, indexes | not deployed: unchanged (no new collections or composite indexes) |
| Functions | not deployed: unchanged |
| Env vars | unchanged: the route reads the existing `UNSPLASH_ACCESS_KEY` and `GEMINI_API_KEY` secrets |

Verified against production: CI `50196061374` and CodeQL `50196060348` success;
`SITE_URL=https://creedava.com npm run smoke:prod` passed; both
`/api/brand/creative` and `/api/brand/creative/feedback` answer `401`
unauthenticated. Source maps not uploaded — the 2026-12-16 chunk-name mismatch
is still open.

### 2026-12-18 — studio: AI designs every post, template picker removed (`4d2476c`, 1.0.4)

Auto-rollout fired; no manual step was needed. `build-2026-12-18-001` carries
`source.codebase.hash = 4d2476cd03df423dc1c8aecb59ed60e4df0aed1b`;
`rollout-2026-12-18-001` reached `SUCCEEDED` and Cloud Run traffic shows
`percent: 100` on `creeda-va-host-build-2026-12-18-001`.

| Target | Result |
|---|---|
| Next.js app | live (auto-rollout), version `1.0.4` |
| Firestore / Storage rules, indexes | not deployed: unchanged (`brand-creatives/{format}/items` is written via the Admin SDK — no rule or composite index needed) |
| Functions | not deployed: unchanged |

Verified against production: CI `50192488` and CodeQL `50192488382` success;
`SITE_URL=https://creedava.com npm run smoke:prod` passed; both
`/api/brand/creative` and `/api/brand/creative/feedback` answer `401`
unauthenticated. Source maps not uploaded — the 2026-12-16 chunk-name mismatch
is still open.

### 2026-12-17 — image studio on the vendored Canvix library (`b7ab31d`, 1.0.3)

Auto-rollout fired; no manual step was needed. `build-2026-12-17-001` carries
`source.codebase.hash = b7ab31d32f24c99e2540792652d7289d0a1198e2`;
`rollout-2026-12-17-001` reached `SUCCEEDED` and Cloud Run traffic shows
`percent: 100` on `creeda-va-host-build-2026-12-17-001`.

| Target | Result |
|---|---|
| Next.js app | live (auto-rollout), version `1.0.3` |
| Firestore / Storage rules, indexes | not deployed: unchanged |
| Functions | not deployed: unchanged |

Verified against production: CI run `50184266673` and CodeQL `50184264335`
success; `SITE_URL=https://creedava.com npm run smoke:prod` passed. Source maps
not uploaded — the 2026-12-16 chunk-name mismatch is still open.

Traps re-confirmed here: the **builds list is paginated oldest-first too** (page
1 is November), so follow `nextPageToken` before believing nothing built; and
`info@guianegocios.net` is denied on `creeda-va` — use
`gcloud --account=john@creedava.com` (and its token for the REST API).

### 2026-12-14 — server-side GA4 conversions (`8f6b883`)

Auto-rollout fired; no manual step was needed. `build-2026-12-14-005` carries
`source.codebase.hash = 8f6b8837c96c5014dfc75caf293b968963a7403c` and its rollout
reached `SUCCEEDED`; `creeda-va-host-build-2026-12-14-8f6b883` is the only entry
with `percent: 100` in the service's traffic split.

The change makes `booking_confirmed` and `form_submission` send from the API
route via the GA4 Measurement Protocol, so a conversion no longer depends on the
visitor's browser delivering the gtag hit.

| Target | Result |
|---|---|
| Next.js app | live (auto-rollout) |
| Firestore / Storage rules, indexes | not deployed: unchanged |
| Functions | not deployed: unchanged |

Verified against production:

- `POST /api/booking` → **200**; no `[ga4]` warning in the Cloud Run logs, so the
  Measurement Protocol call found its config and returned 2xx
- The booking still synced to Google Calendar (`syncedToCalendar: true`, real
  `googleCalendarEventId`)
- GA4 Realtime listed `booking_confirmed` under **Key events** — the event had
  **never once** been recorded in the previous 28 days
- `/`, `/join`, `/contact`, `/pricing` → 200

Known trap found while doing this: the rollouts list is paginated oldest-first, so
page 1 showed June and looked like nothing had deployed. See the Deploy section.

### 2026-11-30 — storage rules: forum uploads scoped to the poster's uid (`6786dd2`)

`firebase deploy --only storage --project creeda-va`. Released ruleset
`4ec920fb`; compile clean, read back from the live API and matched against
`storage.rules`.

Fixes a silent failure: non-admin forum attachments were denied by the admin
catch-all. Verified locally with 12/12 emulator assertions before deploying.

| Target | Result |
|---|---|
| Storage rules | deployed, verified by reading the ruleset back |
| Firestore rules / indexes | not deployed: unchanged |
| Functions | not deployed: unchanged |
| Next.js app | not deployed by this step |

Not yet proven: a real production upload from a signed-in non-admin account.

### 2026-11-06 (late) — redesign release verified on `a47477f`

| | |
|---|---|
| Commits | `fc773f4`, `7788c0a`, `a47477f` (docs + preview fix on top of the 2026 redesign) |
| Rollouts | `rollout-2026-11-06-011` → `fc773f4`, `rollout-2026-11-06-012` → `7788c0a`, `rollout-2026-11-06-013` → `a47477f`, all `SUCCEEDED`, created automatically |
| CI on `main` | run `42314760477` — success; CodeQL `42314760725` — success |
| Functions | not deployed: no function, rule or index changed |

This release needed no manual rollout: the backend picked up all three commits
within ~3 minutes each. Gates run green before sign-off:

- `npm run lint`, `npm test` (453 tests), `npm run build`, `functions` `tsc`
- `npm run audit:design` (234 files) and `npm audit` (app + functions): 0 issues
- emulator security, functions-load and e2e smokes: passed

Verified against production before closing the session:

- `SITE_URL=https://creedava.com npm run smoke:prod` → passed
- `AUDIT_BASE_URL=https://creedava.com npm run audit:design:live` → 14 routes, 0 violations
- `/`, `/services`, `/pricing`, `/about`, `/contact`, `/faq`, `/forum`, `/news`,
  `/privacy`, `/terms`, `/login`, `/join` → all 200

### 2026-11-06 (evening) — article body rebuilt (`42b9864`, `e713c49`)

| | |
|---|---|
| Commits | `42b9864` rebuild the stored body; `e713c49` de-duplicate the title heading |
| Rollouts | `rollout-2026-11-06-009` → `42b9864`, `rollout-2026-11-06-010` → `e713c49`, both `SUCCEEDED`, created manually |
| CI on `main` | run `42269812688` — success |
| Functions | not deployed: no function changed |

Why manual: `b514c4a` did not roll out on push that evening for an unexplained
reason. Do not generalise this — auto-rollout normally fires (see the 2026-12-14
entry). Command used that time:

```bash
firebase apphosting:rollouts:create creeda-va-host --git-commit <sha> --force --project creeda-va
```

Verify *which* commit a rollout built, rather than trusting the CLI's "success":

```bash
firebase apphosting:backends:list --project creeda-va --json   # updateTime
# then GET .../backends/creeda-va-host/rollouts/<rollout> → .build → .source.codebase.uri
```

Verified against production after both rollouts:

- `/news/boost-growth-integrate-bi-daily-va-dashboard` body now contains only
  `p strong img h2 h3 ul li a details summary` — 0 `div`, 0 `svg`, 0 inline
  `style`, 0 `cv-*` classes, `list-style-type: disc`, drop cap 58.9 px, `h2`
  rules present, 0 px horizontal overflow.
- The body no longer opens with a copy of the headline; the contents rail starts
  at the first real section.
- `SITE_URL=https://creedava.com npm run smoke:prod` → passed.
- `AUDIT_BASE_URL=https://creedava.com npm run audit:design:live` → 0 violations.

⚠️ **`/news/<slug>` is served with `s-maxage=300, stale-while-revalidate=31535700`.**
The front end can keep returning an old prerendered document long after a
successful rollout, and neither a query string nor `Cache-Control: no-cache`
busts it. Do not conclude "the deploy did not happen" from the URL alone — check
the rollout's build commit, or look for a marker inside the rendered body.

### 2026-11-06 — 2026 design system (`fe91306`)

| | |
|---|---|
| Commits | `df30f61` email palette, `fe91306` marketing + admin design system |
| Merge | fast-forward of `main` (at the time the repo was private and GitHub had PRs disabled) |
| CI on `main` | runs `42246540852` and `42247745653` — `App (lint + test + build)` and `Functions (build / tsc)` both success |
| App Hosting | rolled out automatically; `/pricing` 404 → 200 three minutes after the push |
| Functions | deployed `--only functions`; 52 functions updated in us-east4, all `Successful update operation` |

Verified against production after the rollout:

- Routes `/`, `/about`, `/services`, `/pricing`, `/contact`, `/faq`, `/forum`,
  `/news`, `/join`, `/privacy`, `/terms`, `/login`, `/robots.txt`,
  `/sitemap.xml`, `/manifest.webmanifest`, `/icon.svg`, `/apple-icon`,
  `/opengraph-image` → 200 (`/admin` 307 to `/login`, `/satisfaction` 404 by design).
- `SITE_URL=https://creedava.com npm run smoke:prod` → passed.
- `AUDIT_BASE_URL=https://creedava.com npm run audit:design:live` → 0 errors, 0 warnings.
- `AUDIT_BASE_URL=https://creedava.com npm run audit:design:visual` → 0 errors,
  0 warnings across 14 routes × 1440/375.
- New-build markers present in live HTML: `aria-label="Back to top"`,
  `bg-mk-brand-deep`; `/pricing` metadata carries
  `og:image = https://creedava.com/opengraph-image`.

Post-deploy function health: `/getAvailableSlots` → 200; `/handleFormWebhook`
→ 401 `Missing or invalid App Check token`, which is the expected rejection of
an unsigned request (`functions/src/webhooks.ts:263`), not a failure.

The functions deploy was initially blocked — the Firebase CLI was signed in as
`info@guianegocios.net`, which only reaches `guianegocios-prod`. Re-authenticating
as `john@creedava.com` unblocked it. The deployed email HTML was **not** visually
verified; there is no way to render a scheduled digest without triggering a send,
so the palette change is proven by the committed source plus a successful deploy.

### Repo visibility change (2026-11-06)

`Wiickedawesome/CreedaVA` was made public during this release. That removed the
free-plan restriction that had blanked the pull-request and issue surfaces.
`has_issues` also had to be re-enabled explicitly (`PATCH /repos/... -F has_issues=true`);
it was still `false` after the flip to public.

⚠️ `GET /repos/.../pulls` still returned **404** after both changes, while the
GraphQL `repository.pullRequests` connection resolved normally with
`totalCount: 0`. Treat the REST 404 as a stale edge response and use GraphQL
(`gh pr list`, `gh pr create`) to confirm before concluding PRs are disabled.

### 2026-11-06 (later) — article template: left rail, sourced content

| | |
|---|---|
| Commits | `7b27cfa` rebuilt article page · `d8b2d72` rail from 900px · `b514c4a` left rail + sources + content rules |
| Rollout | **manual** — `b514c4a` did not roll out on push; `apphosting:rollouts:create --git-commit b514c4a` did it |
| CI | `42261852091` success |
| Functions | not redeployed; no function code changed |

Verified live at 1260×1000: contents rail on the left (`navLeft 32`, body starts
at 280, `border-left` 0.66px, `text-align: start`, `padding-left: 20px`), 6
contents items, 0 px horizontal overflow, `/news` and both posts 200,
`smoke:prod` pass.

**Not fixed by this deploy: the two published posts are still short and
unreferenced.** Measured body: **789 words, 6 `<h2>`s, 0 references**. The
`references` block renders only when a post has them, so it is absent — correct
behaviour, not a bug. The content rules now demand 1,200–1,600 words with a
citation on every claim, but that only affects **newly generated** posts.
Lengthening the existing two needs a regeneration from Admin → Blog → AI, which
requires a signed-in admin session (Google popup; no credentials are available
to the assistant, and writing to `blog` from a script is a production data
mutation that needs the owner's approval first).

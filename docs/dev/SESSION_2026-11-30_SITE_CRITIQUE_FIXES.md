# Session Record — 2026-11-30 site critique → approved fixes

**Scope:** owner-requested critique of creedava.com (homepage, pricing, mobile),
followed by an 8-item disposition list. Items 1/4/5/8 approved and applied;
2 deferred by owner; 3 proposal-only; 6/7 investigated and **proven not bugs**.

**State:** ✅ **SHIPPED AND LIVE.** `origin/main` = `78defc6`. App Hosting
build `build-2026-12-01-004` (commit `78defc6231c9`), functions deployed,
`smoke:prod` 5/5, CI + CodeQL green, 0 Dependabot alerts. Full evidence table
under "DEPLOYED — final state" below.

Gates: `tsc --noEmit` clean (app + functions) · eslint clean · **665 app /
158 functions tests** · `npm run build` OK · `audit-design-system.mjs` (static)
PASS · `npm audit` 0 vulnerabilities (both packages).

---

## Corrections to the critique (false findings retracted)

The original critique listed 8 issues. Two did not survive measurement. Both
were artifacts of the **embedded VS Code browser**, which blocks
`google.com/recaptcha/enterprise/*` (`ERR_ABORTED`). App Check is **ENFORCED**
on Firestore (verified via `firebaseappcheck.googleapis.com/v1beta/projects/creeda-va/services`),
so that browser gets no App Check token and its Firestore writes 403.

| Critique item | Verdict | Evidence |
|---|---|---|
| #6 "Analytics writes denied by rules" | **NOT A BUG** | Deployed ruleset `b5914fae-4c1b-45c2-aafb-48a06dda7a47` diffed against local `firestore.rules` → **byte-identical**. Production `analytics` collection queried via REST: 41 recent events from `/`, 9 from `/pricing`, 5 from `/contact`, all landing (incl. this session's own page views). Real visitors write fine. |
| #7 "Mobile hamburger intercepted by ES pill" | **NOT A BUG** | Interception repro'd only in the embedded browser at a phantom viewport (`innerWidth` 283 while 390 requested). Measured rects show no overlap (ES pill right edge 204, burger left edge 212); programmatic click opens the menu; source has correct `onClick`, focus trap, `aria-expanded`. Mobile full-page render: no overflow. |

**Lesson:** the embedded browser's console errors are not production evidence
when they involve reCAPTCHA/App Check. Verify against the Firestore data or a
real browser before filing.

## Applied fixes (approved items 1, 4, 5, 8)

### #4 — CTA funnel unified on `/join` (was split `/join` vs `/contact`)
- `components/marketing/home/hero.tsx`: primary CTA `/contact` → `/join`;
  analytics id `home_hero_contact` → `home_hero_join` (no other consumer —
  grep-verified; historical Firestore events keep the old id).
- `app/(marketing)/pricing/pricing-content.tsx`: all three plan-card
  "Get a quote" CTAs `/contact` → `/join`.
- Already on `/join` and untouched: navbar Get Started, home closing,
  handoff picker, pricing hero + closing.
- Deliberately NOT swept: `/contact` page's own CTAs, service-detail
  "Contact Us" links (different intent: open intake vs booking), FAQ copy
  pointing at the Contact page (still valid — the page exists).

### #1 — quote-only pricing kept; expectation-setting added
No prices added (owner decision; also enforced by admin AI guardrails).
New line under the plan cards, both locales:
- `lib/i18n/en.ts` / `es.ts`: `pricing.plansQuoteNote` — tells the visitor
  the number arrives at the free consultation, before any commitment.
- Rendered in `pricing-content.tsx` directly under `plansNote`.

### #5 — Sign In moved from navbar to footer Company column
- `components/layout/navbar.tsx`: desktop + mobile Sign In links removed.
- `components/layout/footer.tsx`: `companyHrefs` gained
  `{ href: "/login", key: "signIn" }`. Target is **`/login`**, not `/admin`
  (proxy redirects unauthenticated `/admin` → `/login` anyway; linking
  directly skips a hop and reads honestly).
- `companyLinks.signIn` added to en ("Sign In") + es ("Iniciar Sesión").
- `t.nav.signIn` key kept — `__tests__/lib/i18n/dictionaries.test.ts`
  requires it and other surfaces may use it.

### #8 — unused preload warning eliminated
- Navbar logo `next/image`: `priority` → `loading="eager"` +
  `fetchPriority="high"`. `priority` is deprecated in Next 16 (bundled docs:
  `node_modules/next/dist/docs/01-app/03-api-reference/02-components/image.md`)
  and emitted the `<link rel=preload as=image>` the console warned about.
  Verified in served build HTML: **0** preload links for the mark; img carries
  `fetchPriority="high" loading="eager"`.
- NOT touched: `news-list.tsx` / `blog-post-content.tsx` `priority` on hero
  photos — those are genuine LCP candidates where preload is correct.
  (They are deprecated-prop users too; a separate sweep can rename them to
  `preload` if desired.)
- The second warning (`0nwtmbtaicw9b.css` preloaded-unused) is emitted by
  Next's own client-navigation machinery, not app code — left alone.

## Verification (measured, local production build via `npm start`)

| Check | Result |
|---|---|
| mark preload links in `/` HTML | 0 |
| logo img `fetchPriority="high"` | present |
| `href="/admin"` inside `<header>` | 0 |
| footer `href="/login">Sign In` | 1 |
| hero `href="/join">Get started` | 1 |
| pricing `href="/join">Get a quote` | 3 |
| quote note in `/pricing` HTML | present |

## Open items found during verification (NOT fixed — awaiting approval)

1. ✅ **FIXED + DEPLOYED 2026-12-01T02:23Z (owner approved).**
   `announceSitemapOnBlogPublish` OOMed at 256MiB (13 ERROR entries since
   2026-11-29). `functions/src/seo/sitemap-announce.ts` → `memory: "512MiB"`.
   Functions gates: tsc clean, 158/158 tests. Deployed single-function
   (`firebase deploy --only functions:announceSitemapOnBlogPublish`), verified
   via REST: `availableMemory: 512Mi`, state ACTIVE, updateTime
   2026-12-01T02:23:32Z. Not yet committed.
2. `seoagentrun` logged 2× "Invalid request, unable to process" (2026-11-30)
   — callable invoked with a bad payload; not diagnosed further.
3. Owner item #2 (social proof) deferred until real customers/reviews exist.
4. Owner item #3 (stats band): **owner decided to LEAVE AS IS** until real
   customers exist — honesty policy. Do not re-propose fabricated outcomes.
5. 🔴 **NEW (admin review): dashboard renders false zeros on fetch failure.**
   `app/(admin)/admin/page.tsx:106-115` destructures only `data`/`loading` from
   `useCollection`, dropping `error`. Reproduced live in the owner's signed-in
   tab: with leads/customers/bookings reads failing, dashboard showed
   "Total Leads 0 · Pending Bookings 0 · No recent activity" while `/admin/leads`
   correctly showed "— unavailable" + retry. Earlier in the same session the
   same dashboard showed the true values (20 leads, 4 pending bookings).
   `useCollection` already exposes `error` — the fix is to consume it.
   Analytics page shows a failure banner but still renders 0-value cards
   underneath. NOT fixed — awaiting approval.

## Admin review status

**Reviewed live 2026-12-01 in the owner's signed-in shared tab** (supersedes
the earlier "cannot review" note — a fresh sign-in is impossible in the
embedded browser, but an existing session works). Screenshots + accessibility
snapshots taken of dashboard, leads, analytics, blog, bookings, settings, and
the SEO Agent (Agent / Recent runs).

Caveat: this browser's App Check token is intermittently unavailable
(reCAPTCHA blocked), so some Firestore reads fail here that succeed in a
normal browser. That environmental failure is what exposed the false-zero
dashboard bug — the bug is in the app's error handling, not the environment.

## SEO Agent review (2026-12-01)

Reviewed source + live run history (30 runs). The agent itself is sound — the
lock/cursor logic was already hardened on 2026-11-25 and `LoadError`/dash
handling was already correct there. Three real defects found:

1. **`seoAgentMonRanks` (rank-history) had no `memory`/`timeoutSeconds`** while
   all seven siblings set `memory` + `timeoutSeconds: 540`. It inherited the
   60s default. Measured: the 2026-11-30 04:30 run was still `in-progress`
   42 hours later — the instance was killed before writing a terminal status.
   Fixed to 1GiB / 540s. **Deploy pending (see blocker).**
2. **`serp-analysis` runs weekly but was absent from the rotation UI**, so the
   page said "Eight skills" while nine fired. Added to `SKILLS` and to
   `SeoAgentSkill` in `lib/firebase/cloud-functions.ts`; copy now says nine.
3. **A killed run rendered as "In Progress" forever.** `displayStatus()` now
   reports `stalled` (error variant) for an `in-progress` run older than the
   1-hour lock window. It is a display fix only — no data is rewritten.

Observed healthy: 19 runs / 17 completed in 7 days, keyword-gaps 21 findings
on 30 queries, backlinks chunking at the 80-query cap (`partial` with a
persisted cursor, which is the designed behaviour, not a failure).

## Credential outage — happened, then RESOLVED 2026-12-01T22:5xZ

Both CLIs briefly expired mid-session (`firebase deploy` → "credentials are no
longer valid"; `gcloud auth print-access-token --account john@creedava.com` →
"cannot prompt during non-interactive execution"). Everything was committed and
pushed during the outage; the owner re-authed and the deploys completed.

⚠️ **Diagnostic trap hit during this outage:** `gcloud auth print-access-token`
prints a *long error string* on failure, so `${#TOKEN}` length checks give a
false "ok". Real Google access tokens start with **`ya29.`**, not `ey` (that is
the JWT prefix).

## Dependabot — 3 advisories cleared (`78defc6`)

GitHub reported 2 (the same advisory in both manifests); `npm audit` saw one
more that Dependabot had not surfaced. All three fixed by override bumps:

| Package | Was | Now | Advisory | Severity | Reached via |
|---|---|---|---|---|---|
| `glob` | 14.0.3 | **14.0.7** | GHSA-qxr8-q827-836c / CVE-2026-137196 — `ignore` patterns lack the `braceExpandMax` limit | moderate | `@lhci/cli`, `lighthouse → @sentry/node`, `linkinator`; functions: `google-gax → rimraf` |
| `cross-spawn` | 7.0.6 | **7.1.2** | GHSA-ghv9-86vm-4v8m — command injection on Windows batch spawning | **critical** | `eslint` |
| `websocket-driver` | 0.8.0 | **0.8.3** | GHSA-7487-9gcw-9w8w / GHSA-v674-7268-hvqh — memory exhaustion from buffering | high | app `firebase → @firebase/database → faye-websocket`; functions `firebase-admin → database-compat` |

Fixed in **both** root and `functions/` manifests. Range compatibility checked
before bumping (`eslint` wants `cross-spawn ^7.0.6`; `faye-websocket` wants
`websocket-driver >=0.5.1`).

**Result:** `npm audit` → **0 vulnerabilities** in both packages; GitHub
Dependabot open alerts → **0** (API-verified after push).

⚠️ Gotcha: `npm install --package-lock-only` updated the lockfiles but left the
stale tree in `node_modules`, so `npm ls`/`node -e require(...)` kept reporting
the OLD versions. Only `npm ci` proved the real tree.

## DEPLOYED — final state 2026-12-01T23:1xZ

| Item | Evidence |
|---|---|
| `c2d6776` (marketing + admin + agent) | pushed, CI **success** (run `46764198130`), CodeQL success |
| `0ac1132` (docs) | pushed, CI **success** (run `46764198130` chain) |
| `78defc6` (deps) | pushed, CI **success** (run `46765586822`, 2m13s), CodeQL success (49s) |
| `announceSitemapOnBlogPublish` 512MiB | deployed 02:23Z, `availableMemory: 512Mi` |
| `seoAgentMonRanks` 1GiB / 540s | deployed 23:0xZ, API-verified `1024Mi / 540 / ACTIVE` |
| App Hosting rollout | `build-2026-12-01-004` **SUCCEEDED**, build `78defc6231c9` (READY) |
| `npm run smoke:prod` | 5/5 OK (`/`, robots, llms.txt, sitemap, manifest), `/api/session` 401 as designed |
| GitHub Dependabot open alerts | **0** |

**Auto-rollout DID fire** for all three pushes this time (22:51, 22:52, 23:00
rollouts), unlike older notes — the manual `--force` rollout on top was
harmless but redundant.

### Live verification (fetched from creedava.com after the rollout)

| Check | Result |
|---|---|
| `<link rel=preload href="/creedava-mark.svg">` | **0** (warning gone) |
| logo `<img>` has `fetchPriority="high"` | yes |
| `href="/admin"` inside `<header>` | 0 |
| footer `href="/login">Sign In` | 1 |
| hero `href="/join">Get started` | 1 |
| `/pricing` `href="/join">Get a quote` | **3** (`/contact` variants: 0) |
| quote note text on `/pricing` | present |

⚠️ Counting trap: `grep -c` counts *lines*, and the HTML is minified onto few
lines — use `grep -o … | wc -l` for occurrence counts.

## Deploy checklist (when approved)

1. Commit + push the 6 files.
2. App Hosting: auto-rollout normally fires on push. If a build does not appear,
   force one rather than assuming it is broken:
   `firebase apphosting:rollouts:create creeda-va-host --git-commit <sha> --force --project creeda-va`
   (that CLI is blocked in this environment — `PRODUCTION_RUNBOOK.md` has the
   working `gcloud` + REST equivalent)
3. Verify via App Hosting API build commit, not via cached page HTML.
4. No functions deploy needed for these 6 files (the OOM fix is separate).
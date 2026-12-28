# Admin + backend audit — 2026-12-14

Worktree: `/home/wicked/Projects/CreedaVA-audit` (branch `audit/2026-12-14`, HEAD `5597832`).
Main working tree untouched. Audit findings recorded here were FIXED in this worktree —
see **Fixes applied (2026-12-14)** at the bottom for the change list and verification.

## Automated checks (baseline, before fixes)

| Check | Result |
|---|---|
| `tsc --noEmit` (root) | exit 0 |
| `tsc --noEmit` (`functions/`) | exit 0 |
| `vitest run` (root) | 63 files, 725 tests, all pass |
| `vitest run` (`functions/`) | 25 files, 302 tests, all pass |
| `eslint .` | 0 errors, 2 warnings (`__tests__/lib/utils/text-chunks.test.ts` unused import; `scripts/restore-spanish.mjs` unused `PROJECT`) |
| `npm audit --omit=dev` (root) | 0 vulnerabilities |
| `npm audit --omit=dev` (`functions/`) | 4 moderate — `css-what` deeply-nested-selector stack overflow, pulled in via `cheerio` |

## Automated checks (after fixes, this session)

| Check | Result |
|---|---|
| `tsc --noEmit` (root) | exit 0 |
| `tsc --noEmit` (`functions/`) | exit 0 |
| `vitest run` (root) | 64 files, 732 tests, all pass |
| `vitest run` (`functions/`) | 26 files, 305 tests, all pass |
| `eslint .` | 0 errors, 0 warnings |
| `npm audit --omit=dev` (root) | 0 vulnerabilities |
| `npm audit --omit=dev` (`functions/`) | 0 vulnerabilities (`css-what` overridden to 8.1.0) |
| `npm run smoke:emulator:forum-rules` | 15/15 assertions pass |
| `npm run smoke:emulator:security` | pass (incl. 401 without/with wrong API key) |
| `npm run smoke:emulator:e2e` | pass (webhook API key sent) |

## BLOCKERS

### B1 — Stored XSS: raw inbound e-mail HTML rendered in the admin inbox
- `functions/src/inbox.ts:185` stores `bodyHtml` from the Gmail payload verbatim (no sanitising).
- `app/(admin)/admin/emails/page.tsx:828` renders it with `dangerouslySetInnerHTML`
  (`selectedInbox.bodyHtml || selectedInbox.bodyText || selectedInbox.preview`).
- Any external sender can e-mail `contact@`/`admins@` and get markup executed
  in the admin's origin (event handlers, `javascript:` links, etc.), with the
  admin's Firebase client session and cookie available to the script.
- Same class, second sink: `app/(admin)/admin/emails/page.tsx:275` — `openCompose(replyTo)`
  embeds raw `replyTo.bodyHtml` inside the editable compose body, which the
  `RichTextEditor` preview then renders with `dangerouslySetInnerHTML`.
- Fix: sanitise `bodyHtml` before it leaves `parseGmailMessage` (or at render),
  using an allowlist (no scripts, no event handlers, http(s)/mailto links only).

### B2 — Stored XSS: forum JSON-LD serialised without `<` escaping
- `app/(marketing)/forum/[id]/page.tsx:68–84`: `JSON.stringify(forumPostingJsonLd({ title, content … }))`
  injected into `<script type="application/ld+json">` via `dangerouslySetInnerHTML`.
- `firestore.rules:229–241` lets any authenticated user create a thread
  (title ≤ 200 chars, content ≤ 20 000 chars) with arbitrary text.
- A title/content containing `</script><script>…` breaks out of the script element.
- `lib/utils/structured-data.ts` returns plain objects; every call site currently does
  raw `JSON.stringify`. Fix: add `jsonLdHtml()` that replaces `<` with `\u003c`
  (`JSON.stringify(x).replace(/</g, "\\u003c")`) and use it at every JSON-LD sink.

### B3 — Secret Manager migration is undone by the app's own write paths
- `functions/src/test-integration.ts:411`: on a successful test,
  `db.collection("integrations").doc(provider).set({ …, config: integration.config, … }, { merge: true })`.
  `integration.config` comes from `getIntegrationConfig()`, which has already
  overlaid Secret Manager values (`PROVIDER_SECRETS`) — so every "Test" click
  writes the secrets back into Firestore.
- `app/(admin)/admin/settings/page.tsx:416`: `handleSaveIntegration` writes the
  whole form `config` (fields still include `serviceAccountKey`, `clientSecret`,
  `refreshToken`, `apiSecret`, `apiKey` — lines 165–252) via `createWithId("integrations", …)`.
- Fix: strip `PROVIDER_SECRETS[provider]` keys before any Firestore write;
  remove secret fields from the admin form (or make them display-only).

### B4 — Server-side GA4 conversion events are dead after the secret strip
- `lib/server/ga4.ts:43` reads `apiSecret` only from Firestore
  `integrations/google-analytics`.
- That field was removed from Firestore in the Secret Manager migration; the value
  now lives in Secret Manager as `integration-google-analytics-api-secret`
  (`functions/src/admin.ts:119`), which `lib/server/ga4.ts` never reads.
- `apphosting.yaml` defines no env var for it.
- Result: `getGa4ServerConfig()` logs "server-side events disabled" and
  `sendGa4ServerEvent` returns `false` — the 2026-12-14 fix for lost
  `booking_confirmed` / `form_submission` conversions no longer records anything.
- Fix: expose it to the Next app (secret-backed env var in `apphosting.yaml` +
  `process.env.GA4_API_SECRET` in `lib/server/ga4.ts`).

## SHOULD-FIX

### S1 — `verifyAdminEmail()` and inline domain checks ignore `email_verified`
`functions/src/admin.ts` `verifyAdminEmail()` only checks the domain suffix;
same for inline `email?.endsWith("@creedava.com")` checks in `email.ts`,
`calendar.ts`, `ads.ts`, `search-console.ts`, `google-analytics.ts`,
`google-sheets.ts`, `google-drive.ts`, `google-business.ts`.
A self-registered, unverified `anything@creedava.com` Firebase Auth account would pass
these. (Firestore rules, `admin-session.ts`, `/api/session` and
`verifyAdmin()`-style paths already check `email_verified === true`.)
Fix: add `token.email_verified === true` to `verifyAdminEmail` and every inline check.

### S2 — `functions/src/webhooks.ts`
- API key check fails open when `configuredApiKey` is empty.
- Non constant-time comparison.
- `notifyEmail` relays arbitrary text to an arbitrary address.
- Rate limiter is per-instance memory (40/min) — not a real limit.

### S3 — HTML injection into admin notification e-mails
`functions/src/triggers.ts` (`onNewLead`, `onNewContact`, `onBookingConfirmed`) and
`functions/src/scheduled-reports.ts` (dailyDigest) interpolate unescaped
user-supplied `name/email/phone/notes/message/purpose` into HTML mail bodies.
Public forms (`/api/contact`, `/api/booking`) feed this directly.
Fix: escape with the existing `escapeHtml` helper at every interpolation.

### S4 — `firestore.rules` forum update rule lets ANY signed-in user overwrite reactions/translations
`firestore.rules:25–33, 240, 254`:
`(isAuth() && (reactionOnly() || translationOnly()))`.
Any authenticated user can zero/replace `likes`/`likedBy` or overwrite
`lang`/`translations` on any thread or reply (defacement / abuse vector, public site).
Fix: for reactions, require the diff to only add/remove the caller's own uid in
array form; for translations, restrict to cloud-function/admin writes (or verify
the value shape).

### S5 — `settings` integration save can erase config fields
`handleSaveIntegration` merges a top-level `config` map built only from the form
fields. Firestore `{ merge: true }` is shallow, so keys not present in the form
(e.g. `measurementId`, `propertyId`, `serviceAccountEmail` after the strip) are
dropped whenever an integration is saved.
Fix: load existing config into `formData` on open, or `merge` the nested map.

### S6 — Landing-page preview injects model-generated HTML
`app/(admin)/admin/marketing/landing-pages/page.tsx:709`:
`dangerouslySetInnerHTML={{ __html: previewPage.bodyHtml }}` with no sanitising.
Same class as B1 but the source is AI/own-generated content.

### S7 — `ai-tool-executor.ts` / `ai-memory.ts`
- `confirmAction()` never checks `expiresAt`, so a stale pending action id is still executable.
- `switchToConversation()` (ai-memory.ts) activates a conversation by id without
  checking `userId` ownership (`deleteConversation` does check).

### S8 — `functions` dependency advisory
4 moderate `npm audit` advisories: `css-what` deeply-nested selector overflow,
reachable via `cheerio` in `onpage.ts`, `citation.ts`, `serp-analysis.ts`
(crawls external HTML). A hostile page can crash a run. Track upstream cheerio/css-what bump.

### S9 — `functions/src/inbox.ts` inverted mark-as-read check
`fetchEmailMessage` marks a message read when `parsed.seen` is already true
(should be when NOT seen).

### S10 — `functions/src/satisfaction.ts`
Token used directly as doc id; read-check-write is not a transaction (two
concurrent submissions can both pass the "already submitted" check).

### S11 — Analytics page Conversion funnel always reads "N/A"
`app/(admin)/admin/analytics/page.tsx:323–324`: `ConversionFunnel` is given a
stages array with three entries (indices 0–2) but the summary reads
`counts[3]?.value`. The fourth stage does not exist, so the conversion figure
never renders. Off-by-one in the summary, not in the stage list.

### S12 — AI preview blob renders model HTML unsanitised
`lib/utils/ai-preview.ts` (`readResult` / `buildSectionPreview`) inlines the
model's `content` (rebuilt via `rebuildArticleBody`, which is an allowlist so
that path is safe) or `bodyHtml` (normalised only by `normalizeLegacyHtml`,
which strips `<style>`/`<script>` blocks and colour styles but leaves event
handlers such as `<img src=x onerror=…>`). That HTML is opened in a
`Blob` URL from `components/admin/ai-prompt.tsx` (`handlePreviewPage`), and a
blob URL document inherits the creating origin, so a crafted AI reply/prompt
injection can run script in the admin origin. Fix: run the `bodyHtml` branch
through `sanitizeHtml` before returning it from `readResult`.

## NICE-TO-HAVE

- `lib/utils/sanitize-html.ts` SSR fallback strips ALL tags (`replace(/<[^>]*>/g, "")`)
  while the client path DOMParser-sanitises — different server/client HTML for
  forum bodies (hydration mismatch, and SSR loses allowed markup).
- `lib/firebase/ai-memory.ts compressIfNeeded` calls `fetchOne` twice per compression.
- `lib/firebase/seo/search.ts` caches the Brave key (including `undefined`) for the
  life of the instance.
- `outreach-trigger.ts:bodyToHtml` passes a body through raw if it matches `</?(p|div|br|html|body)`.
- Admin `rich-text-editor.tsx:213` and `customers/page.tsx:978` render admin-entered HTML
  unsanitised (self-XSS only).
- CSP in `next.config.mjs` is permissive (`connect-src 'self' https:` etc., documented).
- `webhooks.ts` / `calendar.ts` `verifyAppCheckToken` always returns true (documented).
- `update_blog_post` (ai-tools) is `draft` → auto-executes and can overwrite a
  published post's content without confirmation.

## Coverage — what was read (final)

Every line read in this worktree, except where noted below.

- All 62 files of `functions/src/` (13,938 lines), including every `seo/*` module.
- All `app/api/**` routes (8 routes + `rate-limit.ts`).
- Every file under `app/(admin)/**`: 49 files (~13,306 lines) — every page,
  every `_components` part, every `loading.tsx` / redirect stub, `layout.tsx`,
  `error.tsx`, `admin-styles.css`.
- Every file under `components/admin/**`: 22 files (4,366 lines) — including the
  full `ai-prompt.tsx`, `markdown.tsx`, `rich-text-editor.tsx`, `data-table.tsx`,
  `modal.tsx`, maps, charts, sidebar/topbar, toast, theme, skeletons.
- `hooks/**` (4 files).
- `lib/**` line-by-line: `firebase-admin.ts`; `lib/firebase/*` (all 31 modules);
  `lib/utils/*` (all 28 modules incl. `ai-system-prompt.ts` 1,817 lines /
  `ai-design-2026.ts` / `article-body.ts` / `structured-data.ts` /
  `keyword-intelligence.ts`); `lib/brand/*` (creative, pipeline, photo, render,
  fonts, mark, social cards, email logo — the base64 blob read as data);
  `lib/constants/*`; `lib/types/*`; `lib/server/{embeddings,ga4,unsplash}.ts`;
  `lib/seo/llms.ts`; `lib/i18n/{context,get-dictionary,index}.ts`.
- Root configs/rules: `firestore.rules`, `storage.rules`, `firebase.json`,
  `firestore.indexes.json`, `next.config.mjs`, `proxy.ts`, `apphosting.yaml`,
  `package.json`, `functions/package.json`, `tsconfig.json`, `vitest.config.mts`,
  `playwright.config.ts`, `eslint.config.mjs`.

Deliberately NOT read line-by-line (out of admin/backend scope — client marketing copy):
- `lib/i18n/en.ts` and `lib/i18n/es.ts` (1,851 + 1,814 lines of marketing-page
  strings). Structure and exports read; no string-content audit.
- `lib/constants/blog-images.ts` — photo list data; header + first ~14 entries read.
- Tests (`__tests__/**`, `functions/__tests__/**`, `e2e/**`) and `scripts/**`
  were executed (see automated checks) but not audited line-by-line.

Findings B1–B4, S1–S12 and the nice-to-have list come from source reads +
measured automated checks above.

---

## Fixes applied (2026-12-14)

All edits are in `/home/wicked/Projects/CreedaVA-audit`; the main working tree is untouched.

### Blockers

- **B1 — Inbox HTML XSS.** New `functions/src/html.ts` (`sanitizeEmailHtml`, cheerio
  allowlist) is applied in `parseGmailMessage` (`functions/src/inbox.ts`) so stored
  `bodyHtml` is sanitised at ingest. Render sinks also sanitise:
  `app/(admin)/admin/emails/page.tsx` message view, reply-quote compose, survey
  preview. `Gmail` `filter` input is stripped of CR/LF and length-bounded.
- **B2 — Forum JSON-LD breakout.** Added `jsonLdHtml()` in
  `lib/utils/structured-data.ts` (escapes `<`, `>`, `&`, U+2028/U+2029) and replaced
  every raw `JSON.stringify` at an `application/ld+json` sink (forum thread page,
  home, contact, faq, pricing, marketing layout, news article, services pages,
  `components/seo/ai-citation-readiness.tsx`). Regression tests in
  `__tests__/lib/utils/structured-data.test.ts`.
- **B3 — Secret Manager overwrite.** `stripSecretFields(provider, config)` exported
  from `functions/src/admin.ts`; `test-integration.ts` now writes the stripped config.
  Admin settings no longer renders credential fields (serviceAccountKey, clientSecret,
  refreshToken, apiSecret, apiKey, pass, developerToken) and `handleSaveIntegration`
  removes those keys and merges with the existing stored config before writing.
- **B4 — Server GA4 dead.** `lib/server/ga4.ts` reads `process.env.GA4_API_SECRET`
  first and falls back to Firestore; `apphosting.yaml` maps `GA4_API_SECRET` to
  Secret Manager secret `integration-google-analytics-api-secret`.
  **Deploy note (resolved 2026-12-14):** the App Hosting backend also needs the
  App Hosting service agent (`service-53722795216@gcp-sa-firebaseapphosting.iam.gserviceaccount.com`)
  to resolve the secret during build — `firebase apphosting:secrets:grantaccess
  integration-google-analytics-api-secret --backend creeda-va-host` set the
  required bindings.

### Should-fix

- **S1 — Admin auth.** `verifyAdminEmail(email)` replaced by
  `verifyAdminToken(token)` in `functions/src/admin.ts`, requiring both a
  `@creedava.com` email (case-insensitive) and `email_verified === true`. Every
  call site updated; inline `endsWith("@creedava.com")` checks in `ads.ts`,
  `calendar.ts`, `email.ts`, `search-console.ts` replaced; legacy `verifyAdmin(idToken)`
  also requires `email_verified`.
- **S2 — Webhooks.** Missing configured API key now fails closed (503); key compare
  uses SHA-256 + `timingSafeEqual`; `notifyEmail` is accepted only for
  `@creedava.com` addresses; stale rate-limit buckets are swept.
- **S3 — Email HTML injection.** Shared `escapeHtml` applied to all user-supplied
  values in `functions/src/triggers.ts` (`onNewLead`, `onNewContact`,
  `onBookingConfirmed` incl. calendar-link scheme check) and `scheduled-reports.ts`
  (daily digest booking list).
- **S4 — Forum rules.** `reactionOnly()` now requires the caller's UID to be the
  single added/removed entry and `likes` to move by ±1 with no duplicates;
  `translationOnly()` validates `lang` ∈ {en, es}, bounded `translations` map with
  only `en`/`es` entries and bounded `title`/`content` strings. Covered by expanded
  `scripts/forum-rules-check.mjs` (15/15 pass on emulator).
- **S5 — Settings shallow merge.** `handleSaveIntegration` merges existing stored
  config with form values, so keys not rendered in the form (e.g. `measurementId`,
  `serviceAccountEmail`) are preserved. Added editable `measurementId` for GA4.
- **S6 — Landing-page preview injection.** `landing-pages/page.tsx` preview runs
  `sanitizeHtml` (`allowStyle`/`allowClass`). Public `/lp/[slug]` also sanitises
  after `normalizeLegacyHtml` (defence in depth).
- **S7 — Pending actions / conversations.** `confirmAction` rejects and deletes
  expired pending actions (checks `expiresAt` before execution);
  `switchToConversation` verifies `target.userId === userId` before toggling; removed
  duplicate `fetchOne` in `compressIfNeeded`.
- **S8 — Dependency advisory.** `css-what` pinned via `functions/package.json`
  override to `8.1.0` (patched for the 4 moderate advisories); verified compatible
  with `cheerio@1.2.0` / `css-select@5.2.2` in an isolated install (selectors used
  by `onpage.ts`, `citation.ts`, `serp-analysis.ts` all behave). Lockfile refreshed;
  `npm audit --omit=dev` (functions) now reports 0 vulnerabilities.
- **S9 — Mark-as-read inverted.** `fetchEmailMessage` now marks read when
  `!parsed.seen`.
- **S10 — Satisfaction race.** `submitSatisfaction` consumes the token and updates
  the customer inside `db.runTransaction`; re-checks `used` and `expiresAt` in the
  transaction.
- **S11 — Funnel off-by-one.** `ConversionFunnel` derives the conversion rate from
  the first and last stage counts instead of nonexistent `counts[3]`.
- **S12 — AI preview sanitation.** `lib/utils/ai-preview.ts` runs rebuilt/bodyHtml
  output through `sanitizeHtml` before returning; reference links only allowed for
  `http(s)`.

### Nice-to-have done

- `lib/utils/sanitize-html.ts` rewritten as an isomorphic allowlist parser (no
  DOMParser): SSR and client now produce the same safe markup instead of SSR
  stripping all tags. Now allows `details`/`summary` (FAQ markup on landing pages)
  and same-document `#fragment` links with `target`/`rel` suppressed for them.
  Tests: `__tests__/lib/utils/sanitize-html.test.ts`.
- `compressIfNeeded` double `fetchOne` removed (S7 above).
- `functions/src/seo/search.ts` no longer caches an undefined Brave key.
- `outreach-trigger.ts` `bodyToHtml` sanitises HTML pass-through bodies.
- `admin/customers` survey preview and `rich-text-editor` preview sanitised.
- `update_blog_post` AI tool marked `destructive` (requires confirmation).
- **CSP tightened** (`next.config.mjs`): `default-src 'self'`, explicit
  `connect-src`/`frame-src` host allowlists (Firestore/Auth/Storage/Remote
  Config/App Check/Performance/Crashlytics/FCM/Functions/GA4+Ads/reCAPTCHA)
  instead of `https:`; `form-action` and `object-src` restricted.
  **Post-deploy fix:** the first allowlist omitted
  `content-firebaseappcheck.googleapis.com`, so the reCAPTCHA Enterprise App
  Check token exchange was blocked and `/admin` Firestore reads failed with
  "Missing or insufficient permissions". Added it plus
  `clienttelemetry.googleapis.com` (Crashlytics), `firebase.googleapis.com`
  (Analytics config), and `ipapi.co` (geo lookup in `lib/firebase/analytics.ts`).
- **Related-posts RSC payload narrowed** (`news/[slug]/page.tsx`): the three
  related posts passed to the client component are now a `RelatedPostSummary`
  (`id`, `slug`, `title`, `excerpt`, `tags`, `publishedAt`, `featuredImage`,
  `lang`, and translation titles/excerpts only) instead of the full `BlogPost`,
  which carried three unused article bodies in the page payload.
- **App Check enforced** in `functions/src/calendar.ts` (`getAvailableSlots`
  rejects missing/invalid tokens outside the emulator; `/join` sends the
  header). `webhooks.ts` rejects an invalid token when one is presented; missing
  tokens are allowed only because the endpoint is now API-key authenticated.
- **Webhook rate limit** moved from per-instance memory to a Firestore
  fixed-window transaction counter (`webhook-rate-limits/{sha256(ip)}`).
  Emulator smokes send the `WEBHOOK_API_KEY` env fallback and assert 401 for
  missing/wrong keys.
- **LP lead form** (`lp-contact-form.tsx`) posts to same-origin `/api/contact`
  (the webhook is now API-key gated for server-to-server integrations); it also
  reports failures instead of showing a false success.
- **Existing inbox docs repaired on sync**: `runInboxSync` now rewrites a stored
  `bodyHtml` that differs from the sanitized parse, so the next scheduled sync
  cleans old copies without a manual backfill.
- **Lint warnings cleared**: unused `CHUNK_OVERLAP` import and unused `PROJECT`
  variable removed. `eslint .` is now 0 errors, 0 warnings.

### Tests added / updated

- `__tests__/lib/utils/sanitize-html.test.ts` (new, 6 tests)
- `__tests__/lib/utils/structured-data.test.ts` (`jsonLdHtml` test)
- `functions/__tests__/html.test.ts` (new, 3 tests)
- `scripts/forum-rules-check.mjs` (6 new rules assertions)

### Deployment (completed 2026-12-14)

All code findings are fixed and deployed:

1. Committed as `f60374f` and pushed to `main` (fast-forward from `5597832`).
2. IAM: `firebase apphosting:secrets:grantaccess integration-google-analytics-api-secret
   --backend creeda-va-host` granted the App Hosting service agent viewer/versionManager
   and the runtime SA `secretAccessor`; the first auto-build failed before this grant,
   the retry succeeded.
3. `firebase deploy --only functions,firestore:rules --project creeda-va` completed
   (all 52 functions updated, rules compiled and released).
4. App Hosting rollout `rollout-2026-12-14-012` / `build-2026-12-14-012` SUCCEEDED on
   commit `f60374f`. Live checks: `https://creedava.com` serves the new CSP
   (`default-src 'self'`, allowlisted `connect-src`), and `handleFormWebhook` returns
   401 `Invalid API key` for missing/wrong keys.
5. The next scheduled inbox sync repairs stored `bodyHtml` automatically; a manual
   `syncInboxToFirestore` call does it immediately.
6. Follow-up `c5d2733` restored the App Check token exchange host in the CSP
   (found when the connected admin dashboard logged CSP violations), slimmed the
   related-posts RSC payload, and was deployed as `build-2026-12-14-014`.
7. Crashlytics browser source maps for app version 1.0.1 were uploaded from
   `c5d2733` (`npm run crashlytics:sourcemaps` — 653 files, 0 failed) and
   removed from the local `.next`.

### Subsequent resolution (2026-12-28)

- The remaining functions advisories (6 × `domutils` 3.2.2, 1 × `parse5` 7.3.0)
  are closed: `cheerio@1.2.0` was replaced with `node-html-parser@9` in commit
  `51e7d4d`. Its `css-select@7` chain resolves `domutils@4.1.2` (the only fixed
  line — the 4.1.x fixes are not backported to 3.x) and removes `parse5` from
  the tree. Ports: `functions/src/html.ts`, `seo/onpage.ts`, `seo/citation.ts`,
  `seo/serp-analysis.ts`; 305/305 functions tests pass, `npm audit` = 0.
- Dependabot open alerts on the default branch: **0**.
- ⚠️ The functions deploy for this change has NOT run: the Firebase CLI is
  signed in as `radamantys1910@gmail.com`, which cannot see project
  `creeda-va`. Deployed functions still run the 2026-12-14 build until
  `firebase deploy --only functions` is run as `john@creedava.com`.

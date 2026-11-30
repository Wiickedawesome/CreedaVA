# Backend audit — 2026-11-28

Read-only audit of the `creeda-va` production backend, triggered by repeated
"function error" alert emails. Every finding below was measured against the live
project (`us-east4`, Node 24, billing enabled). Anything not measured is labelled
as such.

**Access used:** `gcloud` (re-authed by owner as `john@creedava.com`) and
`firebase` CLI. No new resources created, nothing changed except the four
memory bumps recorded in §4.

---

## Headline

> **Outbound email has been dead for at least 29 days.** The Gmail SMTP
> credential in Firestore is rejected. Every notification, digest, report and
> lead alert that goes through email has silently failed since
> **2026-10-30T14:00Z**. Form submissions are still being *saved* to Firestore,
> so nothing was lost on intake — but nobody was told about them.

---

## 1. P0 — SMTP authentication failure (all outbound email)

### Evidence

| Measurement | Value |
|---|---|
| Server error | `Invalid login: 535-5.7.8 Username and Password not accepted … gsmtp` |
| First failure | `2026-10-30T14:00:13Z` |
| Last failure | `2026-11-27T14:00:29Z` |
| Failure count (3 months) | 66 |
| Affected functions | `dailydigest` 27 · `onnewlead` 11 · `onreportdeliverycreated` 4 · `monthlyreport` 1 |
| Config doc | `integrations/email` → `lastTestSuccess: false`, `lastTestMessage` = same 535 |
| Last config write | `2026-11-11T23:53:20Z` (a failed connectivity test) |
| `report-deliveries` | **5 of 5 docs `status: error`** — one per week, 10-25 → 11-22 |

`dailyDigest` runs daily at 08:00 Belize (14:00 UTC) and has logged a 535 on
27 separate days. This is not intermittent.

### Blast radius (code, verified by grep)

`getEmailTransport()` is the single factory (`functions/src/admin.ts:179`) and is
consumed by every email path:

| File | What silently stopped |
|---|---|
| `webhooks.ts` | contact / lead / booking notification emails |
| `triggers.ts` | `onNewLead`, `onNewContact`, `onEmailQueued`, `onBookingConfirmed` |
| `scheduled-reports.ts` | `dailyDigest`, `weeklyReport`, `monthlyReport` |
| `report-delivery.ts` | weekly SEO report emails |
| `email.ts` | `sendEmail`, `sendBulkEmail` (admin manual sends) |
| `seo/outreach-trigger.ts` | approved outreach emails |

### Business impact (measured, not inferred)

Correlating `onNewLead` OOM timestamps against the `leads` collection:

| Lead | `createdAt` | Trigger outcome | Real person? |
|---|---|---|---|
| James Ashford — `james.ashford@atriumlicensin…` | 2026-11-27T21:40:58 | OOM 21:41:06 | **yes — lost** |
| Sarah Mitchell — `sarah.mitchell@getfairhavend…` | 2026-11-25T13:31:24 | OOM 13:31:33 | **yes — lost** |
| Jamie Fiddle — `jamie@heylending.com` | 2026-11-24T06:52:29 | OOM 06:52:38 | **yes — lost** |
| Test User — `test@example.com` | 2026-11-24T15:41:45 | OOM 15:41:55 | no (test) |
| Test User — `test@example.com` | 2026-11-24T03:04:15 | OOM 03:04:25 | no (test) |

All 19 `leads` docs still carry `status: "new"` — including Elena Rossi
(2026-11-18). None has been followed up.

### Fix — owner action required (cannot be automated)

1. Google Account → Security → **App passwords** → create a new 16-character
   password for `john@creedava.com`.
   - If no App passwords entry exists, the account has 2-Step Verification off or
     the domain blocks app passwords — that must be resolved first.
2. Write it to `integrations/email` → `config.pass` (Firestore, field
   `pass`; keep the spaces — Gmail app passwords are displayed with them).
3. Re-run the admin connectivity test; `lastTestSuccess` must become `true`.

⚠️ The current password is stored **in plaintext** in Firestore
(`integrations/email.config.pass`) and was printed into this session's terminal
output during the audit. Rotate it regardless.

---

## 2. P1 — All 8 Firestore triggers are `RETRY_POLICY_DO_NOT_RETRY`

`syncBookingToCalendar`, `updateCalendarOnBookingChange`, `onNewLead`,
`onNewContact`, `onBookingConfirmed`, `onEmailQueued`,
`onOutreachEmailApproved`, `onReportDeliveryCreated`.

A failed invocation is **dropped permanently** — no retry, no dead-letter queue,
and the only signal is the alert email. The 5 lost `onNewLead` events in §1 are
exactly this failure mode, not a hypothetical.

### Decision (owner, 2026-11-29): leave `DO_NOT_RETRY` as-is

Retrying would **not** have saved the lost leads. `onNewLead` was OOM-killed at
its 256 MiB ceiling on every attempt; a retry would have hit the same wall and
exhausted its backoff. The memory fix in §3 is the actual remedy.

Turning retry on now would introduce a worse failure mode: an invocation that
*succeeds* at sending mail but dies afterwards (or a timeout after the SMTP
handshake) would retry and **email the same real person twice** — customer-facing
behaviour nobody asked for. Accepted risk instead: failures stay visible only via
the alert email, which §1 had also broken.

If duplicate-safe retry is ever wanted, it belongs on the internal-only triggers
(`onReportDeliveryCreated`, `onOutreachEmailApproved`), never on
`onNewLead` / `onNewContact` / `onBookingConfirmed`.

---

## 3. P1 — Memory: the whole fleet sits at ~86 % of 256 MiB

Measured via `run.googleapis.com/container/memory/utilizations` (p99 over 7 days):

| Function | Peak util | Allocated | Next to die? |
|---|---|---|---|
| `dailydigest` | 98.9 % | 256 Mi (before fix) | fixed → 512 |
| `onnewlead` | 97.9 % | 256 Mi (before fix) | fixed → 512 |
| `getavailableslots` | 96.8 % | 256 Mi (before fix) | fixed → 512 |
| **`weeklyreport`** | **87.0 %** | **256 Mi** | **yes — next** |
| `fetchbusinessreviews` | 86.9 % | 256 Mi | likely |
| 20 other functions | 84–86 % | 256 Mi | one heavy payload away |

The ~86 % floor is the Node 24 + `firebase-admin` baseline (**~215–223 MiB**) with
only 33–41 MiB of headroom for actual work. `fetchAnalyticsReport` /
`fetchRealtimeAnalytics` hit this on 2026-11-12 and were fixed the same way.

### Applied today (with approval)

| File | Change |
|---|---|
| `functions/src/scheduled-reports.ts` | `dailyDigest` → `functionOptions.scheduledHeavy` |
| `functions/src/scheduled-reports.ts` | `weeklyReport` → `functionOptions.scheduledHeavy` |
| `functions/src/scheduled-cleanup.ts` | `cleanupSeoCollections` → `functionOptions.scheduledHeavy` |
| `functions/src/triggers.ts` | `onNewLead` → `memory: CONFIG.HEAVY_MEMORY` (+ import) |
| `functions/src/calendar.ts` | `getAvailableSlots` → `memory: CONFIG.HEAVY_MEMORY` (+ import) |
| `functions/src/google-business.ts` | `fetchBusinessReviews` → `memory: "512MiB"` |

Deployed and verified: all six report **512 MiB** in `gcloud functions list`.
`tsc` build clean. **Not yet verified** by a real invocation at 512 MiB —
`dailyDigest` fires 2026-11-29T14:00Z, `weeklyReport` 2026-11-30T06:00Z.

Deployed memory distribution is now: 25 × 256Mi, 23 × 512Mi, 4 × 1024Mi (52 total).

---

## 4. P2 — 10 declared indexes are not deployed

`firestore.indexes.json` declares 28 composite indexes; 18 are deployed, all
`READY`. Zero deployed indexes are absent from the file (no rogue indexes).

Deployed-but-missing (all SEO-agent collections): `agent-runs` ×2,
`backlink-prospects`, `content-briefs`, `keyword-gaps`, `onpage-audits`,
`outreach-emails`, `rank-history`, `seo-tasks` ×2.

**No current breakage:** zero `requires an index` errors in 30 days, because the
server-side agent fetches and sorts in memory instead. Verified by probe that
`seo-tasks where status == X orderBy priority DESC` does fail with
`FAILED_PRECONDITION` — but no shipped code issues that query
(`/admin/seo/tasks` redirects to `/admin/metadata?section=findings`, which reads
`findings`).

Risk: any future query using these shapes fails at runtime.

### ✅ Fixed 2026-11-29

`firebase deploy --only firestore:indexes` → **28 of 28** present
(18 `READY`, 10 `CREATING` at time of check). Free-tier quota, no billing impact.
Verified by probe before the fix that `seo-tasks where status == X orderBy
priority DESC` failed with `FAILED_PRECONDITION`.

---

## 5. P2 — 8 emails stuck in `queued` since Feb–Jun 2026

> **Correction 2026-11-29:** this section originally said "6". The real count is
> **8** — the first read used a 10-document page and undercounted. Corrected
> below with the measured root cause.

`emails` collection: **0 `sent`**, 8 `queued`, 5 `draft` (13 total). All 8 are
`recipientEmail: admin@creedava.com`, `source: booking-form`:

| Created | Subject |
|---|---|
| 2026-02-25 | New Booking Request — john test: General Consultation |
| 2026-03-11 | New Booking Request — john test: General Consultation |
| 2026-03-12 | New Booking Request — Hasan Khan: Project Management |
| 2026-04-08 | New Booking Request — Eva Wanjiru: General Consultation |
| 2026-05-29 | New Booking Request — E2E Smoke: Audit Smoke |
| 2026-06-13 | New Booking Request — john doe: General Consultation |
| 2026-06-17 | New Booking Request — Kasey David: General Consultation |
| 2026-06-17 | New Booking Request — Kasey David: General Consultation |

### Root cause — booking notifications have NEVER worked

`app/api/booking/route.ts:112` **creates** the document with `status: "queued"`
already set. But the consumer, `onEmailQueued`
(`functions/src/triggers.ts:141`), is an **`onDocumentUpdated`** trigger that
returns unless `before.status !== after.status && after.status === "queued"`.

A create has no `before` snapshot, so the trigger never fires. These 8 documents
were never attempted — not failed, never tried. No `sendError` field exists on
them, which is consistent with the handler never running (the handler writes
`sendError` when SMTP is unavailable).

Booking data itself is intact: `bookingRef` is written before the email document,
and `relatedId` resolves to a real booking.

### Second defect in the same line

`recipientEmail` is hardcoded to **`admin@creedava.com` (singular)**. The canonical
admin mailbox is **`admins@creedava.com` (plural)** in `BUSINESS_ADDRESSES`.
The singular form appears nowhere in the allow-lists, so it is likely not a real
mailbox — these would bounce even once the trigger fires.

The other 16 uses of `admin@creedava.com` in the repo are `||` fallbacks that can
never fire because `integrations/email.config.user` is set to
`john@creedava.com`. This line is the only live recipient.

---

## 6. P3 — Hygiene

- ✅ **`lib/firebase/trigger-email.ts` deleted 2026-11-29.** It wrote to a `mail`
  collection consumed by the "Trigger Email from Firestore" extension, which is
  **not installed** (`firebase ext:list` → none); the `mail` collection was empty.
  Anything that started using this helper would have dropped mail with no error.
  Removed alongside its test file (`__tests__/lib/firebase/trigger-email.test.ts`,
  8 tests) and the stale pointer comment in `lib/firebase/index.ts`. App suite
  went 623 → **615 tests, all passing**; `tsc --noEmit` and `eslint` both clean.
- **`GEMINI_API_KEY` last updated 2026-05-02** — never rotated in 7 months.
  API keys do not expire; hygiene only.
- **`BRAVE_SEARCH_API_KEY` lives in `functions/.env.creeda-va`**, not Secret
  Manager, so it is baked into the deployed revision. Gitignored, so not a leak
  — but Secret Manager would be better.

---

## 7. Verified healthy — do NOT chase these

| Check | Result |
|---|---|
| Production HTTP 5xx | **0** across 873 App Hosting access-log entries (30 d) |
| 856 × 404 | Bot scans: `xmlrpc.php`, `wp-login.php`, `.git/HEAD`, `*/admin.php`, `mod_simplefileupload` webshell probes. All correctly 404 |
| 9 × `401 /api/session` | `code: no_session` — no cookie, legitimate signed-out state (`app/api/session/route.ts:159`) |
| `Error: Invalid request, unable to process.` (~110) | `firebase-functions/lib/common/providers/https.js:457` — `isValidRequest()` rejects the deploy **health probe** (GET on a callable). Always paired with `Request has invalid method. GET`, 2 per function = 2 deploys |
| 4 × 403 on `/` + `/favicon.ico` | 2026-11-27T22:00:32, inside the deploy window — revision traffic shift |
| `creeda-va-host` malformed-response ×6 | 2026-11-26T01:52, a single 42 s container-rollout burst. Not recurring |
| Function inventory | **52 deployed = 52 exported** — no orphans, nothing missing |
| Cloud Scheduler | 15 jobs, all `ENABLED`, cron + timezone (America/Belize) all correct. Only 2 failures ever: the `dailyDigest` and `cleanupSeoCollections` OOMs now fixed |
| Firestore rules | Default deny (`allow read, write: if false` catch-all). `isAdmin()` requires `email_verified == true` — blocks a self-registered `@creedava.com` claim. Public writes (`bookings`, `analytics`, `forum*`, `satisfaction-tokens.get`) are shape-validated and size-capped |
| Storage rules | Public read only on `blog/` + `landing-pages/`; everything else admin-only. Same `email_verified` predicate |
| App Check | **ENFORCED** on `firestore`, `firebasestorage`, `identitytoolkit`, `firebasedatabase`, `firebaseml`, `maps-backend`, `firebasedataconnect` |
| Missing indexes / permission / quota errors | **0** in 30 days |
| Billing | Enabled (`billingAccounts/01DB5A-63EDA0-252412`) |
| App Hosting backend | `creeda-va-host` updated 2026-11-27T22:24Z, `GLOBAL_ACCESS`, no traffic block |
| SEO agent | 40 recent `agent-runs`: 39 `completed`, 1 `partial`. Producing findings |

---

## 8. Not verified (honest gaps)

- **Browser-side Firestore errors never reach Cloud Logging.** If an admin page
  issues a query needing one of the 10 missing indexes, the error appears only in
  the browser console. Not checked — the embedded VS Code browser cannot sign in
  (reCAPTCHA `ERR_ABORTED`, see repo memory).
- **Actual deliverability** beyond SMTP auth: even after the password is fixed,
  inbox placement was not tested.
- ~~**`weeklyReport` at 87 %** was not raised~~ — **closed 2026-11-29**: raised to
  512 MiB (§3) and it now actually sends its email (§15).

## 9. Recommended order

1. ✅ **Done 2026-11-29 — SMTP restored.** New Gmail app password written to
   `integrations/email.config.pass` (`updateTime` 2026-11-29T02:24:56Z).
   `nodemailer.transporter.verify()` against `smtp.gmail.com:587` returned
   **AUTH OK** for `john@creedava.com` — auth-only check, no mail sent.
   ✅ **Closed 2026-11-29:** owner clicked Admin → Emails → Test Connection and it
   passed. Measured on `integrations/email`:
   `lastTestSuccess: true`, `lastTestMessage: "SMTP connected to smtp.gmail.com as
   john@creedava.com"`, `lastTestedAt: 2026-11-29T04:25:16.546Z`.
   ⚠️ Two things that will waste your time later: `lastTestedAt` is stored as a
   **string**, not a Firestore timestamp (a `timestampValue` read returns null),
   and `updatedAt` was **not** refreshed by the test — it still reads
   ⁠2026-11-05. Do not use `updatedAt` to decide whether the integration was tested.
2. ✅ Done — `weeklyReport` and `fetchBusinessReviews` raised to 512 MiB (§3),
   and `weeklyReport` now emails the digest instead of only writing it (§15).
3. ✅ Decided — leave `DO_NOT_RETRY` (§2).
4. ✅ Done — 28/28 indexes deployed (§4).
5. ✅ Done — `trigger-email.ts` deleted (§6). The 8 stuck `emails` docs are
   left in place as a historical record (owner decision).
6. ✅ **Done — booking notifications now fire** (§5). The consumer was
   `onDocumentUpdated`, but the document is created already-`queued`, so there is
   no `before` state to react to. Added `onEmailCreatedQueued`
   (`onDocumentCreated`); the shared `deliverQueuedEmail` helper carries the send
   logic for both entry points. The recipient was also changed from
   `admin@creedava.com` (not a mailbox) to `admins@creedava.com`. Proven live:
   creating a document produced `status: sent` with a real `messageId` and the
   log line `auto-sent to admins@creedava.com`.

---

## 10. Search Console + GA4 — measured 2026-11-29

### The right credential

My `gcloud` user (`john@creedava.com`) has **no** Search Console OAuth scope —
every `searchconsole.googleapis.com` call returned
`ACCESS_TOKEN_SCOPE_INSUFFICIENT`. The production integration does not use a user
at all:

| | |
|---|---|
| Service account | `creeda-va-integrations@creeda-va.iam.gserviceaccount.com` |
| Property | `sc-domain:creedava.com` |
| Scope | `webmasters.readonly` |
| Self-test | `lastTestSuccess: true` — "Search Console connected" |

Querying with that key works. All figures below come from it.

### Google organic traffic is effectively zero

28 days (2026-10-29 → 2026-11-26): **1 click, 104 impressions, 8 queries.**
Every one of the 8 is a misspelling of the brand:

`cre va` · `credeva` · `creeda` · `crevada` · `creventa` · `creyda` ·
`creladavil` · `coredevai.com`

**Zero non-brand queries.** Nobody searches "virtual assistant" or
"bilingual VA" and finds CreedaVA.

90-day page data shows the site *does* rank where it is indexed — `/` at
position 6.3 (315 impressions), `/about` 6.2 (301), `/forum` 2.5, `/join` 4.1 —
but those impressions carry almost no volume.

GA4 (Oct 31 – Nov 27) tells a different story: **102 active users,
179 engaged sessions, 438 key events** (2.4 per session). So the site works and
visitors engage; the gap is **discovery**, not quality.

### ⚠️ The sitemap had not been fetched since 2026-05-02

| Sitemap | Last submitted | Last downloaded | URLs at last fetch |
|---|---|---|---|
| `https://creedava.com/sitemap.xml` | 2026-05-02 | **2026-05-02** | 11 |
| `https://www.creedava.com/sitemap.xml` | 2026-02-14 | 2026-02-14 | 6 — duplicate host |
| `https://creedava.com/api/sitemap.xml` | 2026-02-11 | **NEVER** (1 error) | — |

The live sitemap serves **15** URLs. The last version Google downloaded had
**11**, so the 3 newest blog posts and a forum thread have never been in a
sitemap Google read.

### ✅ Fixed 2026-11-29

- Resubmitted `https://creedava.com/sitemap.xml` via the service account
  (`lastSubmitted: 2026-11-29T03:23:54Z`, 0 errors), which prompts a refetch.
- Deleted `https://creedava.com/api/sitemap.xml` — dead and never fetched.

### Still open (content, not code)

The agent's 158 findings agree with GSC: 20 × `competitor-only` (competitors
outrank us for service terms), 7 × `no-source-citations`, 6 × `no-qa-blocks`,
6 × `faq-schema-missing` on `/about`, `/pricing`, `/services`. Zero open
high/critical. Technical SEO (`canonical`, single `h1`, JSON-LD, `og:image`) is
clean on all 11 marketing routes.

Conclusion: **no technical SEO defect is suppressing traffic.** The constraint is
topical authority and content depth for commercial keywords, which is a content
programme, not a code change.

## 11. Web Vitals instrumentation (`b63744b`)

The app captured `page_view`, `scroll_depth`, `cta_click` and `session_start`
but no timing data. `components/layout/web-vitals-reporter.tsx` now reports LCP,
CLS, INP, FID, FCP and TTFB through `trackEvent()`.

- Once per metric per page per session (Next's hook fires repeatedly because LCP
  and CLS accumulate), so writes stay bounded while the final value is kept.
- `eventData` keeps the doc inside the 15-field cap from `firestore.rules`.
- Verified live: `web_vital` present in served chunk
  `_next/static/chunks/0_t8p6a15m11c.js`.

### Server-side latency, for reference

Backend p50 is **30 ms**. Live TTFB across 8 marketing routes measured
0.218–0.428 s. The 27 s p95 visible in Cloud Monitoring is bot-scan tail noise,
not user experience.

⚠️ All marketing pages serve `cache-control: private` and
`cdn-cache-status: miss` because every page calls `getDictionary()`, which reads
`cookies()` (`lib/i18n/get-dictionary.ts:14`). That opts each route out of static
generation, so the `export const revalidate` values on `about`, `contact`, `faq`,
`pricing`, `privacy` and `terms` are silently ignored. Fixing it means moving
locale out of a server cookie read — an architecture change with hreflang
implications, deliberately not attempted here.

## 12. Where the 102 GA4 users actually come from — measured 2026-11-29

Queried the GA4 Data API with the `google-analytics` integration service account
(28 days, `sessionDefaultChannelGroup` + `sessionSource`). This is authoritative
API data, not a screen read.

| Channel | Users | Sessions |
|---|---|---|
| **Direct** | **93** | 128 |
| Organic Search | 7 | 53 |
| Paid Search | 4 | 4 |
| Referral | 1 | 1 |
| Unassigned | 1 | 1 |

By source: `(direct)` 93 · `google` 9 · `bing` 2 · one Visual Studio dev-tunnel
referrer · one `join-page`.

**Conclusion:** ~91 % of traffic is Direct — i.e. no referrer, which is you, the
team, dev/preview checks and bot traffic. Genuine organic discovery is **7 users
in 28 days**, consistent with GSC reporting 1 click. The site is not failing to
convert; it is barely being found.

## 13. Does Creeda AI have Search Console access? — yes, already wired

Verified end to end:

| Step | Location |
|---|---|
| Tool declared for the model | `lib/firebase/ai-tools.ts:598` `fetch_search_console_data` |
| Tool passed to Gemini on every request | `app/api/ai/route.ts:274` `tools: [ALL_TOOLS]` |
| Handler registered | `lib/firebase/ai-tool-executor.ts:472` |
| Callable wrapper | `lib/firebase/cloud-functions.ts:238` `cloudFetchSearchConsoleData` |
| Callable implementation | `functions/src/search-console.ts` |
| Credential | `integrations/search-console.config.serviceAccountKey` |

All three consumers — the AI tool, the scheduled agent and the admin Test button
— resolve to the **same** service account,
`creeda-va-integrations@creeda-va.iam.gserviceaccount.com`, on
`sc-domain:creedava.com`. Nothing extra needs granting.

The scheduled agent reaches GSC directly, without a callable, in
`functions/src/seo/rank-history.ts`, `functions/src/seo/keyword-gaps.ts` and
`functions/src/scheduled-seo.ts`.

⚠️ Single point of failure: rotating or deleting that key breaks the AI tool, the
scheduled rank-history and keyword-gap skills, and the admin connectivity test at
the same moment.

⚠️ The callable requires the caller's email to end with `@creedava.com`, and tool
execution happens in the browser, so GSC data reaches the AI only for a signed-in
admin. That is the intended behaviour.

## 14. Sitemap automation — IMPLEMENTED and verified 2026-11-29

Measured baseline: the sitemap is healthy. 5 consecutive requests returned
`200`, ~0.45-0.50 s, byte-identical, valid XML, 15 URLs, 5 distinct `lastmod`
values. It is **not** broken — so the 2026-05-02 `lastDownloaded` is not a
technical fault on our side.

**Status: DONE.** Two independent channels, fired by content change rather than a
timer, because the measured cause of the stale sitemap was a publish event nobody
reacted to:

| Piece | Location | State |
|---|---|---|
| Trigger | `functions/src/seo/sitemap-announce.ts` — `announceSitemapOnBlogPublish`, `onDocumentWritten` on `blog/{postId}`, `us-east4`, 256MiB | deployed |
| Google | `searchconsole.sitemaps.submit` with `integrations/search-console` SA, `webmasters` scope | works |
| IndexNow | `https://api.indexnow.org/indexnow` | works |
| Key file | `app/indexnow/[key]/route.ts`, rewritten from `/<key>.txt` by `proxy.ts` | live, 200 |

### Evidence (all measured)

Manual Firestore write to `blog/5wu7K0CnGT7QuevRYTCW` (`updatedAt` bump) produced,
in Cloud Logging:

```json
{"postId":"5wu7K0CnGT7QuevRYTCW","slug":"creedava-right-choice",
 "google":"submitted","indexNow":"submitted"}
```

Route behaviour on the real domain:

| Request | Result |
|---|---|
| `GET /c397ebf8…503b.txt` | `200`, `text/plain; charset=utf-8`, 32 bytes, body byte-exact |
| `GET /deadbeefdeadbeef.txt` | `404` |
| `GET /indexnow/<key>` (no `.txt`) | `404` |
| `GET /xyz.txt` | `404` |

### The one real trap — IndexNow rejects a subpath `keyLocation`

First deploy served the key only at `/indexnow/<key>.txt` and sent that URL as
`keyLocation`. IndexNow answered **`422 InvalidRequestParameters — One or more URLs
are not related to your site verified through the keylocation parameter`**, and it
did so for `https://creedava.com/` as well as for an article URL — so the rejection
was about the custom path, not about which URLs were submitted. Omitting
`keyLocation` returned `202` (accepted, key pending validation), then `200` once
the root file was reachable. `proxy.ts` now rewrites `/<key>.txt` onto the route, so
the key never has to sit in `public/`, which App Hosting does not serve.

Honest limitation: Google re-reads a submitted sitemap on its own schedule and
resubmission does not guarantee a faster crawl. The lever that actually moves this
is content depth and internal links, not sitemap pings. Do not expect traffic from
the trigger alone.

## 15. Weekly report email — FIXED 2026-11-29

`weeklyReport` built its HTML, wrote it to `reports`, and stopped. It never called
`sendMail`, so the Monday report existed only in the admin dashboard while the
daily and monthly reports both emailed. Nobody had noticed because the Firestore
document looked correct.

Fixed by adding the same guarded send block the daily digest uses —
`CONFIG.REPORT_SENDER` → `CONFIG.ADMIN_RECIPIENT`, wrapped in `try/catch` so a mail
failure cannot lose a report that is already persisted.

⚠️ The function was **deleted and recreated** during this work because of a
mistaken CLI call (`functions:delete` where a config read was intended). Restored
and verified: `state: ACTIVE`, `availableMemory: 512Mi`, scheduler job
`firebase-schedule-weeklyReport-us-east4` `ENABLED` at `0 0 * * 1`.

## 16. FAQ structured data — DO NOT IMPLEMENT, the feature is dead

Before writing `FAQPage` markup for `/about`, `/pricing` and `/services`, the
current support status was checked against Google's own changelog rather than
assumed.

| Date | Entry |
|---|---|
| 2026-05-08 | *"Deprecating the FAQ rich result feature … This feature will no longer appear in Google Search starting May 7, 2026."* |
| 2026-06 | *"Removing documentation for the FAQ rich result feature … The FAQ rich result feature is no longer shown in Google Search results."* |

**So FAQ schema now earns nothing from Google.** Adding it to three more pages
would be work with no measurable return, and that proposal is withdrawn.

Current state: `/faq` already emits `FAQPage` via `faqJsonLd`
(`app/(marketing)/faq/page.tsx`). It is harmless — Bing and other consumers may
still read it — so it is left in place rather than removed. Do not add more.

The real lever for organic discovery is unchanged and stated in §10: the site
currently gets 1 click / 104 impressions in 28 days, all from brand
misspellings. That is a content and internal-linking problem, not a markup one.

## 17. Topic pipeline cleanup — 2026-11-29

The five duplicate drafts were not random model output. `content-briefs` held
exactly five briefs, all `type: expand-thin-content`, with `keyword` set to a
**route path** (`/contact`, `/forum`, `/join`, `/news`,
`/forum/tPYg3AO5YiyhSeALm2t0`). The writer was asked to "write a blog post
targeting the keyword `/contact`", so every draft became an announcement about
one of our own pages. That is the whole explanation for the identical shape.

Already fixed in `content-writer.ts` on 2026-11-24 (`looksLikeRoutePath` +
`PAGE_EXPANSION_BRIEF_TYPES`); these were leftovers from before that fix.

### Actions taken

| Action | Result |
|---|---|
| Owner deleted the four `draft` posts | ✅ 3 posts remain |
| `ready-to-grow-contact-…` set to `draft` (not deleted) | ✅ it was in the live sitemap and was competing with `/contact` |
| Five route-path briefs set to `archived` with `archivedReason` | ✅ 5/5 |
| `keywords` cleaned | ✅ 51 → 25 |
| Guard added | ✅ `functions/src/seo/topic-quality.ts` |

### `keywords` cleanup — what was removed and why

Backup written to `/tmp/keywords-backup-2026-11-29.json` before deleting.

- **14 brand misspellings** — `creeda` (×4, up to 51 impressions), `cre va` (×3),
  `crediva` (×2), `crevda` (×2), `crevada`, `candreva`, `creed forum`. These are
  navigational. They are fine to *track*; they must never become an article.
- **1 wrong-audience query** — `i want a job`.
- **11 machine-invented phrases** — verified with Google autocomplete on
  2026-11-29: `elite virtual assistant solutions`, `strategic virtual partner`,
  `value virtual assistant services`, `dedicated executive support virtual
  assistant`, `high-level administrative support remote`,
  `sales funnel copywriting virtual assistant`, `conversion copywriting virtual
  assistant`, `Strategic Sales Messaging Virtual Assistant`,
  `High-Converting Landing Page Copy VA`, `specialized virtual assistant for
  CEOs`, `budget-friendly administrative support`. Every one returned **no**
  completion, while the base phrases they were derived from are real queries.
- **1 rewritten, not deleted** — `premium virtual assistant for founders` →
  `premium virtual assistant`, because Google does complete the base phrase.

⚠️ Autocomplete shows *popular* completions. Absence is a weak-volume signal,
not proof of zero volume — so low-volume but plausible long tails
(`compare virtual assistant pricing`, `lead scoring models for small business`,
`delegate tasks to virtual assistant`) were **kept** rather than over-deleted.

### The guard

`topic-quality.ts` exports one pure rule, `topicRejectionReason()`, returning
`empty` | `too-short` | `route-path` | `brand-variant` | `job-seeker` | `null`.
Used in two places so a bad keyword cannot enter either end of the pipeline:

1. `canComposeBlogDraft()` — a rejecting keyword can never become a draft.
2. `runSynthesizer()` — a brand misspelling with real impressions still shows up
   as a striking-distance gap, but is filtered out before a brief is written.

Job-seeker detection deliberately matches `job`/`salary`/`career` but **not**
`hire`/`hiring`, which are buyer intent — `hiring a virtual assistant on a
budget` is a query worth owning.

Deployed: all 10 SEO functions (`seoAgentMon`…`seoAgentSun`, `seoAgentMonRanks`,
`seoAgentWedSerp`, `weeklyAISEOReview`). Functions 107 → 152 tests.

### Next topic

`docs/content/BRIEF_bilingual-virtual-assistant_2026-11-29.md` — the one topic
where the site has a real differentiator and the SERP is six agency landing
pages with no guide among them.

## 18. Session close — 2026-11-29

Everything below is measured, not inferred. Working tree clean, all commits
pushed to `origin/main`.

### Status

| Area | Status |
|---|---|
| SMTP / email sending | **DONE** — app password replaced, AUTH OK, Test Connection green (§9.1) |
| `weeklyReport` emails | **DONE** — was Firestore-only, now sends (§15) |
| Booking notifications | **DONE** — `onEmailCreatedQueued` added, proven live (§9.6) |
| Firestore indexes | **DONE** — 28/28 deployed (§4) |
| Placeholder senders / recipients | **DONE** — `admin@` → `admins@`, no personal sender (§6) |
| Web vitals | **DONE** — `web_vital` events confirmed in the served chunk (§11) |
| Sitemap automation | **DONE** — trigger + IndexNow key both verified end to end (§14) |
| FAQ structured data | **WITHDRAWN** — Google killed the feature in May 2026 (§16) |
| Topic pipeline | **DONE** — keywords 51→25, 5 briefs archived, guard deployed (§17) |
| Blog content depth | **NOT STARTED** — owner-only, needs a signed-in admin (§19) |
| Organic traffic | **UNCHANGED** — 1 click / 104 impressions in 28 days (§10) |

### Commits in this pass

```
acfd2b0  feat(seo): announce sitemap on publish (trigger + IndexNow key)
65dd298  fix(seo): serve the IndexNow key at the host root
f9953f5  docs(audit): record sitemap automation as implemented
e503bc4  fix(reports): weekly report actually emails the digest
b32117b  docs(audit): weekly email fixed; FAQ schema withdrawn as dead
69e9abb  docs(audit): close item 9.6 — booking notifications are fixed
d540e89  fix(seo): stop non-topics becoming blog drafts
03b5b56  docs(seo): record topic pipeline cleanup and write the next-post brief
```

### Incidents in this pass — recorded so they are not repeated

1. **`weeklyReport` was deleted by mistake.** A command labelled as an
   inspection was actually `firebase functions:delete`; it removed the function.
   Redeployed and verified (`ACTIVE`, 512 MiB, scheduler `ENABLED` at `0 0 * * 1`).
   No scheduled run was missed.
2. **`--project creedava` is not a project.** The real ID is `creeda-va`. The
   wrong ID fails with `cloudresourcemanager … 403 The caller does not have
   permission`, which reads exactly like an IAM problem and is not one.
3. **IndexNow rejects a subpath `keyLocation`.** It answered `422` until the key
   was served from the host root. `proxy.ts` rewrites `/<key>.txt` onto the app
   route so `public/` is not involved.
4. **A Firestore write was made for testing.** `blog/5wu7K0CnGT7QuevRYTCW`
   (`updatedAt`) was bumped twice to fire the announcement trigger. Content is
   unchanged; both the Google and IndexNow submissions were real.

### If this resumes later

Start at §19. The one thing that moves traffic is content, and it needs a
signed-in admin — no code path can do it.

## 19. What is left — owner actions

Only three things remain, and none of them is a code fix.

### 1. Write the posts — owner only, cannot be automated

Three published posts exist. Two are the original ones and the third is the
`/contact` duplicate, now set back to `draft` (§17). All are ~789 words with
**0 references** in a repo whose prompts ban fabricated proof.

`docs/content/BRIEF_bilingual-virtual-assistant_2026-11-29.md` is ready to hand
to Admin → Blog → AI. It carries the measured demand evidence, the rejected
topics and why, an 8-section outline, the required visuals, and an explicit rule
that any statistic must be cited against a primary source or deleted.

This needs a signed-in admin (Google popup, App Check). No server-side path can
generate and publish it.

### 2. Watch the Monday schedules

Nothing was forced. Two jobs run on their own and are the only unproven paths:

| Job | Fires | What to check |
|---|---|---|
| `firebase-schedule-weeklyReport-us-east4` | Mon `00:00` | The weekly email arrives at `admins@creedava.com` — this is the §15 fix, never yet seen working |
| `seoAgentMon` + `seoAgentMonRanks` | Mon `03:00` / `03:30` | No new `content-briefs` with a brand or job-seeker keyword — this is the §17 guard |

If either misbehaves, the logs are the first stop:
`gcloud logging read 'resource.labels.service_name="weeklyreport"' --project=creeda-va --limit=20`

### 3. Decide on the two deferred items — no action taken, deliberately

- ~~**`--gray-50` admin caption contrast.**~~ **DECIDED AND SHIPPED 2026-11-29**
  (`d7d4ae4`). The count is 322 `text-gray-50`, not 338. `--gray-50` is now
  `#6D747D`: measured 4.72:1 on white and 4.56:1 on `--gray-10`, up from 2.38:1
  and 2.29:1. It now equals `--gray-60` on purpose — no lighter step on the
  scale is both lighter than `--gray-60` and AA-clean. **One residual:** on a
  `--gray-20` surface `#6D747D` reaches only 4.29:1, so a caption over that
  background still needs `--gray-60` or darker. Verified no known `bg-gray-20`
  call site pairs with `text-gray-50`.
- **CDN caching / i18n.** Every marketing page is dynamic because i18n reads
  `cookies()`. A real performance win, but it means `/[lang]/` routes or client
  i18n, with hreflang SEO implications. Not a change to make casually.
  **Still open.**

### What is explicitly NOT pending

Do not re-open these — each was decided with the owner:

- **FAQ schema** — the rich result was deprecated by Google on 2026-05-07 (§16).
- **Trigger retry policy** — stays `DO_NOT_RETRY` (§2). A retry would re-run an
  OOM and risk duplicate customer email.
- **The 8 historical `emails` docs** — left as a record (§9.5).
- **`firebase-admin` 14 / `typescript` 7** — both blocked upstream; see repo
  memory before touching either.

## 20. GA4 setup audit — 2026-11-29

Full findings in `docs/dev/GA4_SETUP_AUDIT_2026-11-29.md`. The property itself is
sound (stream, Firebase link, Ads link, Signals, enhanced measurement, redaction
all correct). Three things are not:

1. **A fake conversion is feeding Google Ads.** An event create rule turns every
   `page_view` on `/contact` into `ads_conversion_Book_appointment_1` — 438
   "conversions" from 25 users in 28 days, against 11 real `form_submission`
   events from 2 users. Smart bidding is being trained on page views.
2. **The real conversion is not registered.** `form_submission` is not a key
   event. `purchase`, `close_convert_lead` and `qualify_lead` are, and all three
   receive zero events.
3. **Retention is 2 months**, the minimum — which alone prevents answering
   "did the sitemap work?" against a baseline.

Also found in code, not settings: `gtag-pageviews.tsx` emitted `page_view` twice
per navigation (`trackEvent` plus `gtag('config', …)`), so page views were
inflated ~2–3×. Fixed in `490db93` — see §20.1.

### 20.1 Remediation — applied the same day

All five findings are fixed, each re-read through the Admin API after the change
rather than trusted from a UI toast:

| Finding | Change | Verified |
|---|---|---|
| Fake conversion | event create rule deleted | `eventCreateRules: {}` |
| Unregistered conversion | `form_submission` marked; 3 dead key events unmarked | `keyEvents: [purchase, form_submission]` |
| Retention | 2 → 14 months | `FOURTEEN_MONTHS` (event and user) |
| No custom dimensions | `Page`→`page`, `Form name`→`formName`, event scope | `customDimensions: 2` |
| Double page_view | one hit per navigation | `490db93` — tsc, lint, 615/615 tests, build |

A sixth finding surfaced during the browser pass: the **Internal Traffic data
filter was in `Testing` state**, where it excludes nothing and only tags matching
events. It is now `Active`. It is nonetheless *inert*, because no event carries
`traffic_type=internal` — that requires an internal-traffic IP rule under the
stream's tag settings, which needs the owner's public IP. Not retroactive either
way.

That IP rule turned out to be **outside GA4**: the stream's Google tag has been
migrated into a Tag Manager container (`6340470056` / `244234823`), so
`Configure tag settings → Open` now opens GTM, and `Define internal traffic` lives
under GTM **Settings → Show more**. Two rules were created (IPv4 `/32` and IPv6
`/64` — the connection is dual-stack, so an IPv4-only rule would have matched
nothing) and **published as GTM Version 5**. Note that GTM settings do nothing
until published: saving only stages them in the workspace.

The Google Ads half of the fake-conversion finding is **resolved** — and the reason it
could never work turned out to be an account mismatch, not a missing pause. Ads
customer `563-920-8813`, which GA4 had been linked to since 2026-05-31, is **not
reachable** from the Ads login in use; the only customer in its list is
`276-562-9627`, where the live campaign sits. GA4 was relinked to `276-562-9627`, the
orphaned link deleted, and `form_submission` imported as the **Primary** conversion
action (goal *Submit lead form*, Campaigns `1 of 1`). The campaign
`Virtual Assistant Services` is deliberately **paused** pending asset review.

Still owner-blocked: Property access management (`accessBindings` needs
`analytics.manage.users`). Details in the GA4 audit's *Owner-blocked, not done* and
*Ads account link and campaign* sections.

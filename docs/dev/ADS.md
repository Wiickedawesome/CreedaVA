# Google Ads — current state and how to verify it

**Kind: reference.** Describes how the Ads integration behaves today. Every
number here was measured on **2026-12-13**; anything older is labelled.

Read [`INTEGRATIONS.md`](INTEGRATIONS.md#google-ads) for the config keys and the
fallback order. This file covers what the API actually answers, what the account
actually contains, and what is still wrong with the campaign build.

> **Campaign `24623143338` is ENABLED** since 2026-12-16 13:16Z — the owner turned
> it on. Budget and structural changes are still the owner's call; nothing in this
> document authorises them.

---

## 1. What is configured

| Thing | Value |
|---|---|
| Google Cloud project | `creeda-va` (never `creedava`) |
| Ads customer ID | `2765629627` (`276-562-9627`) |
| API access level | **Basic** — 15,000 ops/day, all functionality |
| API version in code | **`v26`** — the newest that actually serves the methods |
| Firestore doc | `integrations/google-ads` — holds `clientId`, `customerId` only |
| Secrets | Secret Manager `integration-google-ads-client-secret`, `integration-google-ads-refresh-token` — overlaid by `PROVIDER_SECRETS` in `functions/src/admin.ts` |
| `developerToken` | **not set, and not needed** — sunset 2026-09-09 |

### Access levels, as they apply here

| Level | Production accounts | Keyword volume |
|---|---|---|
| Test | ✗ `CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION` | ✗ |
| Explorer | ✓ 2,880 ops/day | ✗ **blocks `KeywordPlanIdeaService`** |
| **Basic** | ✓ 15,000 ops/day | ✓ |
| Standard | manual audit, ~10–15 business days | ✓ — not required |

Basic was granted 2026-12-13. Standard is the next tier and is unnecessary.

---

## 2. Version truth — `v26`, and how that was established

`v27` **does not exist**. It was pinned in this repo for one commit on the
strength of an unauthenticated probe, and that probe was invalid.

| Call (customer `2765629627`) | `v26` | `v27` |
|---|---|---|
| `googleAds:searchStream` | **200** | **404 "Method not found"** |
| `:generateKeywordIdeas` | **200** | **404 "Method not found"** |
| unauthenticated request | 401 | 401 |

**The trap:** auth is checked *before* routing, so a version that cannot route
still answers 401 and looks alive. Any liveness probe must carry a real token.
Keep a control version (`v99`) in the same batch so a blanket success is visible
as nonsense.

`API_VERSION` lives at `functions/src/seo/keyword-volume.ts:38`; the other call
sites pin `v26` inline (`ads.ts:47`, `scheduled-sync.ts:36`,
`test-integration.ts:69`). Update all of them together.

### Proof it works right now

```bash
node scripts/probe-keyword-volume.mjs
```

Measured 2026-12-13: **exit 0, 728 keyword ideas.**

```
virtual assistant           avg/mo 22200  (ad competition MEDIUM)
virtual assistant services  avg/mo  6600  (ad competition LOW)
virtual personal assistant  avg/mo  1000  (ad competition MEDIUM)
hire a virtual assistant    avg/mo   720  (ad competition MEDIUM)
real estate virtual assistant avg/mo 1300 (ad competition LOW)
```

The probe reads the real Firestore document, prints no secrets, and exits **0**
(answered), **1** (API rejected), **2** (setup). It falls back to the
application-default credentials file when the `gcloud` CLI session has expired,
so it runs unattended.

**Ads `competition` is ad competition, not organic keyword difficulty.** The
function stores volume only. Do not present it as KD.

---

## 3. What the account actually contains

> **Superseded 2026-12-13 15:49 (commit `0693354`).** The Performance Max campaign
> described below was removed and replaced by the paused Search campaign
> `24623143338`. For the current account state see
> [`ADS_CAMPAIGN_PLAN.md`](ADS_CAMPAIGN_PLAN.md) (last applied 2026-12-16, §12).
> Read this section as the 2026-12-13 measurement snapshot only.

Measured with GAQL, not recalled.

**One campaign** — `24570370212` "Virtual Assistant Services"
- Type **Performance Max**, status **PAUSED**, bidding **`MAXIMIZE_CONVERSIONS`**
- Budget `16123871261` = `1,500,000` micros = **$1.50/day**, STANDARD delivery
- Started 2026-11-29
- **Lifetime: 0 impressions, 0 clicks, $0.00 cost, 0 conversions.** It has never
  served.

**One asset group** — literally named `"Asset Group 1"`
- 14 assets: 5 `HEADLINE`, 1 `LONG_HEADLINE`, 4 `DESCRIPTION`,
  1 `SQUARE_MARKETING_IMAGE`, 1 `LOGO`, 1 `MARKETING_IMAGE`, 1 `BUSINESS_NAME`
- That is exactly PMax's minimum set. No ad groups (PMax has none), no keywords.
- 6 search themes: "virtual assistant online", "virtual assistant", "virtual
  executive assistant", "hire a virtual assistant", + 2 more
- The Ads UI rates it **"Ad strength overall score is Poor"** and reports
  **"No audience signals provided"**

### Conversion actions

Updated 2026-12-16 (live `conversion_action` + conversion-goal queries).

| ID | Name | Status | Primary | Counted |
|---|---|---|---|---|
| `7943543028` | CreedaVA (web) `booking_confirmed` (GA4 custom, `DEFAULT`) | ENABLED | ✔ | ✔ |
| `7922952362` | Submit lead form (GA4 `form_submission`, `SUBMIT_LEAD_FORM`) | ENABLED | ✘ | ✘ |
| `7923011640` | Clicks to call (`GOOGLE_HOSTED`, CONTACT) | ENABLED | ✔ — goal Contacts is **Off**, so not biddable | ✘ |
| `7922952239` | CreedaVA (web) purchase (GA4 PURCHASE) | HIDDEN | ✘ | ✘ |

`form_submission` was demoted to secondary on 2026-12-13 and `booking_confirmed`
became the primary, counted action (`ADS_CAMPAIGN_PLAN.md` §4) — the earlier
table here showing `form_submission` as primary ✔ counted ✔ was stale.
`customer_conversion_goal` verified 2026-12-16: `CONTACT~GOOGLE_HOSTED`
`biddable=false`; `SUBMIT_LEAD_FORM~WEBSITE` was turned **off** on 2026-12-16
(`biddable=false` via `customerConversionGoals:mutate`) because its only action
is secondary — the Goals page now reads "Campaigns 0 of 1" for it, although the
unattached card still renders **Misconfigured** (0 primary actions; not
deletable via API). `DEFAULT~WEBSITE` and `PHONE_CALL_LEAD~CALL_FROM_ADS` are on.
The Ads UI also lists an **"AI-qualified call leads"** action (source Call from
Ads, Primary, in the biddable `PHONE_CALL_LEAD~CALL_FROM_ADS` goal) that the API
`conversion_action` query does not return.

`ads_conversion_Book_appointment_1`, a fabricated action recorded in
`GA4_SETUP_AUDIT_2026-11-29.md`, **no longer exists**. See §4 for why its history
still matters.

### Budgets are in micros

`1,500,000` micros is **$1.50**, not $15.00. Divide by 1,000,000 before quoting a
budget, or check the UI. This was misread once already.

---

## 4. Conversion tracking — verified end to end

Everything below was read through the GA4 Admin and Data APIs using the service
account already stored in `integrations/google-analytics`
(`creeda-va-integrations@creeda-va.iam.gserviceaccount.com`, `analytics.readonly`).
The Admin API answers on **`v1beta` and `v1alpha`** for `keyEvents` and
`googleAdsLinks`.

- **GA4 key events: three** — `purchase` (2026-02-15), `form_submission`
  (2026-11-29) and `booking_confirmed` (2026-12-13, `ONCE_PER_EVENT`).
- **GA4 → Ads link is live**: `properties/524822766/googleAdsLinks/16442110064`
  → customer `2765629627`, `adsPersonalizationEnabled: true`.
- **The site emits `form_submission`** from `contact-form.tsx`, `join-content.tsx`
  and `lp-contact-form.tsx`, each only after the submit succeeded, and
  `booking_confirmed` from `join-content.tsx`. No `ads_conversion_*` event name
  exists anywhere in the repo.
- **One hit per event (fixed 2026-12-16).** Every lead form used to double count:
  the delegated `<form data-analytics-form>` listener in `global-analytics.tsx`
  fired a second `form_submission` on the submit event itself (failed submits
  included), and `/api/booking` + `/api/contact` sent a server-side Measurement
  Protocol copy even when the browser's gtag hit had landed. The listener is
  gone and the routes only send their server hit when the browser has no `_ga`
  cookie (`getGa4ClientId()` in `lib/firebase/analytics.ts`, passed as
  `ga4ClientId`) — i.e. only as the ad-blocker fallback. Deployed in
  `build-2026-12-16-003` (commit `3128450`); verified live from the served JS
  chunks (`ga4ClientId` present, `data-analytics-form` gone).
- **2026-12-16: first real `booking_confirmed` in GA4.** Booking
  `bookings/l88y5lItxF6xdLhjP2uw` on `/join` (2026-12-24 09:00) reached GA4
  realtime — as 2, because of the double count above. Ads "All conv." was still
  0.00 / Awaiting conversions at 17:20Z (GA4 → Ads import lag ≤24h).

### Traffic, last 30 days (2026-11-14 → 2026-12-13)

130 sessions · 105 users · 491 pageviews · 69% engagement.

| Channel | Sessions | Top pages | Views |
|---|---|---|---|
| Direct | 96 | `/` | 165 |
| Organic Search | 28 | `/contact` | 71 |
| Paid Search | 5 | `/join` | 51 |
| Organic Social | 1 | `/about`, `/services` | 38 each |

**`form_submission` fired once. `purchase` fired zero times.**

### The fake conversion's history

`ads_conversion_Book_appointment_1` recorded **68 events, every one between
2026-11-14 and 2026-11-28** — 48 of them on 11-23 alone — then stopped exactly
when `form_submission` became a key event on 11-29.

Consequence: the action is gone, but **any 30-day report covering 11-14…11-28
still shows 68 fake conversions**. Set the baseline to **2026-11-29 onward**.
Never read a 68-conversion jump as real demand.

---

## 5. Known problems in the campaign build

Not fixed, because changing a live campaign is the owner's decision.

| # | Severity | Problem |
|---|---|---|
| 1 | `blocker` | `MAXIMIZE_CONVERSIONS` with **zero conversion history**. There is no signal to learn from; the first week is spent guessing. |
| 2 | `should-fix` | **$1.50/day** cannot produce enough clicks to exit learning in a useful window. |
| 3 | `should-fix` | One asset group at PMax's minimum, rated **Poor**, with **no audience signals**. PMax has almost nothing to optimise. |
| 4 | `cosmetic` | "Clicks to call" is `primary_for_goal: true` with `include_in_conversions_metric: false`, but its goal (Contacts, `CONTACT~GOOGLE_HOSTED`) is **Off** — `customer_conversion_goal.biddable = false`, `campaign_conversion_goal.biddable = false`, `goalConfigLevel: CUSTOMER` — so it is **not biddable and not counted**: dormant, no bidding or reporting effect. Earlier wording here ("it steers bidding") was wrong. Cannot be edited: `conversionActions:mutate` → `MUTATE_NOT_ALLOWED` (update and remove), UI action optimization read-only. Verified 2026-12-16. |
| 5 | `nice-to-have` | `"Asset Group 1"` is the default name; nothing records what it targets. |

The honest constraint behind all five: **1 real conversion on 130 sessions in 30
days.** Any plan has to work from that number, not from an assumed funnel.

---

## 6. Reading the integration status correctly

- `integrations/google-ads.lastTestMessage` is a **snapshot**, not live status.
  It said "No refresh token or refresh handler callback is set." for a day after
  the credentials were correct. Re-run `testIntegration`; do not trust the text.
- The `integrations` collection also holds **9 orphan documents** with random IDs
  (`01kuRtMieMc4mXdzcpvp`, `BwVq8XkGMdATlh1CTumV`, `C2phA3jygFDNiaLVxE9v`,
  `PSj85za9QDBhrvgyVz5D`, `XBGuSaE1olXy9p1nmIR6`, `YqEeutI97tuAdtCsz2pk`,
  `ZslBrMx7V0BLZDgbjJa8`, `pce5ByGEhbs78HPgE8Wq`), all reporting FAIL. They are
  duplicates from an older write path. `getIntegrationConfig` reads
  `doc(provider)` first and falls back to a `where("provider","==",…)` query, so
  it is unaffected — but **`functions/src/google-sheets.ts` uses only the query**,
  so a stray `provider` field there could shadow the real doc. Not deleted:
  deletion needs the owner's word.

---

## 7. Tooling that exists — do not rebuild it

- **Official Google skills**, repo `google/skills/skills/ads`, installed into
  `.agents/skills/` (gitignored) with the lock file at `skills-lock.json`
  (committed). Restore with `npx skills install`.
- **Official Google Ads MCP server**, `google-ads-mcp==0.0.6`, venv at
  `~/.local/share/creedava-ads-mcp` (outside the repo). Portable config is the
  repo-root `.mcp.json` (gitignored) — top-level `mcpServers`;
  `.vscode/mcp.json` with `servers` is the **deprecated** format, and env refs
  are `${NAME}`, not `${env:NAME}`.
- Read-only is enforced by `scripts/google-ads-mcp-tools.yaml`
  (`customers`/`search`/`metadata` on; `labels`/`assets` off). Proof it loaded:
  the startup log omits `No local 'tools_config.yaml' found`.

---

## 8. Credentials on this machine

Never paste secrets into chat or a doc.

| File | Purpose | Mode |
|---|---|---|
| `~/.config/gcloud/ads-oauth-client.json` | Desktop OAuth client for `creeda-va` | `0600` |
| `~/.config/gcloud/application_default_credentials.json` | ADC used by the MCP server and the probe | default |

The `scopes` array in the ADC **file** is empty; the token exchange still grants
`adwords`. Verified by a successful `listAccessibleCustomers`. **Do not** judge
the ADC by the file's `scopes` — probe it.

gcloud's own client ID can never carry this project's access level: the level
follows the project that owns the OAuth client, not the account.

---

## 9. What is still open

1. **Campaign `24623143338` is ENABLED** (since 2026-12-16 13:16Z) and serving.
   It serves Search + Search Partners (Search Partners re-enabled 2026-12-27 by
   a Google recommendation — owner accepts it), US + Canada, presence-only.
   Broad-match keywords were paused 2026-12-31 — see `ADS_CAMPAIGN_PLAN.md` §13.
2. ~~**Application Hosting has not shipped this change.**~~ — deployed long
   since; the settings-page copy is live.
3. ~~**`css-what` 6.2.2 dependency alerts**~~ — **closed 2026-12-28** together
   with the `domutils` (×6) and `parse5` alerts: `cheerio@1.2.0` was replaced
   with `node-html-parser@9` (commit `51e7d4d`), whose `css-select@7` chain
   resolves `domutils@4.1.2` and drops `parse5` entirely. The functions code
   pair swap is committed; the function deploy is pending a Firebase CLI
   re-auth as `john@creedava.com` (CLI is signed in as another account).
4. **`best cheap virtual assistant`** (Small Business VA, PHRASE, ENABLED, 0
   impressions ever) is shadowed by the restored `best` / `cheap` campaign
   negatives — a negative always wins. Pause the keyword or drop one negative
   (owner's call, 2026-12-31).
5. **The "Finish setting up conversion tracking" card** stays until an ad click
   converts; its Apply button opens a "create a conversion action" wizard — do
   not click it.

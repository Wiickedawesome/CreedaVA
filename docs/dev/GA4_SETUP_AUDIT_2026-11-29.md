# GA4 setup audit — measured 2026-11-29

Read-only audit of the live GA4 property via the Admin API from the
`creeda-va-integrations` service account. No setting was changed by the agent.

| | |
|---|---|
| Account | `accounts/384689676` — "CreedaVA", region US |
| Property | `properties/524822766` — "CreedaVA", `BUSINESS_AND_INDUSTRIAL_MARKETS`, `America/New_York`, USD, **STANDARD** (free) |
| Data stream | `13643463474` — `WEB_DATA_STREAM`, "Creeda-VA", **`G-5DC2T0DSDW`**, `https://creedava.com` |
| Firebase link | `projects/53722795216` (this project) since 2026-02-15 |
| Google Ads link | customer `5639208813`, created 2026-05-31 by `john@creedava.com` |

⚠️ **The Admin API splits across versions.** Most settings endpoints 404 on
`v1beta` and only answer on `v1alpha`. Any future script must use `v1alpha` for
`attributionSettings`, `googleSignalsSettings`, `reportingIdentitySettings`,
`audiences`, `calculatedMetrics` and `firebaseLinks`. This cost two failed runs
before it was noticed — it is not a permissions problem.

## P0 — a fake conversion is driving Google Ads bidding

**`ads_conversion_Book_appointment_1` recorded 438 conversions from 25 users in
28 days.** It is not a booking. An **event create rule** turns every `/contact`
page view into a conversion:

```json
{"destinationEvent":"ads_conversion_Book_appointment_1",
 "eventConditions":[
   {"field":"event_name","comparisonType":"EQUALS","value":"page_view"},
   {"field":"page_path","comparisonType":"STARTS_WITH_CASE_INSENSITIVE","value":"/contact"}]}
```

So *looking at* the contact page equals "booked an appointment". Measured against
reality: **11 real `form_submission` events from 2 users** in the same window.

Why this is expensive rather than merely untidy: the Google Ads account is linked
and consuming this as a conversion action. Smart bidding trains on it, so it
optimises for people who *land* on `/contact` — including every bounce — instead
of people who submit. Every day this runs, the bidding model gets worse.

**Do this first:** GA4 → Admin → Data display → **Events** → *Create event* → delete
the rule that maps `page_view` on `/contact` to
`ads_conversion_Book_appointment_1`. Then check Google Ads → Goals → Conversions
and repoint or pause that action, because deleting the rule leaves Ads with no
incoming conversion.

## P1 — the real conversion is not marked as one

`form_submission` is the only genuine conversion the site produces and it is
**not a key event**. `keyEvents` currently holds:

| Key event | Received in 28 days | Assessment |
|---|---|---|
| `ads_conversion_Book_appointment_1` | 438 | **fake** — see P0 |
| `purchase` | 0 | dead: no e-commerce exists on this site |
| `close_convert_lead` | 0 | dead: custom, created 2026-02-21, nothing sends it |
| `qualify_lead` | 0 | dead: custom, created 2026-02-21, nothing sends it |
| `form_submission` | **11** | **real, and not registered** |

Events the site actually sends (from source, all route-scoped):
`page_view`, `session_start`, `scroll_depth`, `cta_click`, `outbound_click`,
`form_submission`, `web_vital`.

Fix: mark `form_submission` as a key event. Leave `purchase` alone or delete it —
harmless either way once nothing claims it is a conversion.

## P2 — data retention is the 2-month minimum

`eventDataRetention: TWO_MONTHS` (the floor). `userDataRetention: FOURTEEN_MONTHS`.

Consequence that matters right now: any comparison longer than 60 days is
impossible, so the question "did the sitemap and IndexNow work?" cannot be
answered against a baseline in a few weeks. There is no reason not to hold 14
months — it costs nothing on the free tier except storage, which is pruned
anyway.

## P3 — zero custom dimensions, while the site sends real parameters

`customDimensions: 0`, `customMetrics: 0`, `calculatedMetrics: 0`.

Every event carries a `page` parameter, and several carry useful payloads. GA4
collects these but **cannot report on them until they are registered as custom
dimensions**, so in practice they are invisible:

| Parameter | Sent by | Suggested scope | Value |
|---|---|---|---|
| `page` | every event | Event | Split any event by route without rebuilding the report |
| `formName` | `form_submission` | Event | `contact` vs `booking` |
| `cta` | `cta_click` | Event | Which CTA converts |
| `entryReferrer` | `session_start` | Event | Where a session actually began |
| `threshold` | `scroll_depth` | Event | 25/50/75/90 read depth |
| `service` | `form_submission` | Event | Which service was requested |

Start with `page` and `formName`; they are the two that make the dashboard
usable.

## P4 — `page_view` is counted two or three times per navigation

Not a settings problem — a code bug. `components/layout/gtag-pageviews.tsx`
sends a page view twice for the same navigation:

```ts
void trackEvent("page_view", pagePath);      // → gtag("event", "page_view")
window.gtag("config", gaId, { page_path: pagePath }); // → also emits page_view
```

`gtag('config', …)` with a `page_path` sends its own `page_view` hit, so each
route change is counted twice; the inline `gtag('config')` in
`app/(marketing)/layout.tsx` adds a third on first load.

Measured: **5,062 `page_view` / 106 users** (≈48 each) against 334
`session_start`. Users and sessions are unaffected (they deduplicate), but page
views per session, engagement rate and "top pages" are all inflated roughly 2–3×.

This is **not fixed** — it changes analytics behaviour and needs approval. The
clean fix is `send_page_view: false` on the inline `config` and a single
`trackEvent("page_view")`.

## Verified healthy — do not "fix" these

| Setting | Value |
|---|---|
| Google Signals | `GOOGLE_SIGNALS_ENABLED` |
| Consent | `GOOGLE_SIGNALS_CONSENT_CONSENTED` |
| Reporting identity | `BLENDED` (observed + modelled; correct for this traffic volume) |
| Attribution | `PAID_AND_ORGANIC_CHANNELS_DATA_DRIVEN`, 30-day acquisition / 90-day other |
| Enhanced measurement | **all on** — scrolls, outbound clicks, site search (`q,s,search,query,keyword`), video, file downloads, page changes, form interactions |
| Email redaction | `emailRedactionEnabled: true` |
| Ads personalisation | enabled on the link and on both audiences |
| Ads data export scope | `GOOGLE_PAID_CHANNELS` |

`formInteractionsEnabled: true` is why `form_start` (15) is recorded — that is
correct and worth keeping.

## Could not verify — stated rather than guessed

- **Who has access to this property.** `accessBindings` returned `403 Request had
  insufficient authentication scopes` — the service account holds `analytics.readonly`,
  and reading user permissions needs `analytics.manage.users`. Confirm the member
  list in the UI instead.
- **Data filters.** `dataFilters` returned 404 on both `v1beta` and `v1alpha`;
  the endpoint did not resolve, so their existence is unknown. Check Admin → Data
  settings → Data filters manually.

## Optional, not recommended yet

- **BigQuery export** (`bigqueryLinks: 404`) — free on standard GA4, but pointless
  until there is event volume worth querying. Revisit if retention or sampling
  ever becomes a real constraint.
- **Custom audiences** — only the two GA4 defaults exist (`All Users`, and
  `Purchasers`, which can never populate because nothing sends `purchase`).
  Audiences need traffic and a defined goal before they help; with 2 converting
  users in 28 days there is nothing to build a lookalike from.

## Note on time zones

The property reports in `America/New_York`. The scheduled Cloud Functions use
Belize time (UTC-6) per `functions/src/config.ts`. That is a 1–2 hour offset
depending on daylight saving, so an 8 a.m. Belize digest lands at 9–10 a.m. New
York. Harmless, but do not compare a digest's "yesterday" with a GA4 report
without accounting for it.

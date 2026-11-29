# GA4 setup audit — measured 2026-11-29

Audit of the live GA4 property via the Admin API from the
`creeda-va-integrations` service account, followed by hands-on remediation in the
GA4 browser UI (2026-11-29).

**Status: P0, P1, P2, P3, P4 and P5 are applied and re-verified by API read.**
One owner-blocked item remains — the Google Ads side of P0, which needs a signed-in
Ads session. See [Remediation applied](#remediation-applied--2026-11-29).

The service account holds `analytics.readonly`, so it could read settings but not
write them. Every change below was made through the browser UI and then re-read
through the API to confirm the stored value — not inferred from a success toast.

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

**Status — GA4 half DONE, Ads half BLOCKED.** The create rule was deleted; API
re-read returns `eventCreateRules: {}`. The Google Ads conversion action
`ads_conversion_Book_appointment_1` still exists at customer `5639208813` and now
receives nothing, so it will simply stop reporting. Pausing it in Ads needs a
signed-in Google Ads session — the agent's browser session is not authenticated
there and did not attempt credentials.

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

**Status — DONE.** Unmarked `ads_conversion_Book_appointment_1`,
`close_convert_lead` and `qualify_lead`; marked `form_submission`. API re-read:
`keyEvents: [purchase, form_submission]`. GA4 will not let `purchase` be unmarked
(standard event, toggle disabled), so it stays.

Note on sequencing: the quoted UI warning when unmarking a key event reads *"If you
unmark this key event, then no data for this event will be associated with
conversions in any linked account such as Google Ads."* That is the desired
outcome here, but it also means Ads lost its feed in the same minute the create
rule was deleted — the two changes are coupled, not independent.

## P2 — data retention is the 2-month minimum

`eventDataRetention: TWO_MONTHS` (the floor). `userDataRetention: FOURTEEN_MONTHS`.

Consequence that matters right now: any comparison longer than 60 days is
impossible, so the question "did the sitemap and IndexNow work?" cannot be
answered against a baseline in a few weeks. There is no reason not to hold 14
months — it costs nothing on the free tier except storage, which is pruned
anyway.

**Status — DONE.** Admin → Data collection and modification → Data retention set
to **14 months**. API re-read: `eventDataRetention: FOURTEEN_MONTHS`,
`userDataRetention: FOURTEEN_MONTHS`. Not retroactive — the 2 months already aged
out are gone.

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

**Status — DONE (first two only).** Admin → Data display → Custom definitions →
Create custom dimension, scope **Event**:

| Dimension name | Parameter |
|---|---|
| `Page` | `page` |
| `Form name` | `formName` |

API re-read: `customDimensions: 2`. The other four parameters in the table remain
unregistered — add them only if a report needs them, since each one is a permanent
schema slot.

Caveat: custom dimensions are not retroactive either. `Page` and `Form name` only
have values on events collected after creation.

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

**Status — FIXED** in `490db93` `fix(analytics): count page_view once per navigation`.
`trackEvent` was split so Firestore logging no longer implies a GA4 hit
(`logFirestoreEvent`), the inline config now carries `send_page_view: false`, and
`gtag-pageviews.tsx` emits exactly one `page_view` per navigation.

Verified by `tsc --noEmit` clean, lint clean, 615/615 tests, production build OK.
The 2–3× inflation already recorded cannot be corrected — GA4 has no historical
rewrite. Treat any page-view-per-session figure before `490db93` as roughly 2–3×
the truth; sessions and users are unaffected.

## P5 — the internal-traffic filter was in Testing, so it excluded nothing

Admin → Data collection and modification → **Data filters** held one filter:

| Name | Operation | Condition | State found |
|---|---|---|---|
| Internal Traffic | Exclude | `traffic_type` exactly matches `internal` | **Testing** |

In *Testing* state a filter does not exclude anything — matching events are merely
tagged with a `Test data filter name` dimension for inspection. Every internal
visit was therefore counted normally, which is the likely source of the noisy
headline tiles ("Active users 108, increased by 134.8%", "United States traffic
surge — 166 views from 0", "/contact views 0 → 48").

**Status — filter set to ACTIVE.** GA4 showed the *"Filter changes are by nature
destructive and irreversible"* warning; activating is nonetheless safe here because
**nothing on the site sends `traffic_type=internal`**, so the filter matches no
events and cannot drop real data. Data filters list re-read: the row now shows
`Active`.

**Still incomplete — needs the owner.** An *Internal traffic* filter only fires when
the traffic is first *identified*, and that is a separate setting. That setting has
**moved out of GA4**, which is why it reads as missing.

### Where "Define internal traffic" actually lives now

The stream's Google tag was migrated into a **Tag Manager container**
(account `6340470056`, container `244234823`). GA4 states this in the panel:

> *"Your Google tag has been upgraded to a Tag Manager container. You can find your
existing Google tag settings in the Settings tab."*

So the old path GA4 documentation still describes — Admin → Data streams →
**Configure tag settings** → *Define internal traffic* — no longer resolves. The panel
opens a GTM iframe instead. The working path is:

**Admin → Data streams → `Creeda-VA` → Configure tag settings → Open**
→ *(GTM panel)* → **Settings** → **Show more** → **Define internal traffic**

⚠️ **GTM settings are not live until published.** Saving a rule only adds it to the
workspace; the container header then reads `Workspace Changes: N`. Publish via
**Submit → Publish and Create Version → Publish**. A saved-but-unpublished rule is
indistinguishable in the list from a live one — this is the same class of trap as
leaving the GA4 filter in `Testing`.

### What was configured — 2026-11-29

Two rules were created rather than one rule with two IP rows, because GA4 does not
document whether multiple IP conditions in one rule are OR'd; separate rules are
unambiguously independent.

| # | Rule name | `traffic_type` | Match |
|---|---|---|---|
| 1 | `Owner home (Comcast TN)` | `internal` | CIDR `174.161.1.222/32` |
| 2 | `Owner home IPv6 (Comcast TN)` | `internal` | CIDR `2601:840:8700:550::/64` |

**Both stacks matter.** PTR for the IPv4 is `c-174-161-1-222.hsd1.tn.comcast.net` —
a Comcast residential line. The browser resolves over IPv6 through this connection,
so an IPv4-only rule would have matched nothing.

**Status — PUBLISHED.** Container **Version 5**, `Live, Latest`, published
2026-11-29 13:18 by `john@creedava.com`, description listing both rules.
`Workspace Changes` returned to 0.

⚠️ **Residual risk, stated plainly.** `174.161.1.222/32` is a **DHCP** residential
address. When Comcast reassigns it the rule silently stops matching and the noise
returns with no error and no alert. The IPv6 `/64` is the sturdier half but can also
change. Re-check after any router replacement, modem swap, or ISP communication. The
check is: Admin → Data filters → does the dashboard still count your own visits?

Rollback, if ever needed: GTM → Versions → publish **Version 4**. But excluded data
is not recoverable, so rollback only stops further loss.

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
- **Data filters.** `dataFilters` returned 404 on both `v1beta` and `v1alpha`; the
  endpoint did not resolve. Checked in the UI instead — see P5. One filter,
  `Internal Traffic`, found in *Testing* and now *Active*.

## Remediation applied — 2026-11-29

Every row below was changed in the GA4 UI and then re-read through the Admin API,
so the "verified by" column is an observed stored value rather than a UI toast.

| # | Change | Verified by |
|---|---|---|
| P0 | Deleted event create rule mapping `page_view` + `/contact` → `ads_conversion_Book_appointment_1` | `eventCreateRules: {}` |
| P1 | Unmarked `ads_conversion_Book_appointment_1`, `close_convert_lead`, `qualify_lead`; marked `form_submission` | `keyEvents: [purchase, form_submission]` |
| P2 | Data retention 2 → **14 months** (event and user) | `eventDataRetention` / `userDataRetention` = `FOURTEEN_MONTHS` |
| P3 | Created event-scoped dimensions `Page`→`page`, `Form name`→`formName` | `customDimensions: 2` |
| P4 | One `page_view` per navigation (`490db93`) | `tsc`, lint, 615/615 tests, build |
| P5 | `Internal Traffic` data filter Testing → **Active** | Data filters row reads `Active` |
| P5 | Internal-traffic IP rules created in the GTM container and **published** | Container Version 5 `Live, Latest`; workspace changes 0 |

### Owner-blocked, not done

1. **Google Ads cleanup for P0.** Sign in at `ads.google.com`, customer
   `5639208813` → Goals → Conversions. Pause or remove
   `ads_conversion_Book_appointment_1` (it now receives nothing), and import
   `form_submission` from GA4 as the booking conversion. Until this is done the
   Ads account has no working conversion action — which stops the bad bidding but
   also stops learning.
2. **Property access review.** `accessBindings` is still unreadable by the service
   account (`analytics.manage.users` not held). Check Admin → Property access
   management and confirm only intended people hold Editor or Administrator.

### Ads account IDs — measured, worth reconciling

Three different identifiers appeared in one afternoon. They are not necessarily
three accounts:

| ID | Where seen | What it is |
|---|---|---|
| `5639208813` | GA4 → Admin → Product links → Google Ads | Ads **customer ID** (10-digit) |
| `AW-18200615801` | GTM container → Google destinations | Ads **Google tag / conversion ID** |
| `8685891313` | Ads tab URL, `mode=signup` | Google's own **campaign-signup** flow ID |

The first two are different ID namespaces for the same account and normally do not
match. Before pausing any conversion, confirm which account the Ads console is
actually showing — an action paused in the wrong account does nothing.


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

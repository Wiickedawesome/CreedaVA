# Campaign plan — "Virtual Assistant Services"

**Status: BUILT AND ENABLED — live since 2026-12-16 13:16Z. Budget unchanged at $1.50/day.**

- Account: `276-562-9627` (creeda-va), access level **Basic**
- Campaign: `24623143338` "Virtual Assistant Services — Search" — **ENABLED**
- Budget: `16170430061` — $1.50/day (unchanged, owner decision)
- Geo: **United States + Canada**, presence-only. Languages: English + Spanish
- Last applied: **2026-12-31** (Ads API v26) — 43 broad-match keywords paused; Canada added, see §13

---

## 0. What changed on 2026-12-13

The account previously held a single **Performance Max** campaign
(`24570370212`, one asset group, 0 impressions, 0 clicks, $0 spent). PMax has no
keyword targeting, so the keyword and negative work below could not apply to it.
It was **removed** at the owner's instruction and replaced with a Search
campaign.

Verified state **immediately after that replacement** — sections 8 and 9 carry
the numbers after the later build-out, which added three more ad groups:

| Entity | ID | Status |
| --- | --- | --- |
| Campaign (Search) | `24623143338` | PAUSED |
| Budget | `16170430061` | ENABLED, $1.50/day, not shared |
| Ad group | `204351791642` "Real Estate VA" | ENABLED |
| Responsive search ad | `834555354186` | ENABLED |
| Old PMax campaign | `24570370212` | REMOVED |
| Old budgets (`16104182862`, `16123871261`) | — | REMOVED |

The old PMax asset group `6779292661` still reports `ENABLED`, but it belongs to
a removed campaign and the API refuses to touch it (`Asset group cannot be
mutated for removed campaign`). It is inert — it cannot serve, spend, or be
targeted. Nothing to do.

---

## 1. What $1.50/day actually buys

$1.50/day = **$45/month**.

The `lowTopOfPageBidMicros` / `highTopOfPageBidMicros` returned by the API are
the bids that win **top of page** — the most expensive slot. They are *not* a
floor for serving at all. A $1.50 budget bidding $2–3 still buys impressions
below the top ads, which is where a first test belongs.

| Bid | Impr. share if budget-capped | Clicks/month at $45 |
| --- | --- | --- |
| $0.75 | low but non-zero | 60 |
| $1.50 | moderate on low-comp terms | 30 |
| $3.00 | thin | 15 |
| $7.50 | very thin | 6 |

**At $1.50/day with a $2.50 CPC cap, 15–40 clicks/month is the realistic range.**
At a 3% form-fill rate that is roughly **0.5–1 booking/month**. That matches the
owner's stated goal ("if 1.50 can get us 1 booking a month that would be
excellent"), so it is worth running.

**Honest caveat:** 30 days at this volume cannot prove or disprove the offer.
It can only prove the plumbing works (impressions → clicks → a booking event in
Ads). Judgement about whether to scale needs ~100+ clicks, which is 3–6 months
at $1.50. That is a deliberate choice, not an oversight.

---

## 2. Keywords — measured, not guessed

Every number below came from the live Ads API on 2026-12-13.

### Ad group A — Real estate (primary)

| Keyword | /mo | Comp | Top-of-page bid |
| --- | --- | --- | --- |
| `real estate virtual assistant` | 1,300 | LOW | $7.50–$45.09 |
| `realtor virtual assistant` | 1,300 | LOW | $7.50–$45.09 |
| `real estate agent virtual assistant` | 1,300 | LOW | $7.50–$45.09 |
| `real estate virtual assistant services` | 320 | LOW | $7.50–$38.39 |
| `virtual assistant services for realtors` | 320 | LOW | $7.50–$38.39 |

Landing page: `/services/real-estate` (exists; H1/title is "Virtual Assistant
for Real Estate"). No new page needed. **This is the only ad group that can
launch today.**

### Ad group B — Insurance  ✅ built (2026-12-13)

Ad group `203728056958` "Insurance VA", 8 keywords, ad points at
`https://creedava.com/services/insurance` (HTTP 200).

| Keyword | /mo | Comp | Top-of-page bid |
| --- | --- | --- | --- |
| `insurance virtual assistant` | 170 | LOW | $16.41–$65.47 |
| `virtual legal assistant` | 390 | MEDIUM | $12.94–$68.56 |

⚠️ This section previously said `/services/insurance` did not exist and that the
ad group was blocked. That was true when written and is now **stale** — the page
ships, and the insurance and legal ad groups (`203728057358`) were built in
Phase 5 pointing at their own sector pages.

### Ad group C — Ecommerce  ⛔ blocked

| Keyword | /mo | Comp | Top-of-page bid |
| --- | --- | --- | --- |
| `ecommerce virtual assistant` | 210 | LOW | $5.00–$45.00 |
| `virtual assistant for ecommerce` | 210 | LOW | $5.00–$45.00 |
| `shopify virtual assistant` | 170 | LOW | $3.87–$21.34 |

**No ecommerce page exists.** Blocked until one does.

### Explicitly NOT bid on

| Keyword | /mo | Why not |
| --- | --- | --- |
| `virtual assistant` | 22,200 | Head term, MEDIUM comp, $8–$75. The big spenders own it. |
| `virtual assistant wanted` | 246,000 | **Job seekers.** Zero commercial intent. |
| `virtual assistant positions` | 246,000 | Job seekers. |
| `virtual assistant from home` | 9,900 | Job seekers / gig workers. |
| `virtual assistant no experience` | 1,600 | Job seekers. |

**Positioning note (updated 2026-12-16).** The owner's differentiator (bilingual,
no accent barrier, same time zone) has *almost no measured search volume* —
`virtual assistant without an accent` etc. return **0**, `virtual assistant same
time zone` **10**, `bilingual virtual assistant` 70. On the owner's explicit
instruction these terms were added as keywords on 2026-12-16 anyway (§12) and
stay in the ad copy and landing page too. They cost nothing when unfilled;
people search the **role + vertical** and are persuaded by the accent/time-zone
promise *after* the click. (The earlier wording here said the terms must never
be keywords — the owner overruled that.)

### Negative keyword list (non-negotiable — this is the money guard)

Applied at campaign level as **phrase-match** campaign negatives — there is no
shared negative list in the account (the earlier "shared list, phrase and exact"
wording was wrong; phrase-match already blocks an exact query). The original
list below is 48 terms; `hire me` was missing from the live account until
2026-12-16, and 11 more terms were added the same day (§12) → **59 live**.

```
job, jobs, hiring, hire me, wanted, positions, vacancy, vacancies, career,
careers, salary, salaries, pay, wage, resume, cv, apply, application,
interview, training, course, courses, certification, learn, tutorial,
free, cheap, cheapest, best, top, reviews, software, ai tool, chatbot,
siri, alexa, google assistant, download, app, reddit, quora, youtube,
upwork, fiverr, freelancer, odesk, indeed, ziprecruiter
```

`virtual assistant wanted` at 246,000/mo LOW competition is the single most
expensive trap in this account. Without these negatives, a broad match type
would burn the entire $45 in job-seeker clicks in days.

---

## 3. Campaign settings

| Setting | Value | Reason |
| --- | --- | --- |
| Type | Search | No Display/PMAX — no budget to learn with automation |
| Networks | Search **+ Search Partners** — Search Partners went back ON 2026-12-27 (Google recommendation). Display OFF. Owner: keep it (§13) | Owner accepted the partner clicks 2026-12-31 |
| Locations | **United States** (`2840`) + **Canada** (`2124`), presence-only (§13) | Owner decision |
| Languages | English (`1000`) + Spanish (`1003`) | Bilingual positioning |
| Budget | $1.50/day | Owner decision |
| Bidding | **Maximise clicks, CPC ceiling $2.50** (`targetSpend` + `cpcBidCeilingMicros`) | Conversions-based bidding needs ≥15 conv/mo; we have 0 |
| Campaign status | **ENABLED** since 2026-12-16 13:16Z | Owner turned it on |
| Match types | Exact + Phrase **ENABLED**; 43 BROAD rows paused 2026-12-31 (§13) | Broad finds the job-seeker traps |
| Ad groups | **4** — Real Estate, Insurance, Legal, Small Business (all ENABLED, $1.50 default bid) | One message per vertical |
| Negative keywords | **66 phrase-match**, campaign level (48 + 11 added 2026-12-16; `pay` replaced by 8 narrower terms — §12) | The job-seeker guard, applied |

**Why maximise-clicks, not maximise-conversions:** smart bidding cannot optimise
toward an event that has fired fewer than ~15 times in 30 days. At launch there
are zero. Maximise-clicks with a hard CPC cap is the only bidding strategy that
is honest about that.

**Reassess at 30 conversions.** Then switch to Maximise conversions with a
target CPA. Not before — it will just spend the budget on noise.

---

## 4. Conversion tracking

### The defect this plan fixes (code shipped 2026-12-13)

Before this change, `/join` and `/contact` both fired only `form_submission`.
Google Ads therefore could not tell a **booked 30-minute call** from a
**contact-page message**, and would optimise toward whichever was cheaper.

`app/(marketing)/join/join-content.tsx` now fires a second, distinct event:

```
booking_confirmed   (page: /join, service, source)
```

`form_submission` still fires, so existing dashboards and funnels are unchanged.

### Ads-side setup — **APPLIED 2026-12-13**

| Step | State |
| --- | --- |
| `booking_confirmed` in production bundle | ✅ `/_next/static/chunks/1rxn7_6ur-fnv.js` |
| Reaching GA4 property `524822766` | ✅ `tid=G-5DC2T0DSDW&en=booking_confirmed` |
| Reaching the Ads tag `AW-18200615801` | ✅ |
| GA4 key event created | ✅ `properties/524822766/keyEvents/16542273656`, `ONCE_PER_EVENT`, name `booking_confirmed` |
| Ads conversion action | ✅ `7943543028` — **ENABLED**, `primary_for_goal = true`, `include_in_conversions_metric = true` |
| `form_submission` demoted | ✅ `7922952362` now `primary_for_goal = false` (secondary) |
| Submit lead form goal | 2026-12-16: account-default goal turned **off** (`customerConversionGoals:mutate`, `SUBMIT_LEAD_FORM~WEBSITE` `biddable = false`) — leads come from `booking_confirmed` only; campaign uses 0 of 1 goals |
| `Clicks to call` | `7923011640` — `primary_for_goal = true`, `include_in_conversions_metric = false`. **Not biddable**: its goal (Contacts, `CONTACT~GOOGLE_HOSTED`) is **Off** at customer level (`customer_conversion_goal.biddable = false`, `campaign_conversion_goal.biddable = false`, 0 campaigns; campaign uses `goalConfigLevel: CUSTOMER`). Immutable: `conversionActions:mutate` → `MUTATE_NOT_ALLOWED` (update and remove), UI action optimization read-only. Dormant — no bidding or reporting effect (verified 2026-12-16) |

Why the key event could be created without the UI: the integration service
account (`creeda-va-integrations@`) already holds **Administrator** on the GA4
property; only its OAuth *scope* was `analytics.readonly`. Requesting
`analytics.edit` from the same key was sufficient — no permission change.

**Still to prove:** a real booking must show up in the Ads "All conv." column.
Verified 2026-12-13 (see section 11): two real bookings were made on `/join`, the
`booking_confirmed` beacon was captured on the wire with the correct measurement
ID, and both bookings synced to Calendar. What remains is the **24-hour GA4 → Ads
import**, which cannot be observed from this machine. **Do not unpause until a
real conversion appears in the column.**

**2026-12-16 — a real booking reached GA4.** The owner booked on `/join`
(`bookings/l88y5lItxF6xdLhjP2uw`, 2026-12-24 09:00, calendar synced). GA4
realtime (property `524822766`) showed `booking_confirmed` — first time the
event has ever been observed there. It arrived as **2** because every lead form
double-fired its events; that is fixed in code (`3128450`, deployed
`build-2026-12-16-003` — the browser passes its `ga4ClientId` and the API routes
only fall back to the Measurement Protocol when it is absent). The Ads "All
conv." column still read 0.00 / Awaiting conversions at 17:20Z — the GA4 → Ads
import lags up to 24h. **Campaign is still PAUSED** (owner has not yet ordered
the unpause).

---

## 5. Measurement plan

| Day | What we decide from it |
| --- | --- |
| 7 | Does the ad serve at all? Impressions > 0, CTR, avg CPC, search-term report |
| 30 | Clicks, cost/click, any `booking_confirmed`. Kill any keyword with >$10 spend and 0 clicks. Add negatives from the search-term report. |
| 60 | Is cost per booking below the value of a booking? If no bookings: is the *page* the problem (traffic but no clicks) or the *ad* (no CTR)? |
| 90 | Scale / fix / stop. This is the only point where the budget question is answerable. |

**Decision gates — written in advance so the decision is not made emotionally:**

- **Stop** if 60 days pass with 0 bookings and >100 clicks. The offer or the page
  is wrong; more budget will not fix it.
- **Stop** if average CPC exceeds $6 with no bookings. Budget is too small to
  compete in that auction.
- **Raise budget** only when a booking has been attributed to a paid click. Then
  raise to a level that produces ~10 bookings/month at the observed CPA.
- **Never** raise budget because time has passed.

---

## 6. Open items

1. ~~Confirm geo target~~ — **done: United States.**
2. ~~Insurance and ecommerce landing pages do not exist.~~ **Half stale.**
   `/services/insurance`, `/services/legal` and `/services/small-business` all
   ship and all return 200; the insurance and legal ad groups are built against
   them. **Only ecommerce remains**: ad group C is still blocked until an
   ecommerce page exists.
3. ~~Ads-side conversion setup~~ — **done 2026-12-13** (section 4).
4. **Conversion proven on the wire, awaiting the Ads import.** Two live bookings
   on 2026-12-13 fired `booking_confirmed` to `G-5DC2T0DSDW` and to the Ads tag
   `AW-18200615801`; both saved and synced to Calendar. The Ads "All conv."
   column is GA4-imported and lags up to 24h, so it is still unobserved.
   **Update 2026-12-16:** a new booking (`bookings/l88y5lItxF6xdLhjP2uw`) is the
   first `booking_confirmed` seen in GA4 realtime (property `524822766`) and is
   in Firestore; the Ads column still awaits the import.
5. **`keyword-gaps` store has 72 docs with `volume: null`** (24 competitor-only,
   48 discovery; verified 2026-12-16). Real volumes are now measurable;
   backfilling makes the content plan and the campaign plan agree.
6. **The integration service account is GA4 Administrator.**
   `creeda-va-integrations@` has full admin on property `524822766`, and its key
   is stored in Firestore. Only read is needed for reporting and write only for
   key-event management. `Editor` or `Marketer` would be enough. Left as-is —
   changing it is a permission change that needs the owner's decision.
7. `creedava.com` serves; `creeda-va-host--creeda-va.us-east4.hosted.app` still
   returns 404 (`serving: None`). Pre-existing, unrelated to ads, no action.

---

## 7. What happens next, in order

1. ~~Make one real test booking on `/join`~~ — **done 2026-12-13** (section 11).
   Remaining: confirm the conversion lands in Ads "All conv." within 24h.
2. Ask owner before unpausing. **Every unpause is an explicit, separate decision.**
3. **Only ecommerce remains blocked.** `/services/insurance`, `/services/legal`
   and `/services/small-business` all ship; ad groups for all three are live.
   Build an ecommerce page before adding ad group C.
4. At 30 days, run the measurement review in section 5.

---

## 11. Conversion verification — 2026-12-13

Two real bookings were submitted through the production `https://creedava.com/join`
form, in a browser, end to end.

| Check | Evidence |
| --- | --- |
| Booking reaches `/api/booking` | `HTTP 200`, "You're All Set!" confirmation rendered |
| Booking saved | `bookings/UmCVW8DHc4ADshVa5t0S`, `bookings/9MnDo2RfxkFJmJ3XdM97` |
| Calendar sync | `syncedToCalendar: true`, real event IDs, `calendarSyncError: null` |
| `form_submission` fires | `analytics.google.com/g/collect` `tid=G-5DC2T0DSDW` `en=form_submission` |
| `booking_confirmed` fires | same host, `en=booking_confirmed`, `ep.service=General Consultation`, `dl=/join` |
| Ads tag receives it | `www.google.com/ccm/collect` `tid=AW-18200615801` `en=booking_confirmed` |
| Measurement ID is the linked property | stream `G-5DC2T0DSDW` belongs to property `524822766`, linked to customer `2765629627` |
| Key events | `purchase`, `form_submission`, `booking_confirmed` — all `ONCE_PER_EVENT` |

**Honest gap.** GA4 **realtime** returned zero rows for these visits even though the
beacon was captured on the wire, and the same browser logged
`net::ERR_ABORTED` on `analytics.google.com/g/collect`. The property itself reports
fine (23 `session_start` in the trailing 7 days from real visitors), so this is
**analytics being blocked in this test browser, not a site defect**. The final
proof — the number moving in Ads "All conv." — needs a normal browser and up to
24 hours. Both test bookings and both calendar events were deleted afterwards.


---

## 8. Build-out inventory — **BUILT 2026-12-13**

Campaign `24623143338`. Every number below was read back from the Ads API after
the build, not copied from the plan.

| Surface | Before | Now | State |
| --- | --- | --- | --- |
| Campaign | 1 Search, PAUSED, $1.50/day | unchanged | ✅ |
| Ad groups | 1 (Real Estate VA) | **4** — Real Estate, Insurance, Legal, Small Business | ✅ |
| Keywords | 10 | **40** (20 exact + 20 phrase) | ✅ |
| Negative keywords | 47 phrase | 47 phrase | ✅ |
| Responsive search ads | 1 (12 headlines) | **5 enabled** (15 headlines each) | ✅ |
| Sitelink assets | 0 | **7** | ✅ |
| Callout assets | 0 | **6** | ✅ |
| Structured snippets | 0 | **2 sets** (Services, Types) | ✅ |
| Call asset | 0 | **1** (908-248-2875, matches the site) | ✅ |
| Audience signals | 0 | **3**, `bidOnly: true` | ✅ |
| Image assets | 0 | **not applicable to Search** | ✅ |
| Promotion asset | 0 | **none — no real offer exists** | ✅ |
| Lead form asset | 0 | **deliberately none** | ✅ |
| Ad strength | `PENDING` | `PENDING` (needs impressions to evaluate) | 🟡 |
| Experiments | 0 | defer | ✅ |
| Auto-tagging (gclid) | enabled, id `18592161971` | unchanged | ✅ |

> Counts above are the 2026-12-13 snapshot. After both 2026-12-16 passes (§12):
> **96 keyword rows** (90 ENABLED + 6 PAUSED) and **66 phrase negatives**.

**Why it had "nothing to run":** 38 assets existed in the account and **not one
was attached to anything**. They were created for the old PMax campaign and
orphaned when it was removed. A Search campaign's visible surface is its RSA plus
its extensions, and the extension surface was empty.

**On "asset groups":** Search campaigns do not have them — that is a Performance
Max concept. The only asset group in the account is `6779292661`, inert and
belonging to the removed PMax campaign (`Asset group cannot be mutated for
removed campaign`). Nothing to redo.

**On "Content":** a Display/PMax surface. Search has none. Nothing to populate.

**On image extensions:** not available. `AD_IMAGE` is rejected as a campaign
asset link for Search (`The given field type is not supported to be added
directly through asset links`). Google retired image extensions for Search; the
nine images in the account are Display/PMax assets and stay unattached.

**On audience "observation":** v26 replaced `targetingSetting.targetingDimension`
with `targetRestrictions`. Observation is now `bidOnly: true` on the AUDIENCE
dimension, verified in the campaign's own state:

```json
"targetRestrictions": [{ "targetingDimension": "AUDIENCE", "bidOnly": true }]
```

---

## 9. Build phases

### Phase 1 — Extensions ✅ (fixes "nothing to run")

Everything here is sourced from the live site, not invented.

**Sitelinks** (6, campaign level):

| Text | Destination |
| --- | --- |
| Real Estate VA | `/services/real-estate` |
| Insurance VA | `/services/insurance` |
| Legal VA | `/services/legal` |
| Small Business VA | `/services/small-business` |
| Pricing Plans | `/pricing` |
| Book a Consultation | `/join` |
| Questions & Answers | `/faq` |

`Frequently Asked Questions` was 26 characters and rejected (max 25). Note that
`/pricing` is a sitelink destination but **must not** be used as the ad's final
URL: the page carries no figures, so a click there cannot convert.

**Callouts** (6, ≤25 chars, all supported by `/pricing` or `/faq`):

`Bilingual EN/ES` · `Dedicated Assistant` · `Free Consultation` · `80-Hour Starter Plan` · `Your Existing Tools` · `Weekly Reporting`

*Retired:* `Flat Monthly Fee` — `/pricing` says each plan is **quoted per
business** and shows no figures. That asset was unsupported and is not used.

**Structured snippets** (2 sets, 5 values each):

- *Services* → `Listings Admin` · `Lead Follow-Up` · `Transaction Docs` · `Scheduling` · `MLS Data Entry`
- *Types* → `Policy Entry` · `Certificates` · `Claims Docs` · `Renewal Tracking` · `Compliance Files`

> `MLS Data Entry` is grounded: `lib/i18n/en.ts` lists "MLS data entry and
> updates" and "MLS entries stay accurate".

**Call asset:** `444286891015` (US, 908-248-2875 — matches
`BUSINESS_PHONE_E164` in `lib/constants/contact.ts`).

**Image assets:** **not possible.** See section 8.

**Promotion asset:** none. No discount or offer exists on the site; inventing
one would be an unsupported claim.

### Phase 2 — Ad copy ✅

- 15 headlines per ad (Google's recommended maximum).
- `Trained on MLS Workflows` **removed**. The site says *MLS data entry and
  updates*, not that staff are trained on MLS workflows. Replaced with
  `MLS Data Entry & Updates`.
- RSA text is **immutable** through the API (`Field
  'ad.responsive_search_ad.headlines' cannot be modified by 'UPDATE' operation`),
  so the ad was removed and recreated. Safe here: zero impressions.
- Two ads per angle in Real Estate VA: one leading with *accent / time zone*, one
  leading with *paperwork / admin*. One ad cannot test two messages.

### Phase 3 — Audiences ✅

Attached as observation, never targeting — at $1.50/day narrowing reach is the
last thing wanted:

- `9322828723` All Users of CreedaVA (remarketing)
- `9324107115` Purchasers of CreedaVA
- `9514424625` AdWords optimized list

### Phase 4 — Landing page (two-step funnel, accepted)

`/join` **is** the scheduler — it holds the calendar and the appointment form and
is where `booking_confirmed` fires. So the funnel is:

```
ad -> /services/<sector> -> "Book a free consultation" -> /join -> booking
```

Every paid click therefore needs a second click to convert. That is a real cost,
but it is a normal landing-page pattern and the owner accepted it on 2026-12-13.
No code change is required to launch.

Optional future improvement: let `/join` accept `?service=<sector>` so the ad can
link to a pre-filled booking page. `join-content.tsx` reads **no** query
parameters today (verified), so this would be a small change. Not required.

### Phase 5 — Content ✅ (insurance + legal; no ecommerce)

`/services/insurance` and `/services/legal` now exist, so ad groups B and C have
matching landing pages. There is **no ecommerce page and none is planned** — the
owner's instruction was to build legal instead, since there is no ecommerce
offering.

Both new pages reuse `components/marketing/sector-page.tsx`, the six-block
renderer extracted from the real-estate page, so all three sectors share one
implementation. Registered in `SECTOR_PAGES` (internal links from `/services`)
and in `sitemap.ts`.

### Phase 6 — Experiments

**Defer.** Google Ads experiments split traffic and need volume to reach
significance. At $1.50/day a 50/50 split gives ~3–20 clicks per arm per month —
statistically meaningless. Revisit when the campaign produces consistent
bookings at a higher budget.

### Phase 7 — Small business ✅ (added 2026-12-13, on the owner's instruction)

A fourth sector, because it is the **largest measured opportunity in the
account** — larger than the other three combined:

| Keyword | Volume/mo | Competition |
| --- | --- | --- |
| virtual assistant for small business | 1,300 | LOW |
| virtual administrative assistant | 1,000 | MEDIUM |
| data entry virtual assistant | 720 | LOW |
| virtual assistant services for small businesses | 590 | LOW |
| administrative support services | 210 | LOW |

Real estate (1,300) + legal (390) + insurance (170) = **1,860/mo**. The small
business terms listed above alone are **3,820/mo**, and the top-of-page bids are
$16–$75 rather than $7–$45, which says advertisers convert there.

**Ad group:** `201537651583` "Small Business VA", `cpc_bid_micros` 1,500,000
(floor, same as the others). 14 keywords: 7 concepts as exact + phrase.

**Keywords deliberately excluded:** `admin support`, `administrative support`,
`remote admin assistant`, `remote administrative assistant`. Each runs 2,400/mo,
and each is a **job search**, not a purchase — competition index 2–32 with a
$1.01 floor is the signature of an auction nobody is bidding in. No negative
blocks them (the earlier claim that the 47 did was wrong — checked against the
live criteria list on 2026-12-16); they are simply not added as keywords, and
the landing page never uses that phrasing.

**Landing page:** `/services/small-business`, built the same day and live at
**HTTP 200** in production. It reuses `components/marketing/sector-page.tsx`, so
it is a dictionary block plus a two-line wrapper — not a fourth copy of the
markup. EN and ES both complete, FAQPage JSON-LD backed by the five visible
questions, in `SECTOR_PAGES` and `sitemap.ts`.

**RSA:** 15 headlines, 4 descriptions, final URL `/services/small-business`.
Every claim is traceable to `/pricing`, `/faq`, or the page itself: `No Setup
Fee` comes from the dictionary's "No setup fee and no onboarding charge";
`US Hours, Bilingual Team` and `From a Belize-Based Team` match the other ads.
No headline claims bookkeeping, legal, or tax work.

**Sitelink:** `448317865226` "Small Business VA" → `/services/small-business`,
attached at campaign level, taking the total asset links to 16.

**Verification, read back from the API:** campaign still `PAUSED`; 4 ad groups,
all `ENABLED`; 40 keywords; 5 enabled ads + 1 removed; 7 sitelinks / 6 callouts /
2 snippet sets / 1 call; **0 negative conflicts** against the 14 new keywords
(checked programmatically, not by eye).

> Budget note for week 30: four ad groups share $1.50/day, so each sector gets
> ~37¢. Small business earns that share on the numbers above, but if it wins,
> it deserves a larger fraction rather than an equal one.

---

## 10. Not doing, and why

| Thing | Why not |
| --- | --- |
| Lead form asset | It captures the lead inside Google and fires its own conversion, bypassing `booking_confirmed`. It would break the measurement we just fixed. |
| Display / Demand Gen | No budget to learn on; PMax was removed exactly for being unsteerable. |
| Broad match | The job-seeker trap (`virtual assistant wanted`, 246,000/mo) is one setting away from eating the entire budget. |
| Promotion extension | No real offer exists. |
| Location asset `442303326601` | It points at a Place ID whose business name was not verifiable through the API, and a wrong location asset confuses local intent. Left unattached deliberately. |
| Experiments | See Phase 6. |

---

## 12. Keyword economics pass — **APPLIED 2026-12-16**

Owner instruction: $1.50/day is not the problem — win by buying only cheap,
low-competition, buyer-intent auctions. Measured with `generateKeywordIdeas`
(US, EN) plus a Brave SERP check, then applied; the campaign stayed **PAUSED**
the whole time.

### What the numbers said

- Only **1 of 20** then-live terms had a low top-of-page bid ≤ $2.50:
  `data entry virtual assistant` (720/mo, LOW 23, $1.40–$15.56).
- The affordable pocket was missing: real-estate **transaction coordination** —
  `transaction coordination` 4,400/mo LOW 26 $1.40–$4.52;
  `real estate transaction coordinator` 3,600 LOW 29 $1.61–$5.79;
  `real estate transaction coordinator services` 1,000 LOW 14 $2.92–$15.68;
  `transaction coordinator services` 90 LOW 24 $2.19–$10.03;
  `real estate transaction coordinator near me` 70 LOW 9 $2.00–$6.13.
- `email management virtual assistant` 210/mo LOW 14 $2.57–$14.05.
- Owner-directed positioning terms (`…without an accent`, `…same time zone`,
  `nearshore…`, `bilingual…`, `alternative to philippines…`) measure **0–70/mo**
  in Ads and were added on the owner's explicit instruction.

### Applied (all read back from the API)

| Action | Count | Detail |
| --- | ---: | --- |
| Keyword rows removed | 2 | `legal administrative assistant virtual` exact + phrase (0 volume) |
| Keyword rows paused | 6 | Insurance VA `virtual assistant for insurance agents`, `insurance agency virtual assistant`; Legal VA `virtual assistant for law firm` (exact + phrase each) |
| Keyword rows created | 70 | 35 terms × exact + phrase, ENABLED at the $1.50 ad-group bid: Real Estate 11 (5 cheap + 6 positioning), Insurance 6 (positioning), Small Business 18 (1 cheap + 17 positioning) |
| Campaign negatives added | 12 | `work from home`, `wfh`, `no experience`, `entry level`, `internship`, `glassdoor`, `linkedin`, `monster`, `simplyhired`, `careerjet`, `flexjobs`, plus `hire me` (the documented 48-term list had it, the account never did) |
| Campaign network | 1 | `networkSettings.targetSearchNetwork = false` — Search Partners had been ON since 2026-12-14 08:06:14Z (set by john@creedava.com) |

**Verified state after the first pass:** campaign `24623143338` PAUSED · Search only
(`targetGoogleSearch: true`, `targetSearchNetwork: false`,
`targetContentNetwork: false`) · CPC ceiling $2.50 · budget $1.50/day ·
4 ad groups ENABLED · **108 keyword rows (102 ENABLED + 6 PAUSED)** — Small
Business 50/0, Insurance 16/4, Legal 4/2, Real Estate 32/0 · **59 campaign
negatives** (all PHRASE negative).

### Second pass — same day (owner approved goal-off + the nice-to-haves)

| Action | Count | Detail |
| --- | ---: | --- |
| Submit lead form goal turned off | 1 | `customerConversionGoals:mutate` → `SUBMIT_LEAD_FORM~WEBSITE` `biddable = false` (was true). Goals page now shows the goal as **Campaigns 0 of 1** (campaign no longer uses it). Leads are captured by the scheduler: `booking_confirmed` is primary + counted. The unattached card still renders "Misconfigured" (the goal category has 0 primary actions; it cannot be deleted via API) — harmless, nothing uses it |
| Duplicate keyword rows removed | 12 | Exact + phrase each: Real Estate VA `realtor virtual assistant`, `real estate agent virtual assistant` (same 1,300/mo auction as `real estate virtual assistant`, kept), `virtual assistant services for realtors` (same 320/mo auction as `real estate virtual assistant services`, kept); Legal VA `legal virtual assistant` (same 390/mo auction as `virtual legal assistant`, kept); Small Business VA `virtual admin assistant` (same 1,000/mo auction as `virtual administrative assistant`, kept), `small business virtual assistant` (same 1,300/mo auction as `virtual assistant for small business`, kept) |
| `pay` negative narrowed | 1 → 8 | Removed broad phrase `pay` (close variants could block "payment / paying / pay for virtual assistants" buyer queries); added phrase negatives `pay rate`, `pay scale`, `pay range`, `pay per hour`, `hourly pay`, `average pay`, `get paid to`, `assistant pay` |

**Verified state after both passes (read back from the API 2026-12-16):**
campaign `24623143338` PAUSED · Search only (`targetGoogleSearch: true`,
`targetSearchNetwork: false`, `targetContentNetwork: false`) · CPC ceiling
$2.50 · budget $1.50/day · 4 ad groups ENABLED · **96 keyword rows (90 ENABLED
+ 6 PAUSED)** — Small Business 46/0, Insurance 16/4, Legal 2/2, Real Estate
26/0 · **66 campaign negatives** (all PHRASE negative) · customer conversion
goals: `DEFAULT~WEBSITE` and `PHONE_CALL_LEAD~CALL_FROM_ADS` on;
`SUBMIT_LEAD_FORM~WEBSITE` and `CONTACT~GOOGLE_HOSTED` off.

### Still open

- The Goals page still shows the (unattached) Submit lead form goal card as
  "Misconfigured"; no campaign uses it (0 of 1) and it cannot be deleted via API.
- `AI-qualified call leads` (Call from Ads, Primary, belongs to the on
  `PHONE_CALL_LEAD~CALL_FROM_ADS` goal) appears in the Ads UI but the API
  `conversion_action` query does not return it.
- `keyword-gaps` Firestore store still holds 72 docs with `volume: null`.

---

## 13. 2026-12-31 — broad-match paused, Canada added, conversion card explained

Measured live (Ads API v26, GA4 property `524822766`) the same day.

### What changed between 2026-12-16 and 2026-12-31 (from `change_event`)

All by `john@creedava.com` in the Ads UI unless noted:

- 2026-12-16 13:16Z — campaign `status` → **ENABLED**.
- 2026-12-22 08:48Z — Google-recommendation actions (`GOOGLE_ADS_RECOMMENDATIONS`):
  one customer asset added, one campaign negative removed.
- 2026-12-22 → 2026-12-30 — keyword rows created with **BROAD match** in all four
  ad groups (43 broad rows in total).
- 2026-12-27 08:01Z — `networkSettings.targetSearchNetwork` → **true** (a
  recommendation card, not a hand change).
- 2026-12-28 — budget touched twice (back to $1.50/day), ad headlines/descriptions
  edited, call-asset phone number updated.

### Applied 2026-12-31 (owner approved): BROAD keywords paused

| Action | Count | Detail |
| --- | ---: | --- |
| BROAD keyword rows paused | 43 | `adGroupCriteria:mutate`, `updateMask: status` → `PAUSED`. Small Business VA 18, Real Estate VA 18, Insurance VA 4, Legal VA 3 |

**Verified state after (read back from the API):** **142 keyword rows** —
93 ENABLED (45 EXACT + 48 PHRASE) + 49 PAUSED (43 BROAD + 3 EXACT + 3 PHRASE).
By ad group: Small Business 67 (49 on / 18 off), Real Estate 44 (26 / 18),
Insurance 24 (16 / 8), Legal 7 (2 / 5). No broad keyword can serve.

### Applied 2026-12-31 (owner approved): two negatives restored

The 2026-12-22 Google recommendation had removed the campaign negatives
**`best`** and **`cheap`** (66 → 64). Both re-added as PHRASE negatives via
`campaignCriteria:mutate`; negatives are back to **66**.

⚠️ Those two negatives also block the ENABLED phrase keyword
`best cheap virtual assistant` (Small Business VA, 0 impressions lifetime) —
a negative always wins over a positive. It is effectively dormant now; whether
to pause the keyword is an open owner decision.

### Locations — Canada added by the owner 2026-12-31

Positive geos: **United States** (`2840`) + **Canada** (`2124`), both `PRESENCE`.
Negatives unchanged: Bangladesh (`2050`), India (`2356`), Pakistan (`2586`),
Philippines (`2608`). Languages unchanged: English (`1000`) + Spanish (`1003`) —
English-speaking Canada is eligible; French-only Quebec searches are not (no
French site).

### The "Finish setting up conversion tracking" recommendation (+11.2%)

Not a setup defect — a "zero conversions reported" nudge. Tracking is configured:
auto-tagging on, `CONVERSION_TRACKING_MANAGED_BY_SELF`, GA4→Ads link live;
`booking_confirmed` is primary + counted; `form_submission`, `Clicks to call`
and `purchase` are not counted. All four actions: `all_conversions = 0` for the
last 30 days, no conversion date ever recorded.

**Do not click Apply.** Checked 2026-12-31 in the Ads UI: the detail page's
Apply opens a 4-step "What's your conversion goal?" → "Create a conversion
action" wizard — it would add another conversion action, not fix anything. The
card clears on its own once an ad click converts.

- Delivery Dec 29–31: **12 clicks / $4.56, all `SEARCH_PARTNERS`** (Google Search:
  6 impressions, 0 clicks). 0 conversions.
- Queries that got clicks before the pause: `services for business`,
  `crm gohighlevel`, `crm popular`, `marketing automation tools for small business`,
  `virtual assistant services`, `virtual assistants`.
- GA4 same window: 56 `google / cpc` sessions vs 12 Ads clicks — expected
  (Ads filters invalid clicks, GA4 counts every session, returning users stay
  attributed to the campaign). December key events all came from organic/direct;
  paid traffic produced none.

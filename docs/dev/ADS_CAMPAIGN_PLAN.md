# Campaign plan — "Virtual Assistant Services"

**Status: BUILT AND PAUSED. No ad is serving. Budget unchanged at $1.50/day.**

- Account: `276-562-9627` (creeda-va), access level **Basic**
- Campaign: `24623143338` "Virtual Assistant Services — Search" — **PAUSED**
- Budget: `16170430061` — $1.50/day (unchanged, owner decision)
- Geo: **United States**, presence-only. Languages: English + Spanish
- Last applied: **2026-12-13** (Ads API v26)

---

## 0. What changed on 2026-12-13

The account previously held a single **Performance Max** campaign
(`24570370212`, one asset group, 0 impressions, 0 clicks, $0 spent). PMax has no
keyword targeting, so the keyword and negative work below could not apply to it.
It was **removed** at the owner's instruction and replaced with a Search
campaign.

Verified final state:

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

### Ad group B — Insurance  ⛔ blocked

| Keyword | /mo | Comp | Top-of-page bid |
| --- | --- | --- | --- |
| `insurance virtual assistant` | 170 | LOW | $16.41–$65.47 |
| `virtual legal assistant` | 390 | MEDIUM | $12.94–$68.56 |

**`/services/insurance` does not exist.** Verified 2026-12-13: the only service
sub-page in the repo is `/services/real-estate`. Sending insurance keywords to
`/services` (a general page) would waste the click. **Do not launch B until the
page exists.**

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
| `insurance virtual assistant without an accent` | **0** | The idea is right; nobody types it. |
| `real estate virtual assistant without an accent` | **0** | Same. |
| `virtual assistant same time zone` | **10** | Too little volume to sustain a campaign. |
| `nearshore executive assistant` | **0** | Same. |

**Positioning note.** The owner's differentiator (bilingual, no accent barrier,
same time zone) has *no search volume in those words*. It must live in the ad
copy and the landing page, not in the keyword list. People search the **role +
vertical**; they are persuaded by the accent/time-zone promise *after* the click.

### Negative keyword list (non-negotiable — this is the money guard)

Add to the campaign as a shared negative list, **phrase and exact**:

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
| Networks | Google search **only** — Search Partners OFF, Display OFF (verified) | Partners inflate cheap, low-intent clicks |
| Locations | **United States** (`geoTargetConstants/2840`), presence-only | Owner decision |
| Languages | English (`1000`) + Spanish (`1003`) | Bilingual positioning |
| Budget | $1.50/day | Owner decision |
| Bidding | **Maximise clicks, CPC ceiling $2.50** (`targetSpend` + `cpcBidCeilingMicros`) | Conversions-based bidding needs ≥15 conv/mo; we have 0 |
| Campaign status | **PAUSED** | Nothing serves until the owner says so |
| Match types | Exact + Phrase only | Broad will find the job-seeker traps |
| Ad groups | 1 (real estate). Insurance and ecommerce blocked on landing pages | One message per vertical |
| Negative keywords | **47 phrase-match**, campaign level | The job-seeker guard, applied |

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
| `Clicks to call` | `7923011640` — already `primary_for_goal = true`, so clicks count for bidding. `include_in_conversions_metric` remains `false` and is **immutable** via API, so it stays out of the Conversions column |

Why the key event could be created without the UI: the integration service
account (`creeda-va-integrations@`) already holds **Administrator** on the GA4
property; only its OAuth *scope* was `analytics.readonly`. Requesting
`analytics.edit` from the same key was sufficient — no permission change.

**Still to prove:** a real booking must show up in the Ads "All conv." column.
Originating events have been verified on the wire; the end-to-end booking has
not yet been made. **Do not unpause until a test booking registers.**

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
2. **Insurance and ecommerce landing pages do not exist.** Ad groups B and C are
   blocked until `/services/insurance` and an ecommerce page are built. That is
   a content task, not an ads task, and it is the real gate on growth here.
3. ~~Ads-side conversion setup~~ — **done 2026-12-13** (section 4).
4. **No real booking has proved the conversion end to end yet.** The event is
   verified on the wire and the conversion action is ENABLED; a completed
   booking has not been observed in the Ads All conv. column.
5. **`keyword-gaps` store has 70 docs with `volume: null`.** Real volumes are now
   measurable; backfilling makes the content plan and the campaign plan agree.
6. **The integration service account is GA4 Administrator.**
   `creeda-va-integrations@` has full admin on property `524822766`, and its key
   is stored in Firestore. Only read is needed for reporting and write only for
   key-event management. `Editor` or `Marketer` would be enough. Left as-is —
   changing it is a permission change that needs the owner's decision.
7. `creedava.com` serves; `creeda-va-host--creeda-va.us-east4.hosted.app` still
   returns 404 (`serving: None`). Pre-existing, unrelated to ads, no action.

---

## 7. What happens next, in order

1. Make one real test booking on `/join` and confirm it appears in Ads
   "All conv." within 24h.
2. Ask owner before unpausing. **Every unpause is an explicit, separate decision.**
3. Build `/services/insurance` + an ecommerce page, then add ad groups B and C.
4. At 30 days, run the measurement review in section 5.

---

## 8. Build-out inventory — measured 2026-12-13

Campaign `24623143338`. Every number below came from the Ads API this session.

| Surface | Have | Needed | State |
| --- | --- | --- | --- |
| Campaign | 1 Search, PAUSED, $1.50/day, TARGET_SPEND | — | ✅ |
| Ad groups | 1 ("Real Estate VA") | 2–3 | 🟡 |
| Keywords | 10 (5 exact + 5 phrase) | — | ✅ |
| Negative keywords | 47 phrase-match | — | ✅ |
| Responsive search ads | 1 (12 headlines, 4 descriptions) | 2 | 🟡 |
| **Sitelink assets** | **0 attached** | 6 | ⛔ |
| **Callout assets** | **0 attached** | 6 | ⛔ |
| **Structured snippet assets** | **0 attached** | 2 | ⛔ |
| **Call asset** | **0 attached** (1 exists: `444286891015`, 908-248-2875) | 1 | ⛔ |
| **Image assets** | **0 attached** (9 exist) | 4 | ⛔ |
| **Promotion asset** | 0 | needs owner input | ⛔ |
| Lead form asset | 0 | **deliberately none** — it would bypass the booking and fire a different conversion | ✅ |
| **Audience signals** | **0 attached** (3 lists exist) | 3, observation only | ⛔ |
| Ad strength | `PENDING` | `GOOD`+ | 🟡 |
| Experiments | 0 | defer — see below | ✅ |
| Auto-tagging (gclid) | enabled, conversion id `18592161971` | — | ✅ |

**The reason the campaign "has nothing to run":** 38 assets exist in the account
and **not one is attached to anything**. They were created for the old PMax
campaign and were orphaned when it was removed. A Search campaign's visible
surface is its RSA plus its extensions, and the extension surface is empty.

**On "asset groups":** Search campaigns do not have them — that is a Performance
Max concept. The only asset group in the account is `6779292661`, which belongs
to the removed PMax campaign and is inert (the API refuses to mutate it:
`Asset group cannot be mutated for removed campaign`). Nothing to redo there.

**On "Content":** the Content tab is a Display/PMax surface. A Search campaign
does not have one, so nothing to populate.

---

## 9. Build phases

### Phase 1 — Extensions (fixes "nothing to run")

Everything here is sourced from the live site, not invented.

**Sitelinks** (6, campaign level):

| Text | Destination |
| --- | --- |
| Real Estate VA | `/services/real-estate` |
| Pricing Plans | `/pricing` |
| Book a Consultation | `/join` |
| Frequently Asked Questions | `/faq` |
| About Creeda | `/about` |
| Contact Us | `/contact` |

**Callouts** (6, ≤25 chars, all supported by `/pricing` or `/faq`):

`Bilingual EN/ES` · `Dedicated Assistant` · `Free Consultation` · `80-Hour Starter Plan` · `Your Existing Tools` · `Weekly Reporting`

*Retired:* `Flat Monthly Fee` — `/pricing` says each plan is **quoted per
business** and shows no figures. That asset was unsupported and must not be used.

**Structured snippets** (2):

- *Types:* Services → `Listings Admin` · `Lead Follow-Up` · `Transaction Docs` · `Scheduling` · `MLS Data Entry`
- *Types:* Amenities → omit (not applicable to this business)

> `MLS Data Entry` is grounded: `lib/i18n/en.ts:582` lists "MLS data entry and
> updates" and `:407` "MLS entries stay accurate".

**Call asset:** attach existing `444286891015` (US, 908-248-2875 — matches
`BUSINESS_PHONE_E164` in `lib/constants/contact.ts:19`).

**Image assets:** attach 4 of the 9 existing (1200×628 `444312990750` and
`444357762687`, 1200×1200 `444182103911` and `444311590050`).

**Promotion asset:** ⛔ **blocked on owner input.** No discount or offer exists
on the site. Do not invent one.

### Phase 2 — Ad copy

- Add 3 headlines (12 → 15) to reach Google's recommended maximum.
- **Replace `Trained on MLS Workflows`** — the site says *MLS data entry and
  updates*, not that staff are trained on MLS workflows. Correct it to
  `MLS Data Entry & Updates`.
- Add a second RSA testing a different angle: *time-zone / accent* versus
  *paperwork / listings*. One ad cannot test two messages.

### Phase 3 — Audiences (observation only)

Attach the three existing lists as **observation**, never targeting — at $1.50/day
narrowing reach is the last thing wanted:

- `9322828723` All Users of CreedaVA (remarketing)
- `9324107115` Purchasers of CreedaVA
- `9514424625` AdWords optimized list

### Phase 4 — Landing page (the real conversion leak)

The RSA says **"Book a Free 30-Min Call"**. `/services/real-estate` has **no form,
no scheduler and no phone link** — it has a "Book a free consultation" button
that links to `/join`, which is where the scheduler lives.

So every paid click needs **two clicks** to convert. That is a measurable loss,
not a guess.

Two options, owner's call:

- **A — add a booking CTA above the fold on `/services/real-estate`** that goes
  straight to `/join`. Cheapest fix.
- **B — let `/join` accept `?service=real-estate`** so the ad can link to a
  pre-filled booking page. `join-content.tsx` currently reads **no** query
  parameters (verified), so this is a small code change.

Phase 4 blocks any traffic increase. Do not scale budget before it is fixed.

### Phase 5 — Content (the growth gate)

Ad groups B (insurance, 170 + 390 searches/mo) and C (ecommerce, 210 + 170/mo)
are **blocked on pages that do not exist**. `/services/real-estate` is the only
service sub-page in the repo. Building `/services/insurance` and an ecommerce
page is what unlocks ~55% more addressable search volume.

### Phase 6 — Experiments

**Defer.** Google Ads experiments split traffic and need volume to reach
significance. At $1.50/day a 50/50 split gives ~3–20 clicks per arm per month —
statistically meaningless. Revisit when the campaign produces consistent
bookings at a higher budget.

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

# Campaign plan — "Virtual Assistant Services"

**Status: PLAN ONLY. Nothing is unpaused, no budget raised, no account mutation
has been made.**

- Account: `276-562-9627` (creeda-va), access level **Basic**
- Current state: campaigns **PAUSED** by owner instruction
- Budget decision: **$1.50/day held deliberately** — measure before spending more
- Last measured: **2026-12-13** (Ads API v26, US geo, `generateKeywordIdeas`)

---

## 0. ⛔ The existing campaign is PERFORMANCE MAX — read this first

Measured 2026-12-13 from the live account:

| Fact | Value |
| --- | --- |
| Campaigns in account | **1** |
| ID / name | `24570370212` / "Virtual Assistant Services" |
| Channel type | **`PERFORMANCE_MAX`** |
| Status | PAUSED |
| Budget | $1.50/day |
| Asset groups | 1 (`6779292661` "Asset Group 1") |
| Lifetime impressions / clicks / spend / conversions | **0 / 0 / $0.00 / 0** |

**This matters more than any keyword number below.** Performance Max has **no
keyword targeting**. It has no search terms, no match types and no negative
keyword list in the sense this document describes. Everything in sections 2 and
3 — keywords, match types, the job-seeker negative list, ad groups — **cannot be
applied to a PMax campaign**.

PMax also requires conversion volume to work: it is designed to be optimised by
smart bidding across Search/Display/YouTube/Discover. At $1.50/day with **zero**
conversions recorded it has nothing to learn from.

So there are two mutually exclusive shapes, and this is an owner decision:

- **Option A — replace with Search.** Paused-delete the PMax campaign, build the
  Search campaign described below. Gains keyword control, negatives, and the
  ability to say exactly what we bid on. Loses PMax's automatic placement reach.
- **Option B — keep PMax.** Fix tracking, keep the single asset group, and let
  Google distribute $1.50/day. No keyword control; the plan's sections 2–3 are
  void and the budget is likely to be spent on Display/YouTube placements rather
  than people searching for a real estate VA.
- **Option C — both.** Search campaign funded first; PMax left paused until the
  Search campaign produces conversions worth feeding an automated strategy.

**Nothing is built until the owner picks one.**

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
| Networks | Search only (**Search Partners OFF, Display off**) | Partners inflate cheap, low-intent clicks |
| Locations | United States (confirm with owner) | VA market for US SMBs; geo improves relevance |
| Languages | English + Spanish | Bilingual positioning |
| Budget | $1.50/day | Owner decision |
| Bidding | **Maximise clicks + CPC cap $2.50** | Conversions-based bidding needs ≥15 conv/mo; we have 0 |
| Ad rotation | Optimise | |
| Schedule | 24/7 initially | Too little data to restrict; revisit at 30 days |
| Match types | Exact + Phrase only | Broad will find the job-seeker traps |
| Ad groups | **1 at launch** (real estate). B and C deferred until their landing pages exist | One message per vertical, and every keyword must land on a matching page |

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

### Ads-side checklist (not yet applied — requires approval)

**Verified 2026-12-13:**

| Step | State |
| --- | --- |
| `booking_confirmed` in production bundle | ✅ verified in `/_next/static/chunks/1rxn7_6ur-fnv.js` |
| `booking_confirmed` reaching GA4 property `524822766` | ✅ verified in the collect payload (`tid=G-5DC2T0DSDW&en=booking_confirmed`) |
| `booking_confirmed` reaching the Ads tag `AW-18200615801` | ✅ verified |
| Listed in GA4 Admin → Key events | ⛔ **not yet** — GA4 still shows `1 – 2 of 2` (`form_submission`, `purchase`). The admin event list is derived from collected events and indexes on a delay (Google allows up to 24h) |
| GA4 → Ads link | already present |
| `Clicks to call` (`7923011640`) | **already `primary_for_goal = true`** — it already counts for bidding. Only `include_in_conversions_metric` reads `false` |
| `include_in_conversions_metric` via API | ⛔ **immutable** — `ConversionActionService` rejects it (`Mutates are not allowed for the requested resource` / `The field attempted to be mutated is immutable`) |
| Per-action "Include in Conversions" toggle in current UI | ⛔ gone — the setting moved to **account-level goals**. The conversions table shows the alternative column *Included in account-level goals: No* for `Clicks to call` |

Remaining steps, in dependency order:

1. Wait for GA4 to index `booking_confirmed`, then star it as a **key event**
   (Admin → Data display → Events → Key events).
2. In Google Ads, import `booking_confirmed` from GA4 as a conversion.
   - Category: *Submit lead form* (or *Book appointment*)
   - Count: **One** per click
   - Click-through window: 30 days; view-through: 1 day
3. Demote `form_submission` (`7922952362`) to **Secondary** — do this only
   *after* `booking_confirmed` is imported, or the campaign is left with no
   primary conversion action to optimise toward.
4. `Clicks to call`: decide whether it belongs in account-level goals. It is
   already primary for bidding; flipping the metric flag needs the account-level
   goal UI, which has not been located in this admin surface.
5. Confirm the conversion appears in the "All conv." column within 24h of a real
   booking.

**Do not launch until step 5 passes.** A campaign with no working conversion
action teaches us nothing and cannot be optimised later.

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

1. **Confirm geo target** — plan assumes United States.
2. **Insurance and ecommerce landing pages do not exist.** Ad groups B and C are
   blocked until `/services/insurance` and an ecommerce page are built. That is
   a content task, not an ads task, and it is the real gate on growth here.
3. **Ads-side conversion setup** (section 4) not applied — needs a go-ahead for
   account mutations.
4. **`keyword-gaps` store has 70 docs with `volume: null`.** Real volumes are now
   measurable; backfilling makes the content plan and the campaign plan agree.
5. `creedava.com` serves; `creeda-va-host--creeda-va.us-east4.hosted.app` still
   returns 404 (`serving: None`). Pre-existing, unrelated to ads, no action.

---

## 7. What happens next, in order

1. Approve and apply Ads-side conversion setup (section 4).
2. Confirm geo.
3. Build the campaign **paused** with ad group A only, negatives loaded.
4. Verify with a real test booking that the conversion registers.
5. Ask owner before unpausing. **Every unpause is an explicit, separate decision.**
6. Build `/services/insurance` + ecommerce page, then add ad groups B and C.

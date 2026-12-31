# Session 2026-12-31 — Firebase AI on Vertex, Ads conversion audit, broad-match pause

**Status: all changes deployed and pushed. Two commits: `aeb8802` (AI) and the
Ads/docs commits `38f5da8`, `a18dcf4`.**

Two passes in one day. Everything below was measured live; unverified items are
labelled.

---

## 1. Firebase AI — App Check tokens + Agent Platform (Vertex) backend

`aeb8802` and its predecessors `c889233`, `f4f56a0`. Docs updated in the same
commit (`ARCHITECTURE.md` AI section).

### The chain of failures

1. **`/getAvailableSlots` 500s** (Dec 21, Dec 31) were not AI: the Next.js
   rewrite-proxy hit `HPE_HEADER_OVERFLOW` after the Cloud Function had already
   answered 200. `app/(marketing)/join/join-content.tsx` now calls
   `https://us-east4-creeda-va.cloudfunctions.net/getAvailableSlots` directly
   (`a7979da`), bypassing the proxy. CSP and CORS already allowed it.
2. **Server-side Firebase AI failed with `401 Firebase App Check token is
   invalid`** — App Check for Firebase AI Logic is auto-enforced (Nov 2026).
   `lib/firebase/ai-server.ts` and `functions/src/firebase-ai.ts` now mint a
   token with `getAppCheck(adminApp).createToken(FIREBASE_APP_ID)`, cache it
   until 5 minutes before expiry, and pass it to `initializeServerApp`.
   Requires `roles/iam.serviceAccountTokenCreator` self-bound on both runtime
   service accounts (`53722795216-compute@…` and
   `firebase-app-hosting-compute@creeda-va…`) — granted, verified.
3. **With a valid App Check token the Gemini Developer API returned
   `429 Your prepayment credits are depleted`** (the AI Studio prepaid balance
   is at zero). Both factories now use `new AgentPlatformBackend()` (Vertex) —
   bills the Cloud project's billing account instead.
   Verified live: `gemini-3.8-flash` → OK, `gemini-3.5-flash-lite` → OK,
   grounded search → OK, function calling → OK.
   **`gemini-2.5-flash` does not exist on Agent Platform (404) — never use it.**

### Also restored

- `app/api/ai/route.ts` and `functions/src/seo/content-writer.ts` use
  `gemini-3.8-flash` again (a previous pass had downgraded to 2.5 and dropped
  `thinkingConfig: { thinkingBudget: 0 }`).
- Chat-stream fixtures in `__tests__/app/api/ai/route.test.ts` now use the
  `{ type: "text", text }` shape the SDK expects.
- Billing: `creeda-va` has an active billing account
  (`billingAccounts/01DB5A-63EDA0-252412`) — Vertex usage charges it
  automatically; no manual step.

Gates: root tsc clean, eslint clean, `npm test` 789/789 (80 files), functions
`vitest run` 308/308 (27 files). App Hosting build
`creeda-va-host-build-2026-12-31-003` READY at commit `aeb8802`, traffic 100%;
functions deployed; `npm run smoke:prod` passed.

---

## 2. Google Ads — conversion audit, broad-match paused, Canada added

Full detail in `ADS_CAMPAIGN_PLAN.md` §13. Summary:

- **The "Finish setting up conversion tracking" recommendation (+11.2%) is not a
  setup defect.** `booking_confirmed` is primary + counted; auto-tagging on;
  GA4→Ads link live. All four conversion actions have `all_conversions = 0` and
  no conversion date ever — the card means "no conversion reported yet". Its
  **Apply opens a "create a conversion action" wizard — do not click it.**
- **The account changed a lot since Dec 16**: campaign re-enabled 2026-12-16
  13:16Z, Search Partners back on 2026-12-27 via a recommendation, **43 BROAD
  keywords** added 12-22 → 12-30, two negatives (`best`, `cheap`) removed by a
  recommendation.
- **43 broad-match keywords paused** (owner-approved) — read back 142 keyword
  rows: 93 ENABLED (45 EXACT + 48 PHRASE), 49 PAUSED (43 BROAD + 3+3 earlier).
- **Canada added** by the owner: locations now US (2840) + Canada (2124),
  presence-only; negatives BD/IN/PK/PH; languages EN + ES (no French site, so
  French-only Quebec searches are not eligible).
- **`best` and `cheap` restored** as campaign PHRASE negatives (66 total).
  ⚠️ They block the ENABLED phrase keyword `best cheap virtual assistant`
  (Small Business VA, 0 impressions ever) — open owner decision.
- **Delivery Dec 29–31**: 12 clicks / $4.56, all on Search Partners (Google
  Search: 6 impressions, 0 clicks); 0 conversions. GA4's 56 `google/cpc`
  sessions vs 12 clicks is the documented clicks-vs-sessions gap (invalid-click
  filtering, returning users, bookmarks) — see
  `support.google.com/google-ads/answer/14452452`.
- **`scripts/probe-keyword-volume.mjs` fixed** (`a18dcf4`): reads
  `clientSecret` / `refreshToken` from Secret Manager like the function overlay
  (`PROVIDER_SECRETS` in `functions/src/admin.ts`) instead of reporting them
  missing. Verified live: 728 ideas, exit 0.

### How the Ads API was mutated without a local service account

`integrations/google-ads` in Firestore stores only `clientId` + `customerId`;
the secrets live in Secret Manager as `integration-google-ads-client-secret`
and `integration-google-ads-refresh-token`. Tokens for v26 mutate calls: refresh
those three (`gcloud secrets versions access latest`), then POST to
`googleads.googleapis.com/v26/customers/2765629627/...:mutate`.

---

## 3. Open

1. `best cheap virtual assistant` keyword is shadowed by the restored negatives
   — pause it or drop one of the negatives (owner's call).
2. The conversion-tracking card stays until a click converts.
3. Broad-match is paused, not deleted — re-enable per keyword if wanted.
4. Quebec French-language rules if ads ever show there (nice-to-have).

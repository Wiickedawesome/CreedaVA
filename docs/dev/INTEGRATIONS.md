# CreedaVA — Integration Setup Guide

All integrations can be configured in **two ways** (they merge together):

| Method | Where | Best for |
|--------|-------|----------|
| **Admin UI** | Settings → Integrations | Quick setup, easy updates |
| **Environment Variables** | `functions/.env` | Hardcoded fallback, CI/CD, never loses connection |

> **Priority**: Firestore (Admin UI) values win. Env vars fill any gaps.

---

## Quick Start

```bash
# 1. Copy the env template
cp functions/.env.example functions/.env

# 2. Fill in your credentials (see sections below)
nano functions/.env

# 3. Deploy Cloud Functions
firebase deploy --only functions

# 4. Visit Admin → Settings → "Verify All" to confirm everything works
```

---

## Email (SMTP)

**What it does**: Sends emails from the dashboard — lead follow-ups, campaigns, notifications.

### Setup via Environment Variables
```env
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=admin@creedava.com
SMTP_PASS=xxxx-xxxx-xxxx-xxxx
SMTP_ALIASES=hello@creedava.com, team@creedava.com
```

### Getting a Gmail App Password
1. Go to [Google Account → Security](https://myaccount.google.com/security)
2. Enable 2-Step Verification if not already active
3. Go to [App Passwords](https://myaccount.google.com/apppasswords)
4. Select "Mail" → "Other (Custom name)" → "CreedaVA CRM"
5. Copy the 16-character password → paste as `SMTP_PASS`

### Aliases
If you want to send from `hello@creedava.com` or `team@creedava.com`:
1. Go to [Google Admin Console](https://admin.google.com) → Users → admin@creedava.com
2. Add the alias emails
3. Add them to `SMTP_ALIASES` (comma-separated)

---

## Google Calendar

**What it does**: Auto-syncs confirmed bookings to a Google Calendar.

### How auth actually works (corrected 2026-12-13)

The service account **cannot** be given write access to the calendar by sharing it. Google
Workspace blocks granting *any* "Make changes…" permission to an external identity, and a
service account is external. The share dialog disables those options and shows *"Some
sharing options may have been turned off for your organization by your administrator."*
Every `events.insert` returns `403 You need to have writer access to this calendar.`

The working setup is **domain-wide delegation (DWD)**: the service account impersonates an
internal user who already owns the calendar.

1. Service account: `creeda-va-integrations@creeda-va.iam.gserviceaccount.com`
   (client ID `107027150284675896815`), JSON key stored in Firestore
   `integrations/google-calendar` → `config.serviceAccountKey`.
2. Admin console → **Security → API Controls → Domain-wide Delegation → Add new**:
   client ID above, scope `https://www.googleapis.com/auth/calendar` (calendar only).
3. Firestore `integrations/google-calendar` → `config.impersonateEmail` = the internal user
   to act as (`hello@creedava.com`). `functions/src/calendar.ts` passes it as the JWT
   `subject`.
4. `config.calendarId` = the target calendar
   (`c_e686abb…@group.calendar.google.com`).

Verified 2026-12-13: `events.insert` → 200, and a live `POST /api/booking` produced
`syncedToCalendar: true` with a real event ID.

### Setup
```env
GCAL_CALENDAR_ID=c_e686abbcbcc12442a9a588c639e5cfecd0ead1adf814a6a49dd94c6f55acd466@group.calendar.google.com
GCAL_IMPERSONATE_EMAIL=hello@creedava.com
GCAL_SERVICE_ACCOUNT_KEY={"type":"service_account","project_id":"creeda-va",...}
```

### Getting Service Account Credentials
1. Go to [Google Cloud Console → Service Accounts](https://console.cloud.google.com/iam-admin/serviceaccounts?project=creeda-va)
2. Create a service account (e.g., `creeda-va-integrations@creeda-va.iam.gserviceaccount.com`)
3. Create a JSON key for it
4. Enable the [Calendar API](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com)
5. Authorise its client ID for domain-wide delegation with the calendar scope (see above).
   **Do not** try to share the calendar with the service account instead — that path is
   blocked by Workspace policy and only yields free/busy read access.
6. Paste the full JSON key as `GCAL_SERVICE_ACCOUNT_KEY` and set `GCAL_IMPERSONATE_EMAIL`

---

## Google Ads

**What it does**: Syncs campaign data — impressions, clicks, conversions, spend —
and supplies real search volume for keyword discovery.

### Where the config actually lives

`getIntegrationConfig("google-ads")` in `functions/src/admin.ts` resolves in three
steps, and the order matters:

1. **Firestore** `integrations/google-ads` → `{ enabled, config: {…} }`
2. **Environment variables** `GADS_*` as a fallback
3. **Merged** when both exist — **Firestore key values win**, but the `enabled`
   flag is taken from Firestore only, so disabling it in the UI always takes effect.

The `source` field in the return value (`"firestore" | "env" | "merged"`) is the
only reliable way to know which path supplied the values. A configured `.env` does
not prove the UI is configured, and vice versa.

**Primary path:** `/admin/settings` → Google Ads. Four required fields, defined at
`app/(admin)/admin/settings/page.tsx:175-180`:

| Field | Key | Required |
|---|---|---|
| OAuth Client ID | `clientId` | yes |
| OAuth Client Secret | `clientSecret` | yes |
| Refresh Token | `refreshToken` | yes |
| Customer ID | `customerId` | yes |
| Developer Token | `developerToken` | **no** — sunset 2026-09-09 |

`loginCustomerId` is optional (manager-account access only).

**Credential storage (measured 2026-12-31):** the Firestore doc now holds only
`clientId` and `customerId`. `clientSecret` and `refreshToken` live in Secret
Manager as `integration-google-ads-client-secret` and
`integration-google-ads-refresh-token`, overlaid by `PROVIDER_SECRETS` in
`functions/src/admin.ts` (step 4 of `getIntegrationConfig`). Reading the
Firestore document alone and concluding the credentials are missing is a false
alarm — `scripts/probe-keyword-volume.mjs` was fixed to apply the overlay.

### Environment fallback
```env
GADS_CLIENT_ID=xxx.apps.googleusercontent.com
GADS_CLIENT_SECRET=GOCSPX-xxx
GADS_REFRESH_TOKEN=1//0xxx
GADS_CUSTOMER_ID=123-456-7890
# GADS_DEVELOPER_TOKEN is still mapped in functions/src/admin.ts, but Google
# ignores the header since 2026-09-09. Leave it unset.
```

### Getting Credentials
1. **Access level, not a token.** Enable the Google Ads API in the Cloud project
   that will own the OAuth client, then request access at
   [Cloud Console → Google Ads API](https://console.cloud.google.com/google/ads-apis/overview).
   **Developer tokens were sunset on 2026-09-09**: access now belongs to that
   project, and sending a `developer-token` header is optional and ignored.
2. Create an **OAuth 2.0 Desktop client** in
   [Cloud Console → Credentials](https://console.cloud.google.com/apis/credentials).
3. Get a refresh token with scope `https://www.googleapis.com/auth/adwords` — the
   [OAuth Playground](https://developers.google.com/oauthplayground/) works, or
   `gcloud auth application-default login --scopes=…,https://www.googleapis.com/auth/adwords --client-id-file=<client>.json`
   (use `--no-browser`, not `--no-launch-browser`, which is rejected with
   `--client-id-file`).
4. Find your Customer ID in [Google Ads → Settings → Account](https://ads.google.com).

### ⚠️ Three traps that look like broken credentials

**1. Access level.** A Cloud project starts at **Test** (test accounts only) and
returns `CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION` against a production account.
**Explorer** unlocks production reads but **blocks `KeywordPlanIdeaService`**, so
keyword volume still fails. **Basic** is the first level that serves everything.
Until Basic is granted, `generateKeywordIdeas` returns nothing *no matter how
correct the configuration is*. Check the level at the Cloud Console link above.

**2. API version.** The version is pinned in the URL and Google retires versions on
a schedule. Measured 2026-12-13: **`v26` is the newest callable version**. `v27`
returns `404 "Method not found"` **with a valid token**. An unauthenticated probe
cannot tell you this — auth is checked before routing, so `v27` answered 401 and
looked alive. Never infer version liveness without a token; see
[`ADS.md`](ADS.md).

**3. A stale test message.** `integrations/google-ads.lastTestMessage` is a
snapshot from the last run, not live status. Rewriting the config does not clear
it, so the settings page can show a failure for a working setup. Re-run
`testIntegration` rather than trusting the stored text.

Current call sites: `functions/src/ads.ts:47`,
`functions/src/scheduled-sync.ts:36`, `functions/src/seo/keyword-volume.ts:38`
(`API_VERSION`) and `:159`, `functions/src/test-integration.ts:69`.

### Proving it works in one call
```bash
node scripts/probe-keyword-volume.mjs
```
Exercises credentials + access level + version in a single request. Exit **0** =
the API answered, **1** = the API rejected the call, **2** = setup problem. It reads
the real `integrations/google-ads` document and never prints secrets.

---

## Search Console

**What it does**: Fetches real SEO data — search queries, impressions, CTR, positions.

### Setup
```env
GSC_SITE_URL=https://creedava.com
GSC_SERVICE_ACCOUNT_KEY={"type":"service_account","project_id":"creeda-va",...}
```

### Getting Credentials
1. Enable the [Search Console API](https://console.cloud.google.com/apis/library/searchconsole.googleapis.com)
2. Use the same service account as Calendar (or create a new one)
3. Go to [Search Console → Settings → Users and permissions](https://search.google.com/search-console)
4. Add the service account email as a **Full** user
5. Paste the JSON key as `GSC_SERVICE_ACCOUNT_KEY`

---

## Google Business Profile

**What it does**: Manages reviews, local SEO metrics, business posts.

### Setup
```env
GBP_ACCOUNT_ID=accounts/123456789
GBP_LOCATION_ID=locations/987654321
GBP_SERVICE_ACCOUNT_KEY={"type":"service_account","project_id":"creeda-va",...}
```

### Getting Credentials
1. Enable the [Business Profile APIs](https://console.cloud.google.com/apis/library/mybusinessbusinessinformation.googleapis.com)
2. Create/use a service account
3. Grant the service account access to the Business Profile (Owner/Manager)
4. Find Account ID and Location ID via the [Business Profile API Explorer](https://developers.google.com/my-business/reference/rest)

---

## Google Analytics (GA4)

**What it does**: Fetches GA4 reports — active users, pageviews, referrers, real-time data.

### Setup
```env
GA4_PROPERTY_ID=properties/123456789
GA4_SERVICE_ACCOUNT_KEY={"type":"service_account","project_id":"creeda-va",...}
```

### Getting Credentials
1. Enable the [Analytics Data API](https://console.cloud.google.com/apis/library/analyticsdata.googleapis.com)
2. Go to [Google Analytics → Admin → Property Access Management](https://analytics.google.com)
3. Add the service account email with **Viewer** role
4. Find your Property ID in Admin → Property Settings

---

## Google Sheets

**What it does**: Exports CRM data and reports to Google Sheets.

### Setup
```env
GSHEETS_SPREADSHEET_ID=                      # Leave blank to auto-create
GSHEETS_SERVICE_ACCOUNT_KEY={"type":"service_account","project_id":"creeda-va",...}
```

### Getting Credentials
1. Enable the [Sheets API](https://console.cloud.google.com/apis/library/sheets.googleapis.com)
2. Use an existing service account
3. If using an existing spreadsheet, share it with the service account email (Editor)

---

## Google Drive

**What it does**: Stores client files, proposals, reports in shared folders.

### Setup
```env
GDRIVE_FOLDER_ID=1ABCdef...
GDRIVE_SERVICE_ACCOUNT_KEY={"type":"service_account","project_id":"creeda-va",...}
```

### Getting Credentials
1. Enable the [Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com)
2. Create a folder in Google Drive for CreedaVA
3. Share it with the service account email (Editor)
4. Copy the folder ID from the URL: `drive.google.com/drive/folders/{THIS_IS_THE_ID}`

---

## Shared Service Account Tip

Most Google integrations (Calendar, Search Console, Analytics, Sheets, Drive, Business Profile) can share **one service account**. Just:

1. Create one service account in [Google Cloud Console](https://console.cloud.google.com/iam-admin/serviceaccounts)
2. Enable all required APIs
3. Grant it access to each service (share calendars, add to Search Console, etc.)
4. Use the same JSON key everywhere

```env
# Shared service account for all Google services
GCAL_SERVICE_ACCOUNT_KEY={"type":"service_account",...}
GSC_SERVICE_ACCOUNT_KEY={"type":"service_account",...}
GA4_SERVICE_ACCOUNT_KEY={"type":"service_account",...}
GSHEETS_SERVICE_ACCOUNT_KEY={"type":"service_account",...}
GDRIVE_SERVICE_ACCOUNT_KEY={"type":"service_account",...}
GBP_SERVICE_ACCOUNT_KEY={"type":"service_account",...}
```

---

## Social media and LinkedIn — deliberately removed

Neither is part of the product. Both were built, neither worked properly, both were
removed. Recorded here so nobody rebuilds them without knowing why.

### What was removed, and when

| Removed | When | Reason |
| --- | --- | --- |
| `app/api/linkedin/{authorize,callback,publish}` | 2026-11-02 | Posts to a personal profile, never the company page |
| `LINKEDIN_*` env vars, `LINKEDIN_CLIENT_SECRET` | 2026-11-02 | No longer referenced |
| `app/(admin)/admin/marketing/social` page | 2026-11-02 | Duplicated LinkedIn's own composer, worse |
| Sidebar "Social Media" entry | 2026-11-02 | Page is gone |
| `create_social_draft` AI tool | 2026-11-02 | Wrote to a collection with no UI left to manage it |
| `generateSocialPosts` / `buildSocialEngagementContext` | 2026-11-02 | Dead once the page was gone |
| `SocialPost` type, `social-posts` fetcher and AI context | 2026-11-02 | Nothing could write to the collection |
| `social-posts` Firestore rule | 2026-11-02 | Removed with the type |

### Why LinkedIn cannot be integrated the way it would need to be

Everything available with a normal OAuth token posts as the *authorising member's personal
profile*, never as the CreedaVA company page. Posting as the page needs
`w_organization_social`, which requires the LinkedIn partner product plus an ADMINISTRATOR
role on the page — approval takes weeks and is not guaranteed.

| Scope | Availability |
| --- | --- |
| `w_member_social` — post as a person | Self-serve, instant |
| `r_member_social` — read back your own posts, comments, likes | Private permission, approved users only |
| `r_organization_social` — read company posts, engagement, insights | Partner only |

So even with a working token we could write posts and never read a single impression,
click, comment or follower count. Any scheduling or analytics UI would have no data to
populate it.

### Why the AI drafting page went too

It generated copy for four platforms in one JSON blob, which is not how anyone actually
posts. LinkedIn's own composer has better preview, mention autocomplete and image handling
than anything we would build, and it costs nothing to maintain. The AI prompt was doing
the only valuable part, and that is available directly from the assistant.

### Do not reintroduce

- OAuth routes, tokens, or a `LINKEDIN_CLIENT_SECRET`
- Any "publish to LinkedIn" button — it would publish to a personal profile
- Any social scheduling or analytics dashboard — no read access exists to populate it
- Browser-automation or rented-account approaches (the sbl.so/Expandi model): they breach
  LinkedIn's User Agreement and the ban lands on the account, not the vendor

### Left in place on purpose

**`social-posts` documents.** The Firestore collection may contain historical records. No
code reads or writes it any more and its rules are gone, so it is unreachable from the app.
The data still exists and is visible in the Firebase console — delete the collection there
once you have confirmed nothing in it is worth keeping. Deleting a collection is not a code
change, so it is not something a commit can do.

---

## Verification

### From the Admin UI
1. Go to **Settings → Integrations**
2. Click **"Verify All"** — tests every enabled integration
3. Each provider shows: ✓ Verified / ✗ Failed / ● Untested

### From the CLI
```bash
# Test all integrations from the Firebase emulator
firebase emulators:start --only functions
# Then call the testIntegration function via the emulator shell
```

### Troubleshooting
- **"Not configured"** → No credentials in Firestore AND no env vars set
- **"Disabled"** → Integration exists but `enabled: false` — click Enable
- **"Connection failed"** → Credentials exist but API call failed — check error message
- **Status resets to Untested** → This is fixed! The page now auto-verifies on load

---

## Architecture

```
┌─────────────────────┐     ┌──────────────────────┐
│  Admin UI (Next.js)  │────▶│  Firestore           │
│  Settings → Integ.   │     │  integrations/{id}   │
│  - Save credentials  │     │  - config: {...}     │
│  - Test connection   │     │  - enabled: boolean  │
│  - Verify All        │     │  - lastTestSuccess   │
└─────────┬───────────┘     └──────┬───────────────┘
          │                          │
          │ httpsCallable            │ Real-time listener
          ▼                          │ (onSnapshot)
┌─────────────────────┐             │
│  Cloud Functions     │◀────────────┘
│  - testIntegration   │
│  - verifyAll         │     ┌──────────────────────┐
│  - sendEmail, etc.   │────▶│  Environment Vars    │
│                      │     │  functions/.env      │
│  getIntegrationConfig│     │  (hardcoded fallback)│
│  1. Firestore first  │     └──────────────────────┘
│  2. Env vars fill gaps│
└──────────────────────┘
```

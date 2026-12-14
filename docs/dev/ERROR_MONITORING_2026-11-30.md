# Browser Error Monitoring — Crashlytics for Web

**Date:** 2026-11-30
**Commit:** `9ff025a` (pushed, deployed as `build-2026-11-30-003`)
**Status:** Live and verified end-to-end. One follow-up outstanding (source maps).

---

## Why

Client-side errors were **invisible**. `app/(marketing)/error.tsx` rendered a
polite fallback card and the error died inside the boundary — no log entry, no
alert, no record anywhere. Server errors already reached Cloud Logging through
App Hosting and Cloud Functions, so the browser half of the application was the
only blind spot.

Measured before this change: `grep -rl "recordError\|Sentry\|window.onerror"
app components lib hooks` → **zero matches**.

---

## What was already there

The Firebase console was showing "Waiting for an error…" at step 5 of 5, not
asking for a fresh setup. Measured:

| Item | State |
|---|---|
| Billing | Blaze (`billingEnabled: true`) |
| `firebasetelemetry`, `clienttelemetry`, `firebasetelemetryadmin` | enabled |
| `logging`, `clouderrorreporting`, `storage` | enabled |
| Telemetry config | `projects/creeda-va/locations/global/configs/1-53722795216-web-18065a250c22647774a2d5` |
| `samplingRate` | `1` (100%) — left as-is deliberately |
| SDK | `@firebase/crashlytics@0.2.0`, already inside `firebase@13.4.0` |

**No new dependency was added.**

Sampling stays at 100% on purpose: this is a low-traffic business site, so
sampling down risks discarding the single error that matters. Cloud Logging's
no-cost tier is 50 GiB/month, which this volume cannot approach. Revisit only if
traffic grows by orders of magnitude or a client error loop is observed.

---

## What was added

| File | Role |
|---|---|
| `instrumentation-client.ts` | Initialises Crashlytics before React hydration |
| `lib/firebase/crashlytics.ts` | `crashlyticsClient()` + `reportError()`, both total |
| `lib/constants/version.ts` | `APP_VERSION` |
| `app/(marketing)/error.tsx` | Reports boundary-caught errors, scope `marketing` |
| `app/(admin)/admin/error.tsx` | Reports boundary-caught errors, scope `admin` |
| `next.config.mjs` | Inlines `NEXT_PUBLIC_APP_VERSION` from `package.json` |
| `lib/i18n/{en,es}.ts` | Privacy disclosure under "Cookies and Tracking" |

### Why instrumentation rather than a component

Next 15.3+ executes `instrumentation-client.ts` in the browser **before**
hydration. An error thrown during hydration has already happened by the time a
client component mounts, so a `<FirebaseCrashlytics>` component (the documented
fallback for Next < 15.3) would miss exactly the errors most likely to appear
right after a deploy.

This is the opposite trade-off from `FirebaseInit`, which defers App Check to
idle: **later byte delivery is fine, later listener registration is not.**

### Why the boundaries also report

Creating the Crashlytics instance installs `error` and `unhandledrejection`
listeners. React error boundaries **catch** errors, so those listeners never
fire — without an explicit `recordError`, a boundary-handled failure shows the
fallback UI and records nothing. Both boundaries now report, tagged with a
`scope` attribute so a dashboard failure is not triaged as a visitor outage.

### Why the helper never throws

Crashlytics for web is a **preview** release. Google's own warning: *"not
subject to any SLA or deprecation policy and could change in
backwards-incompatible ways."* Monitoring must never be the reason a page fails,
so:

- SDK construction failure → returns `null`, logs a `console.warn`
- a failed `recordError` → swallowed
- server-side execution → no-op (`window` guard)
- a permanently broken SDK → **not retried** per error, only once per session

All four behaviours are locked by tests.

---

## Verification — measured, not inferred

| Check | Result |
|---|---|
| Deploy | `build-2026-11-30-003` → `READY`, commit `9ff025a`, backend `updateTime` `2026-11-30T02:04:11Z` |
| Auto-rollout | **fired** — no manual `rollouts:create` needed. This is the normal behaviour; see the Deploy section of `PRODUCTION_RUNBOOK.md`. |
| Instrumentation chunk served | `/_next/static/chunks/2n5pvo7v4b3oq.js` → referenced from `/` |
| `appVersion` inlined | shipped code contains `getCrashlytics(app,{appVersion:"1.0.1"})` |
| Test error fired | uncaught `Error: Crashlytics Web SDK Test Unhandled Error` on `https://creedava.com/` |
| Telemetry transmitted | `POST https://clienttelemetry.googleapis.com/v1/logs` → **HTTP 200**, no CSP block, no request failure |
| EN disclosure live | `/privacy` contains "technical error reports when something breaks" |
| ES disclosure live | `/_next/static/chunks/0hvud--21n8mj.js` (200) contains "También recopilamos informes técnicos de errores" |
| Gates | `tsc` clean · `eslint` clean · **635 tests / 56 files** · `npm run build` OK |

### Backend ingestion — confirmed

The Crashlytics **dashboard** still showed its setup zero-state ("Set up" CTA,
step 5 "Waiting for an error…") ~20 minutes after the first test throw. That
looked like a broken pipeline. It is not — the data was already stored.

Read directly from Cloud Logging, log
`firebasetelemetry.googleapis.com%2Fevents`:

| Timestamp (UTC) | Severity | Payload |
|---|---|---|
| `2026-11-30T02:07:02` | ERROR | `exception.message: Crashlytics Web SDK Test Unhandled Error` |
| `2026-11-30T02:10:40` | ERROR | same, with `exception.type: Error` |
| `2026-11-30T02:25:56` | ERROR | same, with full `exception.stacktrace` |

All three test throws are present, with the exception message, type and stack
trace. **The pipeline works end to end; only the console's rendered view lags.**

The captured request body confirms the SDK is reporting under the correct
identity:

```json
{"resource":{"attributes":[
  {"key":"service.name","value":{"stringValue":"firebase_telemetry_service"}},
  {"key":"gcp.project_id","value":{"stringValue":"creeda-va"}},
  {"key":"gcp.firebase.app_id","value":{"stringValue":"1:53722795216:web:18065a250c22647774a2d5"}}
]},
"scopeLogs":[{"scope":{"name":"error-logger"},"logRecords":[{
  "severityNumber":17,
  "body":{"stringValue":"Crashlytics Web SDK Test Unhandled Error — creedava.com"},
  "attributes":[
    {"key":"exception.type",...},{"key":"exception.stacktrace",...},
    {"key":"app.build_id","value":{"stringValue":"1.0.1"}},
    {"key":"session.id",...},{"key":"app.installation.id",...}]}]}]}
```

`app.build_id` is `1.0.1`, i.e. the `package.json` version is reaching the
payload, which is what makes per-release triage possible.

**Query it yourself:**

```bash
gcloud logging read \
  'logName="projects/creeda-va/logs/firebasetelemetry.googleapis.com%2Fevents"' \
  --project creeda-va --limit 5 --format json
```

### Still to do in the UI

If the dashboard keeps showing "Set up", walk the wizard to its last step in the
console — the setup flow only marks itself complete once it observes an error
from that session's own dashboard view. The underlying collection does not
depend on it: the log entries above prove capture is live regardless of what the
onboarding card says.

### One false lead, resolved

The console URL contains `web:OGFiNWZjYjAtNTcyZS00OTdiLTk4NjAtMTQzNTU3NWM3ZGIx`,
which base64-decodes to `8ab5fcb0-572e-497b-9860-1435575c7db1` — a different
string from the site's `1:53722795216:web:18065a250c22647774a2d5`. This looks
like two web apps sending errors to different places. It is not:
`projects/creeda-va/webApps` contains exactly **one** app (`Creeda-VA`). The
UUID is a console-internal routing key, not an app ID. Do not "fix" a
mismatch here.

---

## Privacy

No consent gate exists on this site — GA loads unconditionally — so crash
telemetry does not introduce a new consent obligation, but it does introduce a
new data flow. Payloads carry the page address, browser type and version, and
the failure description. Both locales now disclose this under "Cookies and
Tracking", scoped to diagnosis only, never advertising profiles, not linked to
contact details.

---

## Source maps — implemented 2026-11-30

Stack traces de-minify now that maps are uploaded. Run **`npm run
crashlytics:sourcemaps`** on the commit that is deployed.

### Why it is not part of `npm run build`

App Hosting builds **remotely from a git push**, with no Firebase CLI credentials
and no access to a developer machine. Putting
`firebase crashlytics:sourcemap:upload` in the `build` script — the documented
recipe — would either no-op silently or fail the deploy. So the upload is a
separate, local, per-release command.

### The leak this had to avoid

`productionBrowserSourceMaps: true` writes `.js.map` files into
`.next/static/**`, and App Hosting serves that directory **publicly**. Enabling
it unconditionally would publish the application's source.

Both sides are guarded:

1. `next.config.mjs` sets `productionBrowserSourceMaps` from
   `process.env.CRASHLYTICS_SOURCE_MAPS === "true"`. **No deployed build sets
   that variable**, so production never emits browser maps.
2. `scripts/upload-sourcemaps.mjs` builds with it on, uploads with `--clean`,
   then verifies. `--clean` is documented to delete them, but a silent miss here
   publishes source code, so the script re-scans `.next` and deletes anything
   left — then fails loudly if anything remains under `.next/static`.

### Measured

| Check | Result |
|---|---|
| Default build (`npm run build`) | **0** maps under `.next/static` |
| Maps present but not public | 448 under `.next/server` + `.next/build` — Next emits server-side maps regardless; these are **not** served |
| `npm run crashlytics:sourcemaps` | Built **80** browser maps, uploaded **528** files, **0 failed**, deleted locally |
| Maps left after upload | **0** anywhere in `.next` |
| Production `GET /_next/static/chunks/<hash>.js.map` | **404** — no source is publicly downloadable |
| Storage bucket | `gs://firebasecrashlytics-sourcemaps-53722795216-us-central1` → **528** objects |

The bucket was created automatically by the first upload (this is Google's
required layout for the feature, not an extra I chose).

### `--app-version` must match what the client sends

The CLI defaults `--app-version` to the **git commit hash**, while the SDK sends
`APP_VERSION` from `lib/constants/version.ts` — i.e. `package.json`'s `version`.
A mismatch would upload maps under a label no report references. The script
passes the package version explicitly so both sides agree.

**Consequence:** bump `version` in `package.json` when you release, or several
deployments will share one `appVersion` label and you lose per-release triage.

### If you ever move this into CI

The GitHub Actions runner has no Firebase CLI session either. It would need a
service-account secret with Storage write access on the project, then:

```bash
npm run build   # with CRASHLYTICS_SOURCE_MAPS=true
npx firebase-tools@15.35.0 crashlytics:sourcemap:upload \
  --project creeda-va --app 1:53722795216:web:18065a250c22647774a2d5 \
  --app-version "$(node -p "require('./package.json').version")" --clean .next
```

**Not done** — it needs a new service account, which is an owner decision.

---

## Correction to record

Automated error monitoring was **not** recommended in the earlier
`LIGHTHOUSE_A11Y_AUDIT` or `BACKEND_AUDIT` passes. That was an omission, not a
deliberate decision — server-side logging was audited, the client side was not.

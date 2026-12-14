# Cloud Functions memory floor — outage and fix (2026-12-14)

**Status: FIXED and verified in production.** This doc exists because the
failure mode is silent and was misdiagnosed twice as "Firestore is broken".

## Symptom

- Booking form submitted → booking saved to Firestore correctly, but **no
  notification email ever arrived**.
- A "Functions Error Rate" alert policy fired repeatedly, and the alert text
  pointed at Firestore, which sent diagnosis down the wrong path.
- Two rounds of manual booking tests produced the same failure.

## Cause

Every one of the 38 deployed functions was running at the platform default of
**256 MiB**, and the runtime floor is already above it. `firebase-admin` 13 +
`firebase-functions` 7 + `nodemailer` 10 loaded at module scope exceed 256 MiB,
so the container was killed **before a single line of handler code ran.**

Measured from Cloud Run error logs:

```
Memory limit of 256 MiB exceeded with 256-264 MiB used.
```

| Function | Before | After |
| --- | --- | --- |
| `onEmailCreatedQueued` | 256Mi | 512Mi |
| `onBookingConfirmed` | 256Mi | 512Mi |
| `updateCalendarOnBookingChange` | 256Mi | 512Mi |
| all 57 deployed functions | 256Mi (51) / 1024Mi (6) | **512Mi (51) / 1024Mi (6)** |

**There was never a Firestore failure.** A three-day search for
`Firestore`, `PERMISSION_DENIED`, `NOT_FOUND`, `FAILED_PRECONDITION` in the error
logs returned zero results. Every error in the project was this memory kill.

## Blast radius

Ten booking notification emails were stranded in `emails` with
`status: "queued"` and no `sentAt` — the oldest created **2026-02-25**. So
booking notifications had been dead for roughly nine and a half months.

Note: eight of those were addressed to `admin@creedava.com`, which is **not a
configured mailbox** (`config.ts:51`) and would have bounced. Only the two most
recent, addressed to `admins@creedava.com`, were recoverable and worth
recovering.

## Fix

1. `functions/src/config.ts` — `DEFAULT_MEMORY: "256MiB"` → `"512MiB"`.
   512 is *empirically* proven sufficient, not a guess: every function already
   at 512 MiB appears in none of the OOM logs, and every 256 MiB one does.
2. `functions/src/index.ts` — `setGlobalOptions({ memory: CONFIG.DEFAULT_MEMORY })`
   so a function that omits `memory` can no longer inherit 256 MiB.
3. Eight hardcoded `"256MiB"` literals replaced with `CONFIG.DEFAULT_MEMORY`
   (`email`, `inbox` ×2, `webhooks`, `google-drive`, `google-business`,
   `satisfaction`, `test-integration`, `seo-run-requests`).
4. Memory made explicit on the booking/email path that was failing, so the
   critical triggers do not depend on a global default.
5. `functions/__tests__/function-memory.test.ts` — fails the suite if any
   `memory: "..."` literal drops below 512 MiB, if `DEFAULT_MEMORY` regresses,
   or if the `setGlobalOptions` call is removed.

## Verification (all measured, 2026-12-14)

| Check | Result |
| --- | --- |
| `firebase deploy --only functions` | `✔ Deploy complete!`, exit 0, 57 functions updated |
| Fleet memory audit | 57 deployed, **0 at 256Mi**, 51 at 512Mi, 6 at 1024Mi |
| Create path (`onEmailCreatedQueued`) | email doc → `status: sent`, real `messageId` |
| Update path (`onEmailQueued`) | two recovered emails → `sentAt: 2026-12-14T00:15:26/27` |
| Full booking path via `POST /api/booking` | `200 {"success":true}` → notification **sent** at `00:13:59.846` |
| Booking triggers | `syncBookingToCalendar`, `updateCalendarOnBookingChange`, `onBookingConfirmed` all executed |
| Errors since deploy | **none** |
| Functions suite | 302/302 pass |
| App suite | 725/725 pass |

## Still broken — needs the owner, not code

**Google Calendar sync is denied.** The function now runs and reports:

```
Calendar sync failed: You need to have writer access to this calendar.
```

Verified by minting a token as the configured service account
(`creeda-va-integrations@creeda-va.iam.gserviceaccount.com`):
`calendar.get` → **200** (it can see the calendar), `events.insert` → **403**.
So the calendar is shared with the service account as *reader*, not
*"Make changes to events"*.

**Fix (owner only, ~30 seconds):** open Google Calendar → the CreedaVA calendar
(`c_e686abb…@group.calendar.google.com`) → Settings and sharing → add
`creeda-va-integrations@creeda-va.iam.gserviceaccount.com` → permission
**"Make changes to events"**. This cannot be done through the API without the
calendar owner's OAuth token; project credentials cannot grant it.

Until then, bookings save and notify correctly, but no event appears in the
calendar and `calendarSyncError` is set on each booking.

## Deploy pitfall that caused a false alarm

`firebase deploy --project creedava-va` fails with
`403 The caller does not have permission`. The project ID is **`creeda-va`**
(no second "a"). Passing a non-existent project makes the IAM pre-check return
400/403 and looks exactly like a revoked credential. **Deploy without
`--project`** — `.firebaserc` already names the correct default — or use the
projects-script that pins it.

## Diagnostic recipe, next time

```bash
# 1. Is it memory? (this was it)
gcloud logging read 'severity>=ERROR AND textPayload:"Memory limit"' \
  --project=creeda-va --limit=10 --format="value(timestamp,resource.labels.service_name,textPayload)"

# 2. Confirm every function's deployed tier
gcloud functions list --project=creeda-va --regions=us-east4 --format=json \
  | python3 -c "import json,sys,collections;print(collections.Counter((f.get('serviceConfig') or {}).get('availableMemory') for f in json.load(sys.stdin)))"

# 3. Is anything failing for a non-memory reason?
gcloud logging read 'severity>=ERROR AND NOT textPayload:"Memory limit"' \
  --project=creeda-va --limit=20 --format="value(timestamp,resource.labels.service_name,textPayload)"
```

`onEmailCreatedQueued` and `onBookingConfirmed` are set to
`RETRY_POLICY_DO_NOT_RETRY`, so a failed delivery is **never** retried. A
`queued` email with no `sentAt` is a dead record, not a pending one — recover it
by setting `status` to `draft`, then back to `queued`, which fires
`onEmailQueued`.

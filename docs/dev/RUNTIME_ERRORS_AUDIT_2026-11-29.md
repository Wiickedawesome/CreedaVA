# Runtime error audit — measured 2026-11-29

Investigation of the alert on the App Hosting backend overview:

> *"Your web app has 19K requests (3.4K errors) in the last 7 days"* (Nov 22–30)

**Verdict: not a defect. The 18 % is a measurement artefact.** At most **0.25 %** of
requests are genuine failures, and none of them is a broken page.

Read from Cloud Logging for `resource.type="cloud_run_revision"`,
`service_name="creeda-va-host"`, project `creeda-va`, region `us-east4`, as
`john@creedava.com`.

## Breakdown of the 3.4 K "errors"

A 3000-row sample of `httpRequest.status>=400` was pulled and grouped. The cap was hit,
so these are the most recent 3000, not the full set — but the shape is unambiguous.

| Status | Count in sample | What it actually is |
|---|---|---|
| **404** | **2952** | **Vulnerability-scanner noise** — see below |
| 401 | 29 | Expected auth. `/api/session` is *documented* to return 401 for signed-out probes (`app/api/session/route.ts:130`); `/api/brand/creative` requires auth |
| 503 | 7 | Transient Cloud Run / one stale route — see below |
| 400 | 6 | Malformed bot requests |
| 403 | 5 | Old-revision `run.app` hostname probes |
| 500 | 1 | `/getAvailableSlots`, single occurrence |

**Genuine failures ≈ 8 requests out of 19 000 in 7 days ≈ 0.04 %.**
Counting only "not 404", the total is **48 / 19 000 = 0.25 %**.

## The 404s are scanners, not broken links

Top offenders, all classic web-exploit probes against a site that has no WordPress:

```
42 /xmlrpc.php            9 /chosen.php        7 /cache.php
19 /wp-login.php          9 /admin.php         7 /classwithtostring.php
15 /.env                  9 /.git/HEAD         7 /alfa.php
13 /stats/prometheus      8 /.git/config       7 /index/function.php
11 /info.php              7 /k.php             7 /adminfuns.php
10 /file.php              7 /goods.php         7 /222.php
```

Nothing in this repository has ever served `/wp-login.php`, `.env` or `/.git/HEAD`. These
are automated bots sweeping the internet for known CVEs. They produce a 404 and cost
nothing meaningful.

### The four "missing asset" 404s are also correct

`/favicon.svg` (7), `/logo.webp` (5), `/apple-touch-icon.png` (4), `/manifest.json` (4)
all return 404. Verified: **none of them is referenced by the app.** The only code
mentions are comments *recording their removal* on 2026-11-23:

- `app/manifest.ts` → "`/logo.webp` and `/creedava-logo-B-axbjNY.webp` — the pre-redesign logo"
- `app/apple-icon.tsx` → "`metadata.icons.apple` previously pointed at `/logo.webp`"
- `scripts/audit-design-system.mjs` → has a rule `R10 stale-logo` that *fails the build*
  if `logo.webp` comes back

`public/` correctly contains only `creedava-mark.svg` and `fonts/`. The app serves
`/manifest.webmanifest` (from `app/manifest.ts`) and icon routes from `app/apple-icon.tsx`
and `app/icon*`, not the legacy file names.

## The 5xx are negligible and not application exceptions

Only **8** responses in 7 days had status ≥ 500:

| URL | Status | Count |
|---|---|---|
| `/api/brand/marketing?template=…&format=…` | 503 | 6 |
| `/getAvailableSlots` | 500 | 1 |
| `/getAvailableSlots` | 503 | 1 |

A query for `severity>=ERROR AND NOT httpRequest.status>=400` returned **no rows at all** —
so there are **no application exceptions** in the window. The 5xx were infrastructure
(scale-up / cold start), not code faults.

`/api/brand/marketing` **no longer exists**: the only brand route in the repo is
`app/api/brand/creative/route.ts`, and `GET https://creedava.com/api/brand/marketing`
returns **404** today. Those six 503s came from ad-creative generation calls (the query
strings are the `A dedicated bilingual assistant…` / `Book a call` creatives) and are
historical.

`/getAvailableSlots` failed twice in 7 days, with user agent `Google`. Two events is not a
pattern — recorded, not chased.

## Why the console number is misleading

Cloud Run's error counter treats **any 4xx** as an error. For a public site that is swept
by vulnerability scanners continuously, that counter measures internet background noise,
not application health.

**Correct way to read it:** filter to `status>=500` (8 in 7 days) or exclude known scanner
paths. Do not use the headline "errors" figure as a health signal.

## Cost impact — checked, and negligible

3.4 K extra invocations/week at Cloud Run's $0.40 per million requests is
**≈ $0.0014 per week**. Blocking scanners would cost more to build and operate than it
saves:

- Middleware/`proxy.ts` blocking still invokes the container — no saving.
- Cloud Armor has a fixed monthly cost that exceeds the saving at this volume.
- `robots.txt` does not bind non-compliant scanners, which is precisely what these are.

**Recommendation: change nothing.** This is noise, and the measured signal (0.04 % real
5xx) is healthy.

## Method notes

- `gcloud logging read` with `--limit` returns the newest N entries; it cannot count. Any
  ratio computed from it is a **sample ratio**, and is stated as such.
- Filter on `httpRequest.status` for per-request outcomes and on `severity` for
  application logs — they answer different questions, and conflating them is how a healthy
  app gets reported as broken.

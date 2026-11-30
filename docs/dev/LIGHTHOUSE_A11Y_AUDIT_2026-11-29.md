# Lighthouse & Accessibility Audit — creedava.com

**Date:** 2026-11-29 (run 01:07 UTC, 2026-11-30)
**Scope:** `https://creedava.com/`, mobile form factor, all four Lighthouse categories
**Method:** Lighthouse 12.2.1, headless Chrome, `--only-categories=performance,accessibility,best-practices,seo`. App Check state read from the Firebase App Check API. Console behaviour confirmed in a real browser.
**Status:** Complete. **One real accessibility defect.** One Lighthouse error I initially flagged turned out to be correct behaviour — corrected below.

> **A1 and A3 fixed 2026-11-29** (owner approved applying everything). A2, A4 and the App
> Check item are not code changes and are unchanged. See each section for what was measured
> after the fix.

---

## Scores

| Category | Score |
|---|---|
| Performance | **91** |
| Accessibility | **94** |
| Best Practices | **75** |
| SEO | **100** |

| Metric | Value |
|---|---|
| First Contentful Paint | 1.4 s |
| Largest Contentful Paint | 1.9 s |
| Cumulative Layout Shift | **0** |
| Total Blocking Time | 350 ms |
| Speed Index | 1.8 s |
| Time to Interactive | 12.9 s |
| Server response (root doc) | 140 ms |
| Total page weight | 1,382 KiB |
| DOM size | 568 elements |

---

## Correction to an earlier claim

Reading the Lighthouse JSON I flagged `errors-in-console` as a production defect, because it
logged:

```
403  content-firebaseappcheck.googleapis.com/...:exchangeRecaptchaEnterpriseToken
```

**That was a misread.** Lighthouse drove headless Chrome, and App Check refused to attest it.
That is enforcement working, not a bug.

Verified in a real browser against `/forum` — a route that performs a **client-side Firestore
read**, so it cannot render threads unless an App Check token was issued and accepted:

```
console errors        ["requestStorageAccess: Permission denied"]   ← third-party cookie, benign
Firebase 4xx/5xx      none
threads rendered      "Unlocking Rapid Growth: How AI-Powered VAs Bridge… Posted by John Chuc · 287d ago"
```

App Check enforcement state, read from the API:

| Service | Mode |
|---|---|
| `firestore.googleapis.com` | **ENFORCED** |
| `identitytoolkit.googleapis.com` (Auth) | **ENFORCED** |
| `firebasestorage.googleapis.com` | **ENFORCED** |
| `firebasedatabase`, `firebasedataconnect`, `firebaseml`, `maps-backend` | ENFORCED |

Server-side config is also correct: reCAPTCHA Enterprise key `creedava.com` exists, `siteKey`
matches `apphosting.yaml`, `allowAllDomains: false` with `creedava.com`, `creeda-va.firebaseapp.com`,
`creeda-va.web.app`, `localhost` allowed.

**Do not lower enforcement or add a debug token to silence this.** The 403 is the control doing
its job on a bot.

Note one thing my own probe proved: a request with a fabricated `recaptcha_enterprise_token`
returns `403 App attestation failed.` — so the endpoint rejects junk. That is the desired
behaviour, and it also means a *fake* token cannot be used to test enforcement.

---

## A1 — MEDIUM: `aria-controls` points at an element that does not exist when the menu is closed

`components/layout/navbar.tsx:152`:

```tsx
<button
  aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
  aria-controls="mobile-menu"
>
```

The target, `id="mobile-menu"` at line 171, is inside `{mobileMenuOpen && ( … )}`.

So in the **default state** — which is every page load for every mobile visitor — the button
declares a control relationship to an element that is not in the DOM. ARIA requires
`aria-controls` to reference an existing element; Lighthouse correctly reports
`Invalid ARIA attribute value: aria-controls="mobile-menu"` and zeroes the audit (weight 10,
the largest single accessibility weight).

Compounding it: the button has **no `aria-expanded`**. That is the attribute that actually
communicates open/closed to assistive tech. `aria-label` flipping between "Open menu" and
"Close menu" is a workaround, not the mechanism screen readers expect.

**Fix (either is valid):**
- Render the container always and hide it with CSS when closed (keeps `aria-controls` truthful), **or**
- Drop `aria-controls` and add `aria-expanded={mobileMenuOpen}` — the minimal correct change.

The second is a two-attribute edit and does not touch layout.

### ✅ Applied 2026-11-29 — the second option

`aria-controls` is gone; the button now carries `aria-expanded={mobileMenuOpen}`. `id="mobile-menu"`
stays on the container as a plain anchor. No layout, markup or state change.

Why the minimal option: `aria-controls` has poor and inconsistent screen-reader support in
practice, while `aria-expanded` is the attribute assistive tech actually consumes for
disclosure widgets. Rendering the container permanently would have kept a dangling-free
reference but put every mobile menu link in the DOM on desktop too.

---

## A2 — LOW: blocking time is third-party, specifically App Check

`total-blocking-time` 350 ms, `time-to-interactive` 12.9 s. Breakdown of script cost:

| Source | Script time | Transfer |
|---|---|---|
| `gstatic.com/recaptcha/…/recaptcha__en.js` | **747 ms** (635 ms scripting) | 397 KB (Google CDN entity) |
| `creedava.com/_next/static/chunks/0thhhygzjhh3w.js` | 379 ms | — |
| Google Tag Manager | 78 ms | 202 KB |
| Unattributable | 737 ms | — |

`mainthread-work-breakdown`: `scriptEvaluation` **1876 ms** of ~3.1 s total main-thread work.

The single largest script on the page is **reCAPTCHA Enterprise**, and it is there because
App Check is enforcing. That is a deliberate trade — abuse protection bought with ~90 ms of
blocking time. Not a defect to remove; worth knowing so nobody "optimises" it away and quietly
switches off App Check.

The app's own bundle is the second cost at 379 ms, which for a marketing page carrying a
Firebase client SDK is reasonable.

---

## A3 — ✅ FIXED 2026-11-29: `--gray-50` failed WCAG AA in light mode

Not measured by Lighthouse — the audit ran against `/`, and `--gray-50` has **zero consumers
outside `/admin`**. Measured by hand:

| Foreground | Background | Ratio | Verdict |
|---|---|---|---|
| `#A2A9B0` | white | **2.38:1** | ❌ fail (AA needs 4.5) |
| `#A2A9B0` | `--gray-20` `#F2F4F8` | **2.27:1** | ❌ fail |
| `#8b949e` (dark mode) | `#0F172A` | 7.51:1 | ✅ pass |
| `#8b949e` (dark mode) | `#1F2937` | 6.18:1 | ✅ pass |

Admin's dominant muted-caption token is unreadable in light mode. **This is already documented
and deliberately parked** — `app/globals.css:25-33` records the exact numbers and the reason:

> *"Left as-is deliberately — darkening it is a one-line fix (set it to `#6D747D`, 4.72:1) but
> it visibly restyles 338 captions across the whole dashboard, so it needs the owner's call,
> not a drive-by change."*

Re-measured here and confirmed accurate. `#6D747D` (already `--gray-60`) clears AA at
4.72:1 on white and 4.56:1 on `--gray-10`.

### Applied 2026-11-29 — owner approved

`--gray-50` is now `#6D747D`, and the comment in `app/globals.css` records the decision
instead of parking it. Measured after the change:

| Foreground | Background | Before | After |
|---|---|---|---|
| `--gray-50` | white | 2.38:1 ❌ | **4.72:1** ✅ |
| `--gray-50` | `--gray-10` `#F9FBFF` | 2.29:1 ❌ | **4.56:1** ✅ |
| `--gray-50` | `--gray-20` `#F2F4F8` | 2.16:1 ❌ | 4.29:1 ❌ |

The `--gray-20` row still fails, and that is the honest limit of this fix: no step on the
existing scale is both lighter than `--gray-60` and dark enough to clear AA there. `--gray-50`
therefore now equals `--gray-60`. Captions over a `--gray-20` surface need `--gray-60` or
darker. Checked usage: the `bg-gray-20` call sites pair with `text-gray-70`/`text-gray-60`,
not `text-gray-50`, so no known surface is left below AA.

Actual occurrence count measured 2026-11-29: **322** `text-gray-50` (the earlier "338" in
this document and in the CSS comment counted occurrences of the string across a wider glob,
including non-`text-` uses). Dark mode is untouched — it already passed.

---

## A4 — Best Practices 75: both failures are unavoidable

| Audit | Detail | Verdict |
|---|---|---|
| `third-party-cookies` | `test_cookie` (doubleclick conversion linker), `_GRECAPTCHA` (reCAPTCHA) | Expected. `_GRECAPTCHA` is App Check's own cookie. |
| `errors-in-console` | the App Check 403 above | Bot rejection — see correction. |

Neither is fixable without disabling App Check or the Ads conversion linker. The score is a
misleading 75 because it penalises two things that are deliberately on.

---

## Verified correct — do not change

| Check | Result |
|---|---|
| `color-contrast` | **pass** — all marketing text meets AA |
| `image-alt` | **pass** — 1 `<img>` on `/`, 0 missing alt |
| `button-name` | **pass** |
| `link-name` | **pass** |
| `heading-order` | **pass** |
| `aria-allowed-attr` | **pass** |
| `aria-hidden-focus` | **pass** |
| `html-has-lang` | **pass** |
| Cumulative Layout Shift | **0** — genuinely zero, not rounded |
| SEO | **100** |
| Server response | 140 ms |

The marketing site is in good shape. Nine of the ten accessibility audits Lighthouse ran pass.

---

## What this audit did NOT verify

- **`/admin` was never audited.** It is auth-gated, so Lighthouse cannot reach it — and it is the
  single surface with the known contrast defect. The A3 numbers come from manual computation of
  the CSS tokens, not from a rendered page.
- **One page only.** `/` was measured. `/pricing`, `/services`, `/services/real-estate`, `/forum`
  and `/news/[slug]` were not run, and they carry different component trees.
- **Desktop form factor not run.** The 91 is mobile, which is the stricter default.
- **No real-device CWV field data.** GSC reports "No data" for Core Web Vitals because traffic is
  below the CrUX threshold — so these are lab numbers, and lab ≠ field.
- **No screen-reader pass.** A1 is derived from the ARIA spec and the DOM, not from hearing how
  NVDA or VoiceOver announces the menu.

---

## Recommended order

| # | Action | Approval | State |
|---|---|---|---|
| 1 | Add `aria-expanded`, drop the dangling `aria-controls` (A1) | Yes — component change | ✅ done 2026-11-29 |
| 2 | Decide on `--gray-50` → `#6D747D` (A3) | **Owner** — restyles ~322 admin captions | ✅ approved + done 2026-11-29 |
| 3 | Run Lighthouse on `/pricing`, `/services/real-estate`, `/news/[slug]` | No | ⏳ not run |
| 4 | Nothing about App Check (A2/A4 are the cost of a working control) | — | — |

A1 and A3 were verified by `tsc --noEmit`, `eslint`, the full suite (628 passing) and a
production build. Item 3 remains open: the other routes have not been measured, so the
homepage score is the only one on record and should not be read as a site-wide result.

---

## Net assessment

**Performance 91 / SEO 100 / Accessibility 94** on mobile lab data is a good result for a
marketing site carrying a Firebase SDK, GTM and reCAPTCHA.

There is exactly **one real accessibility defect**: a dangling `aria-controls` plus a missing
`aria-expanded` on the mobile menu toggle, present in the default state of every page. It is a
two-attribute fix.

Everything else scoring below 100 is either a deliberate security control (App Check) or a
known, documented, owner-parked design decision (`--gray-50`). Neither should be "fixed" by
whoever reads this next without knowing why it is there.

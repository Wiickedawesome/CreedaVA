# Firestore & Storage Rules Audit — creedava.com

**Date:** 2026-11-29
**Scope:** `firestore.rules` (282 lines), `storage.rules` (34 lines), client-SDK usage, collection inventory
**Method:** Full read of both rule files, cross-referenced against every client-SDK read/write path in `app/`, `components/`, `lib/`, `hooks/`. Live collection inventory read from Firestore.
**Status:** Complete. **No rules file has a prior dated audit** — this is the first.

---

## Overall verdict

Both files are **well above average**. `rules_version = '2'`, a real default-deny at the bottom, and
`isAdmin()` corrects the two classic mistakes (it requires `email_verified == true` *and* guards
`email != null`, so a self-registered account cannot claim `@creedava.com`). Several previously
known bugs are documented as fixed in-file comments — forum author binding, the `satisfaction-tokens`
enumeration hole, `contact-submissions` create, and the analytics shape check — and I verified each
of those fixes is actually present and correct.

Two findings are serious, and one is a **live user-facing bug**.

---

## Findings

### F1 — HIGH: `/integrations` ships every cloud credential to the browser

`firestore.rules:108` grants `isAdmin()` read on `/integrations`. The rule is fine *in itself* — the
problem is **what is inside those documents and who reads them**.

The live `integrations` collection contains:

| Doc | Secret fields |
|---|---|
| `email` | `pass` (19 chars — a Gmail App Password, full send access as `john@creedava.com`) |
| `google-analytics`, `search-console`, `google-calendar`, `google-drive`, `google-sheets`, `google-business` | `serviceAccountKey` (full private keys) |
| `web-search`, `webhooks` | `apiKey` |

And the admin UI reads them **through the client SDK**, not a server route:

```
app/(admin)/admin/emails/page.tsx:96   useCollection("integrations")     → getDocs (firebase/firestore)
app/(admin)/admin/settings/page.tsx:310 subscribe<Integration>("integrations", …) → onSnapshot
```

`lib/firebase/firestore.ts` imports `onSnapshot`/`updateDoc` from `firebase/firestore`; `hooks/useCollection.ts`
imports `where`/`orderBy` from the same package. These are **browser** calls.

**Consequence:** the moment an admin opens Settings or Emails, the browser holds every Google
service-account private key in the project plus the Gmail App Password. Firestore rules cannot
redact individual fields — `allow read` returns the whole document. Any XSS on the admin surface, a
malicious extension, or a shared machine's devtools exposes the entire cloud credential set.

This is an architecture problem, not a rules typo. Two ways out:

1. **Move secrets to Secret Manager** and keep only non-secret metadata (`provider`, `enabled`,
   `siteUrl`, `propertyId`, `user`, `folderId`) in `/integrations`. Server-side functions already
   read this collection via Admin SDK, so they can be switched to Secret Manager with no API change.
2. **Split the collection** — `/integrations` public-safe metadata, `/integrations-secrets/{id}`
   `allow read, write: if false` (server-only). Dashboard writes go through a callable function that
   never returns the secret back.

Option 1 is better; option 2 is smaller. Either way, do not leave plaintext keys client-readable.

### F2 — HIGH: any signed-in user can overwrite public forum content

`firestore.rules:35-37` defines:

```
function translationOnly() {
  return request.resource.data.diff(resource.data).affectedKeys().hasOnly(['lang', 'translations']);
}
```

Applied at `:232` (threads) and `:246` (replies) as `isAuth() && (reactionOnly() || translationOnly())`.

The `affectedKeys()` check constrains **which keys** change — but places **no restriction on the
values**. Any authenticated forum account (email/password self-signup, no domain check) can call
`update("forum", anyThreadId, { translations: { es: { title: "...", content: "..." } } })` on
**anyone's thread** and replace what Spanish visitors read on a public page.

React escapes strings, so this is **not XSS**. It is stored content spoofing / defacement on a
public surface, available to the lowest-privilege account on the site.

This is genuinely needed for `ensureThreadTranslated` (`forum-list.tsx:112`), which runs client-side
for readers. The fix is to stop letting the client be the writer:

- **Preferred:** move translation persistence into a callable function (`translateThread`), which the
  client invokes. Rules then make `translations` admin-only. Cost: one callable round trip.
- **Cheaper:** constrain the payload in rules — verify `translations` is a map whose keys are in
  `['es','en']`, that each entry has only `title`/`content`/`excerpt` string fields of bounded length,
  and that `lang` is unchanged. Tedious in rules but removes arbitrary overwrite.

Note the same helper means a malicious user can also flip `lang`, which changes which variant the
site treats as the source language.

### F3 — ✅ FIXED 2026-11-30: non-admin forum image uploads were denied

> **The shipped rule is stricter than the suggestion at the end of this section.**
> The suggestion would let any signed-in user write anywhere under `forum/` —
> including over another poster's object. A second user re-uploading the first
> user's path returned **200** in the emulator, so that form is genuinely
> exploitable. See the resolution note at the end of this finding.

`storage.rules` has exactly three matches: `blog/**` (public read, admin write), `landing-pages/**`
(public read, admin write), and a catch-all `allow read, write: if isAdmin()`.

Public forum posters upload to a path **not covered by either public match**:

```
app/(marketing)/forum/forum-list.tsx:227   uploadImage(file, "forum/new")
```

That resolves to `forum/new/<timestamp>_<name>`, which falls through to the catch-all → **write
denied** for every non-admin user. The error is caught and logged (`console.error("Image upload
failed:", err)`) with no user-visible message, so it fails silently.

**Net effect:** a regular forum user cannot attach an image when creating a thread. The feature only
works for `@creedava.com` admins, which is not the audience it was built for.

Fix — add a bounded public match:

```
match /forum/{allPaths=**} {
  allow read: if true;
  allow write: if isAuth()
                && request.resource.size < 10 * 1024 * 1024
                && request.resource.contentType.matches('image/.*');
}
```

Keep it authenticated (not fully public) so anonymous upload abuse is not opened up. Note that
`getDownloadURL` issues tokenised URLs, so already-uploaded images render for the public regardless
of the read rule — the read side is not the blocker; the write side is.

#### Resolution — what actually shipped

``` 
match /forum/{allPaths=**} {
  allow read: if true;          // threads are public in Firestore too
  allow write: if isAdmin();
}

match /forum/new/{userId}/{fileName} {
  allow create: if isAuth()
    && request.auth.uid == userId
    && request.resource.size < 10 * 1024 * 1024
    && request.resource.contentType.matches('image/.*');
}
```

The uploader's uid is now part of the path — `forum-list.tsx` uploads to
`forum/new/${user.uid}`, not `forum/new` — so "write into another poster's
folder" is **unrepresentable**, not merely denied. `create` alone (no
`update`/`delete` for non-admins) means no one can replace or remove an existing
object. The admin forum page keeps the flat `forum/new/<file>` path, which the
parent `isAdmin()` grant still covers.

**Verified, not assumed:** new `scripts/storage-rules-check.mjs`
(`npm run smoke:emulator:storage-rules`, wired into `check:preflight`) makes real
authenticated REST uploads against the Storage emulator. **12/12 assertions
pass**, covering the upload succeeding, anonymous refusal, cross-user folder
refusal, cross-user overwrite refusal, non-image refusal, >10 MB refusal,
non-admin refusal on `blog/` and on an existing thread folder, admin writes on
both paths, and public reads of both buckets.

**Deployed 2026-11-30.** Released ruleset `4ec920fb`, read back from
`firebaserules.googleapis.com` and matched against this file. `curl` without a
token is not a usable probe — the Storage REST API answers `401` even for
`allow read: if true`.


### F4 — MEDIUM: unauthenticated create on `/analytics` and `/bookings`

Both allow `create` with **no `request.auth` requirement**:

```
match /analytics/{docId} { allow create: if <shape checks>;  … }
match /bookings/{bookingId} { allow create: if <shape checks>; … }
```

The shape checks are good and were recently tightened (`eventType` + `page`, `size() <= 15`). But
nothing in the rule asserts App Check. `request.app` is available in Firestore rules and this file
does not use it. The comment at `:195` states "App Check (reCAPTCHA Enterprise) is the primary
abuse-prevention layer" — that layer is therefore **assumed, not enforced**.

Anyone with the public web API key can script unlimited writes into `/analytics`, each a billable
document write with no cleanup path. Same for `/bookings`.

Fix: add `&& request.app != null` to both `create` clauses **after** confirming App Check is enforced
in the Firebase console for Firestore. If App Check is not currently enforced, enabling it is the
prerequisite — adding the rule first would break the live site for real users.

### F5 — LOW: reactions are unvalidated

`reactionOnly()` (`:32-34`) permits any authenticated user to write `likes` and `likedBy` with any
values — `likes: 999999`, or a `likedBy` array containing arbitrary UIDs. No increment check, no
"likedBy must contain the caller" check.

Display-only today, so cosmetic. Worth tightening only if likes ever influence ranking.

### F6 — LOW: `/blog` has no reader-level translation path

`ensureBlogTranslated` (`lib/firebase/translate.ts:258`) does a **client-SDK** `update("blog", …)`,
but `/blog` is `allow write: if isAdmin()` (`:46`) and has no `translationOnly` branch.

Today this is inert: `ensureBlogTranslated` has **no call sites**. `translateBlogInBackground` is only
invoked from the admin blog page, where `isAdmin()` holds. It is a latent trap — wiring it to a
public page would fail silently exactly like F3, with an AI call burned on every view.

### F7 — LOW (cost, inferred): anonymous translation attempts never persist

`forum-list.tsx:208` calls `translateThreadInBackground` from a public page. For an anonymous visitor
`isAuth()` is false, so the `update("forum", …)` is denied and the translation is never stored. The
next visitor re-runs the AI translation from scratch.

**Inferred, not measured** — I did not observe production request volume. If Spanish-locale traffic
to `/forum` is non-trivial, this is a recurring AI spend with zero persistence. Resolving F2 by
routing translation through a callable fixes this at the same time.

### F8 — INFO: `forumProfiles` accepts arbitrary fields

`create` checks `uid == request.auth.uid` and `update` prevents `uid` reassignment (both correct
after the recent fix), but neither validates the field shape. A user can add any field — including
`role: "admin"`. Harmless **today** because no rule reads a profile role; any future
`isAdmin()` extension that consults profiles would be immediately exploitable. Consider an explicit
allowed-field set.

---

## Verified correct — no action

| Area | Rule | Confirmation |
|---|---|---|
| Default deny | `match /{document=**} { allow read, write: if false; }` | Present, last, and not overridden |
| `isAdmin()` | `email != null && email_verified == true && matches('.*@creedava[.]com$')` | Correct — closes the self-registered-claim hole |
| Forum author binding | `create: authorId == request.auth.uid` | Present on both `forum` and `forumReplies` |
| Author reassignment | `keepsAuthor()` | Prevents handing a post to another account |
| `satisfaction-tokens` | `get` public, `list` admin-only | Correct — token is the bearer credential; enumeration closed |
| `contact-submissions` | `create: if false` | Correct — legacy intake path sealed |
| `analytics` shape | `eventType` + `page`, ≤15 fields | Matches what `trackEvent` actually writes |
| `bookings` shape | name/email/`service` typed + bounded | Correct, incl. bracket notation for the reserved word |
| CRM + secrets collections | `isAdmin()` | Right rule — see F1 for the separate exposure problem |

---

## Verified collection inventory

Live `/integrations` documents (20 total, all `enabled: true`): `email`, `gemini`, `google-ads`,
`google-analytics`, `google-business`, `google-calendar`, `google-drive`, `google-sheets`,
`search-console`, `seo-agent`, `web-search`, `webhooks`, plus 8 legacy docs keyed by random ID
(duplicates of the named ones — `01kuRtMie…`, `BwVq8XkG…`, `C2phA3jy…`, `PSj85za9…`, `XBGuSaE1…`,
`YqEeutI97…`, `ZslBrMx7…`, `pce5ByGE…`).

⚠️ **The legacy duplicates carry the same `serviceAccountKey` payloads.** They are not importable by
the code (`getIntegrationConfig` reads the doc ID first, then falls back to a `where("provider", "==", …)`
query), but they **are** returned by `useCollection("integrations")` — so F1 is worse than the 12
named docs suggest: 20 key payloads per admin page load. Deleting the legacy duplicates is a cheap
partial mitigation while F1 is being fixed.

---

## Recommended order

| # | Action | Risk of change | Approval |
|---|---|---|---|
| 1 | Delete the 8 legacy duplicate `integrations` docs | Low — code prefers doc IDs | **Yes** — production data |
| 2 | Move secrets to Secret Manager, strip from `/integrations` (F1) | Medium — touches the admin settings UI + function config reads | **Yes** |
| 3 | Add a bounded `forum/**` write match to `storage.rules` (F3) | Low — restores a broken feature | ✅ **done** — stricter uid-scoped form |
| 4 | Route translation writes through a callable, make `translations` admin-only (F2 + F7) | Medium — client change | **Yes** |
| 5 | Confirm App Check enforcement, then add `request.app != null` (F4) | Medium — can break writes if App Check is off | **Yes** |
| 6 | Validate the `reactionOnly` payload (F5) | Low | No |
| 7 | Add an allowed-field set to `forumProfiles` (F8) | Low | No |

**Item 3 is done and deployed** (2026-11-30, uid-scoped form, 12/12 emulator
assertions, released ruleset `4ec920fb` read back from the live API).

Nothing else above was applied. Every remaining item changes rules, production
data, or a client write path.

---

## What this audit did NOT verify

- **App Check enforcement state** could not be read — the Firebase Management API returned 404 for
  the apps listing with this token. F4's prerequisite is therefore unconfirmed.
- **No rule was executed against the emulator.** All findings come from reading the rules against
  real client-SDK call sites. The emulator security smoke script (`scripts/emulator-security-smoke.mjs`)
  exists and should be run to confirm F2 and F3 empirically before either is closed.
- **Storage bucket contents were not listed** (empty listing returned, access unclear). F3 is derived
  from the path the code writes, not from observed objects.
- **Whether exploitation has already happened** was not investigated — no audit logs or App Check
  metrics were reviewed.

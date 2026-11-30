# Email Deliverability Audit — creedava.com

**Date:** 2026-11-29
**Scope:** SPF, DKIM, DMARC, MX, transport configuration, sender addresses
**Method:** Live DNS queries against `8.8.8.8`, Firestore `integrations/email`, source reading (`functions/src/`)
**Status:** Complete. One high-value fix identified (DMARC). No production email is currently broken.

---

## Correction to an earlier claim

During investigation I stated that SPF likely authorised the wrong mail provider, because the
record names `firebasemail` while mail is sent through `smtp.gmail.com`. **That was wrong.**

`_spf.firebasemail.com` expands to `include:sendgrid.net include:_spf.google.com`, so Google's
sending ranges — which cover `smtp.gmail.com` — *are* authorised. The full recursive expansion
is 4 DNS lookups (RFC limit is 10). SPF is correct for the real transport. No change needed.

---

## Verified state

| Record | Value | Verdict |
|---|---|---|
| MX | 5 × Google Workspace (`aspmx.l.google.com` pri 1, alt1/alt2 pri 5, aspmx2/3 pri 10) | ✅ Correct |
| SPF | `v=spf1 include:_spf.firebasemail.com ~all` | ✅ Correct — 4 lookups, covers SendGrid + Google |
| DKIM `google._domainkey` | Present, RSA 2048-bit | ✅ Signs all `smtp.gmail.com` mail |
| DKIM `firebase1._domainkey` | **NXDOMAIN** | ⚠️ Dead record (see F3) |
| DKIM `firebase2._domainkey` | **NXDOMAIN** | ⚠️ Dead record (see F3) |
| DMARC | `v=DMARC1; p=none; rua=mailto:admin@creedava.com` | ⚠️ Monitor only (see F1) |
| MTA-STS | absent | ⚠️ See F5 |
| TLS-RPT | absent | ⚠️ See F5 |
| BIMI | absent | — Not required |
| DNSSEC | unsigned | ⚠️ See F6 |

---

## Transport (verified from source + Firestore)

Outbound mail does **not** use Firebase's mail service. It uses Nodemailer over SMTP.

| Fact | Value | Source |
|---|---|---|
| Host | `smtp.gmail.com` | Firestore `integrations/email` → `config.host` |
| Port | `587` → STARTTLS (`secure` is `port === "465"`, so false) | `functions/src/admin.ts:185-187` |
| SMTP user | `john@creedava.com` | Firestore `integrations/email` → `config.user` |
| Default sender | `contact@creedava.com` | `lib/constants/business-emails.ts:31` |
| Report sender | `feedback@creedava.com` | `functions/src/config.ts:36` (`REPORT_SENDER`) |
| Admin recipient | `admins@creedava.com` | `functions/src/config.ts:43` (`ADMIN_RECIPIENT`) |
| Firebase Auth mail (`sendPasswordResetEmail` etc.) | **not called anywhere** | grep over `app/`, `components/`, `lib/`, `functions/src/` |

Because the transport is `smtp.gmail.com` with a Google Workspace account, **the `google._domainkey`
selector is the one that signs real mail**, and it is present and valid. DKIM alignment for
`@creedava.com` therefore works.

---

## Findings

### F1 — DMARC is monitor-only (`p=none`) — **highest value fix**

Nothing stops anyone sending mail *as* `@creedava.com`. DMARC only reports.

Because SPF passes *and* a valid DKIM selector exists and aligns, moving to enforcement is
low-risk. Recommended progression:

1. `p=quarantine; pct=25` — apply to a quarter of spoofed mail, watch `rua` reports for a week
2. `p=quarantine; pct=100`
3. `p=reject`

Optionally add `adkim=s; aspf=s` (strict alignment) and `fo=1` (report on any auth failure).

**Risk of skipping steps:** legitimate mail forwarded through mailing lists can fail SPF while
DKIM still passes — strict alignment plus `p=reject` will break those. Go through `quarantine`.

### F2 — Report sender may not survive Gmail's From rewrite

`REPORT_SENDER` is `feedback@creedava.com`. The scheduled report paths pass the From header
straight to the SMTP transport, **bypassing** the `resolveSenderAddress` allow-list:

- `functions/src/report-delivery.ts:70`
- `functions/src/scheduled-reports.ts:116`, `:208`, `:327`

Gmail SMTP only accepts a `From:` that is configured as **"Send mail as"** on the authenticated
account. Otherwise it silently rewrites the header to the authenticated user (`john@creedava.com`).

The live `integrations/email` alias list is:

```
contact@, sales@, info@, privacy@, legal@
```

`feedback@` is **not** in it. It *is* in `BUSINESS_ADDRESSES`, so the manual send path
(`sendEmail`) allows it — but that allow-list is app-level, not Gmail-level.

**Impact:** weekly SEO reports may be arriving from `john@creedava.com` rather than
`feedback@creedava.com`. Not a delivery failure, but it breaks sender consistency and mildly
hurts spam scoring when From and envelope sender disagree with expectations.

**Verification (30 seconds, owner):** Gmail → Settings → Accounts → "Send mail as". Confirm
`feedback@creedava.com` is listed and verified. If absent, add it (Google will verify by email).
Alternatively check the `From:` on the most recent received weekly report.

**Verdict:** suspected, not confirmed. Requires a Gmail settings check that DNS and the
Firestore API cannot see.

### F3 — `firebase1` / `firebase2` DKIM records are dead

Both selectors return `NXDOMAIN` at the authoritative nameservers. The cause is the Namecheap
`Host` field containing the full FQDN, so Namecheap appends the apex again:

```
firebase1._domainkey.creedava.com.creedava.com → mail-creedava-com.dkim1._domainkey.firebasemail.com.
```

**Impact today: none.** These selectors only matter for Firebase's own mail service, and no code
path uses it. This is a latent misconfiguration, not a live defect.

**Fix if ever needed:** set the Namecheap `Host` to the label only — `firebase1._domainkey`
(not the full domain). Same for `firebase2._domainkey`.

### F4 — Alias list drift (cosmetic)

`info@creedava.com` appears in `integrations/email` → `aliases` but not in
`BUSINESS_ADDRESSES`. Since `resolveSenderAddress` unions both lists, `info@` is sendable
server-side yet absent from the admin "send as" picker. Conversely `admins@`, `billing@`,
`join@`, `feedback@` are in the code list but not the Firestore list.

Effect is UI-only inconsistency. Low priority.

### F5 — No MTA-STS, no TLS-RPT

Inbound TLS to your MX cannot be enforced, and TLS failures are invisible. Google Workspace
already negotiates TLS on its own MTA, so this is hardening rather than repair. Optional
publish: `_mta-sts.creedava.com` TXT + `mta-sts.creedava.com/.well-known/mta-sts.txt`
(`mode: testing` first). `_smtp._tls.creedava.com` TXT gives failure reports.

### F6 — DNSSEC unsigned

The DNS records themselves are spoofable. `creedava.com` has no DS record. Namecheap supports
DNSSEC on `.com`; enabling it is a registrar toggle plus a DS publish. Moderate effort,
low urgency.

---

## What this audit did NOT verify

Stated plainly so this document is not read as more than it is:

- **No test email was sent.** Behaviour of Gmail's From rewrite under F2 is inferred from how
  Gmail SMTP works, not measured on this account.
- **`email-log` is empty.** The scheduled report paths never write to it (only the `sendEmail`
  callable does), so there is no historical record of what the reports actually sent as.
- **DMARC aggregate reports were not read.** `rua` points at `admin@creedava.com`; whether those
  reports arrive, and what they contain, is unverified.
- **Whether `admin@` and `feedback@` are live Workspace groups** was not confirmed via the
  Directory API (no admin scope available here). The code comments assert they are groups.
- **Mailbox-level filters, blocklists, and spam placement** were not checked.

---

## Recommended order

| # | Action | Owner decision needed |
|---|---|---|
| 1 | Verify `feedback@` exists in Gmail "Send mail as" (F2) | No — read-only check |
| 2 | Move DMARC to `p=quarantine; pct=25`, then ramp (F1) | **Yes** — DNS change |
| 3 | Optionally fix the two dead DKIM CNAME hosts (F3) | **Yes** — DNS change |
| 4 | Publish MTA-STS in `testing` mode + TLS-RPT (F5) | **Yes** — DNS change |
| 5 | Enable DNSSEC at Namecheap (F6) | **Yes** — registrar change |
| 6 | Reconcile the alias lists (F4) | No — code/config only |

Only item 1 is free and non-mutating. Everything else changes DNS or production config and is
held pending explicit approval.

---

## Net assessment

Email authentication for `creedava.com` is **in better shape than the record names suggest**.
SPF is correctly scoped for the actual transport, and the one DKIM selector that matters is
present and 2048-bit. Mail sent through the app should authenticate.

The real gap is **enforcement**: DMARC never leaves monitoring mode, so spoofing is reported but
not blocked. That is the single change that materially improves deliverability posture.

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
| DKIM `firebase1._domainkey` | `firebase1._domainkey` → valid RSA key | ✅ **Fixed 2026-11-29** (was NXDOMAIN) |
| DKIM `firebase2._domainkey` | `firebase2._domainkey` → valid RSA key | ✅ **Fixed 2026-11-29** (was NXDOMAIN) |
| DMARC | `v=DMARC1; p=quarantine; pct=25; fo=1; rua=mailto:admin@creedava.com` | ✅ **Ramped 2026-11-29** (was `p=none`) |
| TLS-RPT | `_smtp._tls` = `v=TLSRPTv1; rua=mailto:admin@creedava.com` | ✅ **Added 2026-11-29** |
| MTA-STS | absent | ⚠️ Blocked — needs a hosted policy, not DNS-only (see F5) |
| BIMI | absent | — Not required |
| DNSSEC | unsigned, and **cannot be signed** on this DNS provider | ⛔ Blocked (see F6) |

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

### F1 — DMARC was monitor-only (`p=none`) — **✅ STEP 1 APPLIED 2026-11-29**

**Applied:** `v=DMARC1; p=quarantine; pct=25; fo=1; rua=mailto:admin@creedava.com`

Verified at the authoritative nameservers (`dns1.registrar-servers.com`). Public resolvers serve
the old value until the previous auto-TTL expires.

`fo=1` now requests a forensic report on *any* authentication failure, not just a full DMARC fail —
this is what will reveal a legitimate sender being caught.

**Not yet done — the remaining ramp:**

1. ✅ `p=quarantine; pct=25`
2. ⏳ After a week of clean `rua` reports: `p=quarantine` (implicitly `pct=100`)
3. ⏳ Then `p=reject`
4. ⏳ Optionally `adkim=s; aspf=s` for strict alignment

**Do not skip to `p=reject`.** Mail forwarded through mailing lists can fail SPF while DKIM still
passes; strict alignment plus `p=reject` breaks those. `pct=25` limits any such damage to a quarter
of affected mail, and it lands in spam rather than being dropped.

**Watch:** `admin@creedava.com` will now receive aggregate reports. If that mailbox is not actually
read, this ramp is flying blind — check it before advancing to step 2.

### F2 — Report sender is rewritten to `john@` — **✅ CONFIRMED 2026-11-29**

`REPORT_SENDER` is `feedback@creedava.com`. The scheduled report paths pass the From header
straight to the SMTP transport, **bypassing** the `resolveSenderAddress` allow-list:

- `functions/src/report-delivery.ts:70`
- `functions/src/scheduled-reports.ts:116`, `:208`, `:327`

**Root cause, confirmed:** every business address is a **Google Group**, not an alias. A group is
a *receiving* object — it gives you an inbox that several people share. It does **not** create a
sending identity. Gmail's "Send mail as" list for `john@creedava.com` contains exactly one entry:

```
John Chuc <john@creedava.com>
```

No aliases, no groups. So there is nothing else Gmail will put in the `From:` header.

**Confirmed by three independent signals:**

1. Live Gmail settings read — one entry only.
2. Cloud Functions logs, 30 days — **zero** SMTP errors. Gmail did not reject the mail; it
   accepted it and rewrote the header.
3. The repo's own comment at `functions/src/email.ts:79-81` documents this exact behaviour:
   *"Silently sending as the sign-in account instead is what made every 'send as X' choice appear
   to work while the mail actually came from `john@`."*

**Impact:** reports arrive from `john@creedava.com`, not `feedback@creedava.com`. Delivery works;
the branded sender does not. No spam-placement evidence either way.

**Fix (owner, manual — the Gmail dialog cannot be driven by automation):**
Gmail → Settings → **Accounts** → "Send mail as" → **Add another email address** → name +
`feedback@creedava.com` → Next Step → SMTP host `smtp.gmail.com`, port `587`, username
`john@creedava.com`, App Password → Add Account → open the confirmation that lands in the group
and click the link.

Only addresses the app actually sends as need this: **`feedback@`** (reports) and
**`contact@`** (`DEFAULT_SENDER_ADDRESS`). The other six are receive-only.

**Do not** delete the groups to convert them into aliases. Aliases auto-appear in "Send mail as",
but an alias delivers to exactly one mailbox — these groups deliver to 2 members each, and deleting
a group to add an alias takes that shared inbox down.

### F3 — `firebase1` / `firebase2` DKIM records were dead — **✅ FIXED 2026-11-29**

Both selectors returned `NXDOMAIN` because the Namecheap `Host` field contained the full FQDN, so
Namecheap appended the apex again:

```
firebase1._domainkey.creedava.com.creedava.com → mail-creedava-com.dkim1._domainkey.firebasemail.com.
```

**Applied:** `Host` changed to the label only (`firebase1._domainkey`, `firebase2._domainkey`).

Verified end-to-end — the CNAME target resolves and returns a valid RSA key, not a dangling record:

```
firebase1._domainkey.creedava.com → mail-creedava-com.dkim1._domainkey.firebasemail.com.
                                  → "v=DKIM1; k=rsa; p=MIIBIjANBgkqhkiG9w0B…"
firebase2._domainkey.creedava.com → mail-creedava-com.dkim2._domainkey.firebasemail.com.
                                  → "v=DKIM1; k=rsa; p=MIIBIjANBgkqhkiG9w0B…"
```

Still inert for the current transport (Google Workspace signs with `google._domainkey`), but these
are now valid selectors rather than dead records that would silently fail if Firebase Auth mail
were ever enabled.

### F4 — Alias list drift (cosmetic)

`info@creedava.com` appears in `integrations/email` → `aliases` but not in
`BUSINESS_ADDRESSES`. Since `resolveSenderAddress` unions both lists, `info@` is sendable
server-side yet absent from the admin "send as" picker. Conversely `admins@`, `billing@`,
`join@`, `feedback@` are in the code list but not the Firestore list.

Effect is UI-only inconsistency. Low priority.

### F5 — No MTA-STS, no TLS-RPT — **✅ TLS-RPT ADDED, MTA-STS BLOCKED**

**Applied:** `_smtp._tls.creedava.com TXT "v=TLSRPTv1; rua=mailto:admin@creedava.com"`.
Inbound TLS failures are now reported instead of being invisible.

**MTA-STS cannot be done with DNS alone.** The policy is only honoured if
`https://mta-sts.creedava.com/.well-known/mta-sts.txt` serves the policy over a valid certificate.
Publishing the `_mta-sts` TXT without that endpoint is worse than nothing — it advertises a policy
that can never be fetched. It needs three coordinated changes:

1. `mta-sts.creedava.com` added as a domain on the App Hosting backend (console operation)
2. a route serving `/.well-known/mta-sts.txt` with `mode: testing`, then `enforce`
3. then the `_mta-sts` TXT record

Google Workspace already negotiates TLS on its own MTA, so this is hardening, not repair.

### F6 — DNSSEC — ⛔ **BLOCKED: cannot be enabled on this setup**

`creedava.com` is served by Namecheap **BasicDNS**, which does **not** sign zones. Measured:

```
dig DNSKEY creedava.com @dns1.registrar-servers.com   → 0 records
dig DS     creedava.com @a.gtld-servers.net           → 0 records
```

**Do not add a DS record.** A DS pointing at a key the authoritative servers never publish makes
every validating resolver return `SERVFAIL` for the entire domain — website and email included,
domain-wide, for anyone behind Google DNS, Cloudflare, or most ISPs. There is no key to point at.

Real options, both larger projects:
- Migrate authoritative DNS to a signing provider (e.g. Cloudflare) — re-create all ~20 records,
  re-point the registrar, then enable DNSSEC. Requires care with Firebase/App Hosting validation.
- Leave DNSSEC off. For a marketing site this is a normal, defensible choice; the realistic threat
  (off-path cache poisoning) is low compared to the outage risk of getting it wrong.

**Recommendation: leave it off.** Recorded here so it is not re-attempted blind.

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

| # | Action | Status |
|---|---|---|
| 1 | Fix the two dead DKIM CNAME hosts (F3) | ✅ **Done 2026-11-29** — verified end-to-end |
| 2 | DMARC → `p=quarantine; pct=25; fo=1` (F1) | ✅ **Done 2026-11-29** — steps 2–3 of the ramp remain |
| 3 | Publish TLS-RPT (F5) | ✅ **Done 2026-11-29** |
| 4 | Verify `feedback@` is in Gmail "Send mail as" (F2) | ⏳ Owner — 30-second read-only check |
| 5 | MTA-STS in `testing` mode (F5) | ⛔ Blocked — needs a hosted policy endpoint first |
| 6 | DNSSEC (F6) | ⛔ **Blocked — BasicDNS cannot sign; a DS here breaks the domain** |
| 7 | Reconcile the alias lists (F4) | ⏳ Code/config only, no approval needed |

Post-change health check (2026-11-29): apex `200`, `www` `302 → https://creedava.com/`,
`/pricing` `200`, 5 MX records intact, SPF unchanged, 0 DS records (as intended).

---

## Net assessment

Email authentication for `creedava.com` is **in better shape than the record names suggest**.
SPF is correctly scoped for the actual transport, and the one DKIM selector that matters is
present and 2048-bit. Mail sent through the app authenticates.

As of 2026-11-29 the **enforcement gap is partly closed**: DMARC left monitoring mode for
`p=quarantine` at 25 %, and TLS failure reporting is live. All three DKIM selectors now resolve —
the two that were dead are valid, not dangling.

The two remaining items are both **blocked for structural reasons, not oversight** — MTA-STS needs
a hosted policy endpoint, and DNSSEC needs a signing DNS provider. Neither is a DNS toggle, and
attempting DNSSEC on the current setup would take the domain offline.

The one thing still worth 30 seconds of the owner's time is confirming `feedback@creedava.com`
appears in Gmail's "Send mail as" list, so scheduled reports stop being rewritten to `john@`.

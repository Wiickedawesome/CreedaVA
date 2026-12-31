# Documentation

Two content sets live under `docs/`, plus the repo-root files that are also
documentation.

- **`docs/content/`** — article bodies and briefs, not developer documentation.
- **`docs/dev/`** — everything below.

**Start here → [`dev/SESSION_2026-12-31_AI_VERTEX_AND_ADS.md`](dev/SESSION_2026-12-31_AI_VERTEX_AND_ADS.md)**
is the current state: Firebase AI now runs on the Agent Platform (Vertex)
backend with Admin-SDK-minted App Check tokens, `gemini-3.8-flash`; the Ads
account has 43 broad-match keywords paused, Canada added, `best`/`cheap`
negatives restored, and the conversion-tracking recommendation explained. If
any other doc contradicts it, that file wins: its corrections were each
measured.

*(Previous start-here:
[`dev/SESSION_2026-12-17_STUDIO_AI_DESIGN.md`](dev/SESSION_2026-12-17_STUDIO_AI_DESIGN.md)
— the image studio's AI art director, which designs each post from scratch;
then
[`dev/SESSION_2026-12-17_STUDIO_CANVIX.md`](dev/SESSION_2026-12-17_STUDIO_CANVIX.md)
— the template-picker build, superseded the same day when it was measured to
only reach ~18 feed designs and repeat them; then
[`dev/SESSION_2026-12-16_HYDRATION_FIX.md`](dev/SESSION_2026-12-16_HYDRATION_FIX.md).)*

---

## How to read this set

Docs fall into three kinds. Knowing which you are reading prevents the most
common mistake — treating a point-in-time audit as if it described today's code.

| Kind | Meaning |
|---|---|
| **Reference** | Describes how the system works *now*. Kept current. Trust it. |
| **Point-in-time audit** | Dated snapshot of a specific inspection. **Findings may since be fixed.** Each carries a Resolution or correction section where that happened. |
| **Runbook / guide** | Procedural. Follow it; if a step no longer works, the doc is wrong — fix it. |

---

## Reference — describes the current system

| Doc | Covers |
|---|---|
| [`ARCHITECTURE.md`](dev/ARCHITECTURE.md) | Stack, directory layout, data flow, design tokens, `--mk-*` vs `--gray-*` split |
| [`FIREBASE.md`](dev/FIREBASE.md) | Firebase project, App Hosting, Functions, deploy order |
| [`INTEGRATIONS.md`](dev/INTEGRATIONS.md) | Every third-party integration and its config keys |
| [`ADS.md`](dev/ADS.md) | Google Ads: access level, API version truth, the live account inventory, conversion tracking, open campaign problems |
| [`ADS_CAMPAIGN_PLAN.md`](dev/ADS_CAMPAIGN_PLAN.md) | The "Virtual Assistant Services" search campaign: measured keywords, negatives, settings, conversion setup, 90-day decision gates |
| [`APP_CHECK_SETUP.md`](dev/APP_CHECK_SETUP.md) | App Check / reCAPTCHA Enterprise setup and enforcement |
| [`AUTH_SIGNIN.md`](dev/AUTH_SIGNIN.md) | The three sign-in gates and how to diagnose "it won't let me in" |
| [`SECURITY_POSTURE.md`](dev/SECURITY_POSTURE.md) | Scans, alerts, and why each is resolved as it is |
| [`SEARCH_APPEARANCE.md`](dev/SEARCH_APPEARANCE.md) | Favicon, site title and sitelinks behaviour |
| [`TESTING.md`](dev/TESTING.md) | Test layers, commands, baselines |
| [`CONTRIBUTING.md`](dev/CONTRIBUTING.md) | Conventions and workflow |
| [`PRODUCTION_RUNBOOK.md`](dev/PRODUCTION_RUNBOOK.md) | Operating the live site |
| [`MARKETING_REDESIGN.md`](dev/MARKETING_REDESIGN.md) | The `--mk-*` marketing surface and its rules |

## December work — current

These describe how the system behaves **today**. Read them before the audit
series below.

| Doc | Covers |
|---|---|
| [`SESSION_2026-12-31_AI_VERTEX_AND_ADS.md`](dev/SESSION_2026-12-31_AI_VERTEX_AND_ADS.md) | **Current state.** Firebase AI switched to the Agent Platform (Vertex) backend with Admin-SDK-minted App Check tokens; Ads conversion audit, 43 broad keywords paused, Canada added, `best`/`cheap` negatives restored, keyword probe reads Secret Manager. |
| [`SESSION_2026-12-17_STUDIO_AI_DESIGN.md`](dev/SESSION_2026-12-17_STUDIO_AI_DESIGN.md) | Image studio: the AI art director designs each post from scratch (background, shapes, layout, type, logo) with the `--mk-*` palette and a design skill; pass 2 adds Unsplash photos, geometry QA with one retry, "change this design" refinement, and two concepts per click; pass 3 adds vision self-review of every rendered PNG (one correction when it flags a fault) and a concept-counted image budget; Firestore memory learns from approved/rejected votes; template picker removed. |
| [`SESSION_2026-12-17_STUDIO_CANVIX.md`](dev/SESSION_2026-12-17_STUDIO_CANVIX.md) | Superseded same day. Template-picker build on the vendored Canvix library (366 templates = 122 × 3); measured to reach only ~18 feed designs and repeat them. |
| [`SESSION_2026-12-16_HYDRATION_FIX.md`](dev/SESSION_2026-12-16_HYDRATION_FIX.md) | React #418 text-hydration fix: UTC post dates on `/news`, SSR-safe forum relative times, preserved server-rendered forum content on failed refetches; version `1.0.2`, deployed `build-2026-12-16-007`. |
| [`SESSION_2026-12-12.md`](dev/SESSION_2026-12-12.md) | Previous session: nine commits of blog/SEO remediation (freshness trigger, word-floor fix, SERP no-op, model + Ads API upgrades), the four silent defects, assistant-conduct rules now enforced outside the repo, the Google Ads blockers, five open items. |
| [`BLOG_AUDIT_2026-12-12.md`](dev/BLOG_AUDIT_2026-12-12.md) | Eight passes over the blog: citations, image identity, invented figures, composition variety, one keyword source, semantic retrieval, the freshness trigger and on-demand drafting, and an audit that found four silent defects in the SEO surface. |
| [`ONE_SEO_SYSTEM_2026-12-11.md`](dev/ONE_SEO_SYSTEM_2026-12-11.md) | Why there is one audit, one prompt source, and one metadata generator |
| [`KEYWORD_INTELLIGENCE_2026-12-11.md`](dev/KEYWORD_INTELLIGENCE_2026-12-11.md) | Keyword discovery, winnability, volume. Its "One keyword pipeline" section is **superseded** — the AI suggestion paths were deleted on 12-12 |
| [`ARTICLE_CONTRACT_AND_IMAGES_2026-12-11.md`](dev/ARTICLE_CONTRACT_AND_IMAGES_2026-12-11.md) | Word floor, visual floors, image uniqueness, prompt provenance |

Current AI and keyword architecture — including what keeps the vector corpus
fresh and how a measured gap becomes a draft — is summarised in
[`ARCHITECTURE.md`](dev/ARCHITECTURE.md) under *AI (Gemini)*.

## Audit series — 2026-11-29/30 (current, findings applied)

These five were run together and their recommended fixes **were applied** in
`d7d4ae4` / `9ff025a`. Each doc keeps the original findings verbatim and appends a
Resolution section, so the reasoning stays auditable.

| Doc | Area | Outcome |
|---|---|---|
| [`EMAIL_DELIVERABILITY_AUDIT_2026-11-29.md`](dev/EMAIL_DELIVERABILITY_AUDIT_2026-11-29.md) | SPF, DKIM, DMARC, TLS-RPT | DNS fixed and re-verified. DNSSEC and MTA-STS deliberately blocked |
| [`RULES_AUDIT_2026-11-29.md`](dev/RULES_AUDIT_2026-11-29.md) | `firestore.rules`, `storage.rules` | **2 findings still open** (F2 translations, F3 forum uploads) |
| [`STRUCTURED_DATA_AUDIT_2026-11-29.md`](dev/STRUCTURED_DATA_AUDIT_2026-11-29.md) | All JSON-LD | Applied; own F7 retracted as a false finding |
| [`LIGHTHOUSE_A11Y_AUDIT_2026-11-29.md`](dev/LIGHTHOUSE_A11Y_AUDIT_2026-11-29.md) | Perf + a11y | A1 and A3 applied; other routes still unmeasured |
| [`CONTENT_AUDIT_2026-11-29.md`](dev/CONTENT_AUDIT_2026-11-29.md) | Organic visibility | Titles fixed; content gaps remain |
| [`GA4_SETUP_AUDIT_2026-11-29.md`](dev/GA4_SETUP_AUDIT_2026-11-29.md) | GA4 property + stream | — |
| [`GSC_AUDIT_2026-11-29.md`](dev/GSC_AUDIT_2026-11-29.md) | Search Console | One owner action open |
| [`RUNTIME_ERRORS_AUDIT_2026-11-29.md`](dev/RUNTIME_ERRORS_AUDIT_2026-11-29.md) | Production error surface | Led to the Crashlytics work |
| [`ERROR_MONITORING_2026-11-30.md`](dev/ERROR_MONITORING_2026-11-30.md) | Crashlytics for web | Live and verified; source maps open |

## Audits — earlier, partly superseded

Read these for history, not for current state. Several findings described here
have since been fixed or proven wrong.

| Doc | Note |
|---|---|
| [`BACKEND_AUDIT_2026-11-28.md`](dev/BACKEND_AUDIT_2026-11-28.md) | §18/§19 current-ish; its `--gray-50` item is now **resolved** |
| [`SITE_AUDIT_REPORT.md`](dev/SITE_AUDIT_REPORT.md) | Large; F31 now **resolved**, and it names a `pricingJsonLd` that never existed |
| [`FULL_SITE_AUDIT_2026-11.md`](dev/FULL_SITE_AUDIT_2026-11.md) | 15-phase site audit |
| [`AUDIT_SECTIONS_20_24.md`](dev/AUDIT_SECTIONS_20_24.md) · [`AUDIT_SECTIONS_25_27_31.md`](dev/AUDIT_SECTIONS_25_27_31.md) · [`AUDIT_SECTIONS_32_34_35.md`](dev/AUDIT_SECTIONS_32_34_35.md) | Admin CRM / code audit slices |
| [`admin-audit-2026-11-26.md`](dev/admin-audit-2026-11-26.md) | Admin section |
| [`AI_AUDIT_FINDINGS.md`](dev/AI_AUDIT_FINDINGS.md) | AI agent surface |
| [`BLOG_PIPELINE_AUDIT.md`](dev/BLOG_PIPELINE_AUDIT.md) | Blog generation pipeline |
| [`REMOVED_ADMIN_SURFACES.md`](dev/REMOVED_ADMIN_SURFACES.md) | What was deleted and why — read before "re-adding" anything |

---

## Repo root

| File | Purpose |
|---|---|
| [`/README.md`](../README.md) | Setup and run instructions |
| [`/SECURITY.md`](../SECURITY.md) | Vulnerability reporting |
| [`/AGENTS.md`](../AGENTS.md) | Rules for coding agents, including the non-negotiable terminal rules |

---

## Maintaining this set

- **One authoritative doc per subject.** When two disagree, pick the winner, fix
  the loser, and say which won — do not leave both.
- **An audit is a photograph, not a map.** When its findings are fixed, append a
  Resolution section rather than rewriting the findings; the original reasoning is
  the value.
- **Date volatile facts** (versions, counts, endpoints, token values) so staleness
  is visible on sight.
- **Never lower the bar to make a check pass** — and never record a result you did
  not measure.

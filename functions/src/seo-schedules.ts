/**
 * SEO Agent — schedule + callable wiring.
 *
 * Daily skill rotation (America/Belize):
 *   Mon 03:00 → onpage-audit (uses some quota for follow-ups), and rank-history at 03:30 (zero CS quota)
 *   Tue 02:00 → keyword-gaps, 03:00 → keyword-discovery (zero-impression long tail)
 *   Wed 02:00 → citation-audit, 03:00 → serp-analysis
 *   Thu 02:00 → backlinks-resources
 *   Fri 02:00 → backlinks-competitor
 *   Sat 02:00 → brand-mentions
 *   Sun 02:00 → synthesizer (Gemini-only)
 *
 * Manual trigger: `seoAgentRun` callable, admin-only.
 */

import { onSchedule } from "firebase-functions/v2/scheduler";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { runSeoAgent } from "./seo-agent";
import { GEMINI_API_KEY, UNSPLASH_ACCESS_KEY } from "./seo/params";
import { ALLOWED_ADMIN_DOMAIN, VALID_SKILLS } from "./seo/types";
import type { AgentSkill } from "./seo/types";

const REGION = "us-east4";
const TZ = "America/Belize";

// ─── Daily schedules ─────────────────────────────────

export const seoAgentMon = onSchedule(
  { schedule: "0 3 * * 1", timeZone: TZ, region: REGION, memory: "1GiB", timeoutSeconds: 540, secrets: [GEMINI_API_KEY] },
  async () => {
    await runSeoAgent({ skill: "onpage-audit", source: "scheduled" });
  },
);

// Same memory/timeout as every sibling schedule. Without them this one runs on
// the 60s default, which a Search Console sweep cannot finish — measured
// 2026-12-01: the 2026-11-30 04:30 run was still `in-progress` 42 hours later,
// because the instance was killed mid-run and never wrote a terminal status.
export const seoAgentMonRanks = onSchedule(
  { schedule: "30 3 * * 1", timeZone: TZ, region: REGION, memory: "1GiB", timeoutSeconds: 540, secrets: [GEMINI_API_KEY] },
  async () => {
    await runSeoAgent({ skill: "rank-history", source: "scheduled" });
  },
);

export const seoAgentTue = onSchedule(
  { schedule: "0 2 * * 2", timeZone: TZ, region: REGION, memory: "512MiB", timeoutSeconds: 540, secrets: [GEMINI_API_KEY] },
  async () => {
    await runSeoAgent({ skill: "keyword-gaps", source: "scheduled" });
  },
);

// Zero-impression discovery. Runs after the gap analysis because it is the only
// skill that can surface a term the site does not already rank for.
export const seoAgentTueDiscover = onSchedule(
  { schedule: "0 3 * * 2", timeZone: TZ, region: REGION, memory: "512MiB", timeoutSeconds: 540, secrets: [GEMINI_API_KEY] },
  async () => {
    await runSeoAgent({ skill: "keyword-discovery", source: "scheduled" });
  },
);

export const seoAgentWed = onSchedule(
  { schedule: "0 2 * * 3", timeZone: TZ, region: REGION, memory: "512MiB", timeoutSeconds: 540, secrets: [GEMINI_API_KEY] },
  async () => {
    await runSeoAgent({ skill: "citation-audit", source: "scheduled" });
  },
);

export const seoAgentWedSerp = onSchedule(
  { schedule: "0 3 * * 3", timeZone: TZ, region: REGION, memory: "1GiB", timeoutSeconds: 540, secrets: [GEMINI_API_KEY] },
  async () => {
    await runSeoAgent({ skill: "serp-analysis", source: "scheduled" });
  },
);

export const seoAgentThu = onSchedule(
  { schedule: "0 2 * * 4", timeZone: TZ, region: REGION, memory: "512MiB", timeoutSeconds: 540, secrets: [GEMINI_API_KEY] },
  async () => {
    await runSeoAgent({ skill: "backlinks-resources", source: "scheduled" });
  },
);

export const seoAgentFri = onSchedule(
  { schedule: "0 2 * * 5", timeZone: TZ, region: REGION, memory: "512MiB", timeoutSeconds: 540, secrets: [GEMINI_API_KEY] },
  async () => {
    await runSeoAgent({ skill: "backlinks-competitor", source: "scheduled" });
  },
);

export const seoAgentSat = onSchedule(
  { schedule: "0 2 * * 6", timeZone: TZ, region: REGION, memory: "512MiB", timeoutSeconds: 540, secrets: [GEMINI_API_KEY] },
  async () => {
    await runSeoAgent({ skill: "brand-mentions", source: "scheduled" });
  },
);

// The synthesizer is the only skill that writes blog drafts, so it is the one
// schedule that needs Unsplash: the curated pool is twelve photos and the
// article contract asks for 4–6 images per post.
export const seoAgentSun = onSchedule(
  { schedule: "0 2 * * 0", timeZone: TZ, region: REGION, memory: "1GiB", timeoutSeconds: 540, secrets: [GEMINI_API_KEY, UNSPLASH_ACCESS_KEY] },
  async () => {
    await runSeoAgent({ skill: "synthesizer", source: "scheduled" });
  },
);

// ─── Manual "Run now" callable ──────────────────────

export const seoAgentRun = onCall({ region: REGION, memory: "1GiB", timeoutSeconds: 540, secrets: [GEMINI_API_KEY, UNSPLASH_ACCESS_KEY] }, async (req) => {
  const email = req.auth?.token?.email;
  if (!email || !ALLOWED_ADMIN_DOMAIN.test(email)) {
    throw new HttpsError("permission-denied", "Admin access required.");
  }
  const skill = req.data?.skill as string | undefined;
  const force = Boolean(req.data?.force);
  const request = typeof req.data?.request === "string" ? req.data.request : undefined;
  if (!skill || !VALID_SKILLS.includes(skill as AgentSkill)) {
    throw new HttpsError("invalid-argument", `skill must be one of: ${VALID_SKILLS.join(", ")}`);
  }
  const outcome = await runSeoAgent({
    skill: skill as AgentSkill,
    source: "manual",
    userId: req.auth?.uid,
    force,
    request,
  });
  return outcome;
});

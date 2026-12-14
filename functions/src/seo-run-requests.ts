/**
 * SEO Agent — background run requests.
 *
 * A callable cannot hold a browser connection open for a 540s crawl, so it
 * does not try. `seoAgentRequestRun` writes a request document and returns in
 * milliseconds. The `onSeoRunRequested` trigger then runs the exact same
 * `runSeoAgent` path the weekly schedule uses, and appends the outcome to the
 * requester's active conversation — so the result lands even if they closed
 * the tab.
 *
 * This is the assistant's only entry point into the agent. The old
 * client-side `analyzeSEO()` (a Gemini opinion that stored nothing) is gone:
 * one audit, one engine, one set of findings.
 */

import { onDocumentCreated } from "firebase-functions/v2/firestore";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "./admin";
import { CONFIG } from "./config";
import { runSeoAgent, type RunOutcome } from "./seo-agent";
import { GEMINI_API_KEY, UNSPLASH_ACCESS_KEY } from "./seo/params";
import { ALLOWED_ADMIN_DOMAIN, VALID_SKILLS, type AgentSkill } from "./seo/types";

const REGION = "us-east4";
const REQUESTS = "agent-run-requests";
const CONVERSATIONS = "ai-conversations";

/** Request-doc status, mapped from the run outcome. */
const REQUEST_STATUS: Record<RunOutcome["status"], string> = {
  ok: "completed",
  partial: "partial",
  skipped: "skipped",
  error: "error",
  locked: "locked",
  killswitch: "disabled",
};

/** Statuses after which the request is done and the client can stop watching. */
export const TERMINAL_REQUEST_STATUSES = new Set([
  "completed",
  "partial",
  "skipped",
  "error",
  "locked",
  "disabled",
]);

const SKILL_LABELS: Record<AgentSkill, string> = {
  "onpage-audit": "On-page audit",
  "rank-history": "Rank history",
  "keyword-gaps": "Keyword gaps",
  "citation-audit": "Citation audit",
  "serp-analysis": "SERP analysis",
  "backlinks-resources": "Backlink resources",
  "backlinks-competitor": "Competitor backlinks",
  "brand-mentions": "Brand mentions",
  "keyword-discovery": "Keyword discovery",
  synthesizer: "Weekly synthesizer",
  "content-draft": "Blog draft",
};

function humanizeKey(key: string): string {
  return key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
}

/** Numeric counters only — nested objects such as `cursor` are not readable. */
function summaryCounters(summary: Record<string, unknown>): string[] {
  return Object.entries(summary)
    .filter((entry): entry is [string, number] => typeof entry[1] === "number")
    .map(([key, value]) => `${humanizeKey(key)} ${value}`);
}

export interface RunResultMessageInput {
  skill: AgentSkill;
  status: RunOutcome["status"];
  findings: number;
  summary?: Record<string, unknown>;
  error?: string;
}

/**
 * The message appended to the conversation when a run finishes.
 *
 * Pure so it can be tested without Firestore. It states measurement, not
 * causation — same tone as the lessons written by `outcome-review`.
 */
export function buildRunResultMessage(input: RunResultMessageInput): string {
  const label = SKILL_LABELS[input.skill] ?? input.skill;

  if (input.status === "locked") {
    return `**${label} did not start** — that skill was already running. Nothing was duplicated. Ask again once the current run finishes.`;
  }
  if (input.status === "killswitch") {
    return `**${label} did not start** — the SEO agent is switched off. Turn it back on in Settings, then ask again.`;
  }
  if (input.status === "error") {
    return `**${label} failed** — ${input.error || "no error detail was recorded"}. The next scheduled run will retry it.`;
  }

  const counters = summaryCounters(input.summary ?? {});
  const lines = [
    `**${label} finished** — ${input.findings} finding${input.findings === 1 ? "" : "s"} written.`,
  ];
  if (counters.length > 0) {
    lines.push("", counters.join(" · "));
  }
  if (input.status === "partial") {
    lines.push("", "The run covered part of the site; the next run continues from where it stopped.");
  }
  return lines.join("\n");
}

/** Appended here rather than answering the tool, so it survives a closed tab. */
async function appendRunResultToConversation(
  userId: string,
  content: string,
): Promise<void> {
  const snap = await db
    .collection(CONVERSATIONS)
    .where("userId", "==", userId)
    .where("active", "==", true)
    .orderBy("updatedAt", "desc")
    .limit(1)
    .get();

  const convo = snap.docs[0];
  if (!convo) return;

  await convo.ref.update({
    // arrayUnion is atomic: a concurrent chat write cannot overwrite this.
    messages: FieldValue.arrayUnion({
      role: "assistant",
      content,
      timestamp: new Date().toISOString(),
      page: "/admin",
    }),
    lastPage: "/admin",
    updatedAt: new Date(),
  });
}

/**
 * Ask the agent to run a skill in the background.
 *
 * Returns immediately. The trigger owns the run; the client watches the
 * request document for its terminal status.
 */
export const seoAgentRequestRun = onCall(
  { region: REGION, memory: CONFIG.DEFAULT_MEMORY, timeoutSeconds: 60 },
  async (req) => {
    const email = req.auth?.token?.email;
    const uid = req.auth?.uid;
    if (!email || !uid || !ALLOWED_ADMIN_DOMAIN.test(email)) {
      throw new HttpsError("permission-denied", "Admin access required.");
    }

    const skill = req.data?.skill as AgentSkill | undefined;
    if (!skill || !VALID_SKILLS.includes(skill)) {
      throw new HttpsError(
        "invalid-argument",
        `skill must be one of: ${VALID_SKILLS.join(", ")}`,
      );
    }

    // Only `content-draft` acts on one subject; the rest sweep everything, so a
    // stray keyword on those requests would be silently ignored and misleading.
    const subject =
      skill === "content-draft" && typeof req.data?.request === "string"
        ? req.data.request.trim()
        : "";

    const ref = db.collection(REQUESTS).doc();
    await ref.set({
      skill,
      source: "chat",
      status: "queued",
      requestedBy: uid,
      requestedByEmail: email,
      ...(subject ? { request: subject } : {}),
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    return { requestId: ref.id, skill, label: SKILL_LABELS[skill] };
  },
);

/**
 * Run a queued request through the same orchestrator as the schedule.
 *
 * Everything after `runSeoAgent` is best-effort: a trigger that throws is
 * retried, and a retry of a finished sweep would re-crawl the site. The guard
 * at the top plus the terminal write keep a retry from re-running.
 */
export const onSeoRunRequested = onDocumentCreated(
  {
    document: `${REQUESTS}/{requestId}`,
    region: REGION,
    memory: "1GiB",
    timeoutSeconds: 540,
    // Any skill can be requested from chat, including the synthesizer that
    // writes blog drafts — and those drafts now source images from Unsplash.
    secrets: [GEMINI_API_KEY, UNSPLASH_ACCESS_KEY],
  },
  async (event) => {
    const snap = event.data;
    if (!snap) return;

    const request = snap.data();
    if (request.status !== "queued") return;

    const skill = request.skill as AgentSkill;
    const requestedBy = typeof request.requestedBy === "string" ? request.requestedBy : "";
    // A skill that acts on one subject can be told which; chat passes a keyword
    // through so "write about insurance VAs in the US time zone" drafts that
    // phrase instead of whichever gap happens to rank first.
    const subject = typeof request.request === "string" ? request.request : undefined;

    if (!VALID_SKILLS.includes(skill)) {
      await snap.ref.set(
        {
          status: "error",
          error: `Unknown skill: ${String(request.skill)}`,
          finishedAt: new Date(),
          updatedAt: new Date(),
        },
        { merge: true },
      );
      return;
    }

    await snap.ref.set(
      { status: "running", startedAt: new Date(), updatedAt: new Date() },
      { merge: true },
    );

    let outcome: RunOutcome;
    try {
      outcome = await runSeoAgent({
        skill,
        source: "chat",
        userId: requestedBy || undefined,
        request: subject,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await snap.ref.set(
        { status: "error", error: message, finishedAt: new Date(), updatedAt: new Date() },
        { merge: true },
      );
      await appendRunResultToConversation(
        requestedBy,
        buildRunResultMessage({ skill, status: "error", findings: 0, error: message }),
      ).catch((appendErr) =>
        console.warn("[seo-run-requests] conversation append failed:", appendErr),
      );
      return;
    }

    await snap.ref.set(
      {
        status: REQUEST_STATUS[outcome.status] ?? "error",
        runId: outcome.runId,
        findings: outcome.result?.findings ?? 0,
        error: outcome.error ?? null,
        finishedAt: new Date(),
        updatedAt: new Date(),
      },
      { merge: true },
    );

    if (!requestedBy) return;

    await appendRunResultToConversation(
      requestedBy,
      buildRunResultMessage({
        skill,
        status: outcome.status,
        findings: outcome.result?.findings ?? 0,
        summary: outcome.result?.summary,
        error: outcome.error,
      }),
    ).catch((err) =>
      console.warn("[seo-run-requests] conversation append failed:", err),
    );
  },
);

/**
 * SEO Agent shared types — internal to functions/.
 * Keep parallel to lib/types/seo-agent.ts (which is consumed by the Next.js app).
 */

export type AgentSkill =
  | "onpage-audit"
  | "rank-history"
  | "keyword-gaps"
  | "citation-audit"
  | "serp-analysis"
  | "backlinks-resources"
  | "backlinks-competitor"
  | "brand-mentions"
  | "keyword-discovery"
  | "synthesizer"
  | "content-draft";

/** Runtime list, kept beside the union so the two cannot drift. */
export const VALID_SKILLS: AgentSkill[] = [
  "onpage-audit",
  "rank-history",
  "keyword-gaps",
  "citation-audit",
  "serp-analysis",
  "backlinks-resources",
  "backlinks-competitor",
  "brand-mentions",
  "keyword-discovery",
  "synthesizer",
  "content-draft",
];

/** Only Creeda staff may start or read an agent run. */
export const ALLOWED_ADMIN_DOMAIN = /^[^\s@]+@creedava\.com$/i;

export interface SeoAgentConfigDoc {
  enabled: boolean;
  killSwitch: boolean;
  autonomy: {
    content: "draft" | "execute" | "off";
    outreach: "draft" | "execute" | "off";
    metaFixes: "draft" | "execute" | "off";
    internalLinks: "draft" | "execute" | "off";
  };
  maxQueriesPerSkill: number;
  summaryRecipients: string[];
  lastRunAt?: string;
}

export const DEFAULT_AGENT_CONFIG: SeoAgentConfigDoc = {
  enabled: true,
  killSwitch: false,
  autonomy: {
    content: "draft",
    outreach: "draft",
    metaFixes: "execute",
    internalLinks: "execute",
  },
  maxQueriesPerSkill: 80,
  summaryRecipients: ["admins@creedava.com", "contact@creedava.com"],
};

/** Result returned by every skill. */
export interface SkillResult {
  status: "ok" | "partial" | "skipped" | "error";
  findings: number;
  queriesUsed: number;
  summary?: Record<string, unknown>;
  cursor?: { offset: number; nextItem?: string } | null;
  error?: string;
}

export interface SkillContext {
  runId: string;
  skill: AgentSkill;
  /** Hard cap from config — skills must abort cleanly when this is exhausted. */
  queryCap: number;
  config: SeoAgentConfigDoc;
  /**
   * A caller-supplied subject for skills that act on one thing rather than a
   * sweep — today only `content-draft`, where it names the keyword to write
   * about. Absent means "pick the best measured one".
   */
  request?: string;
  /** Resume cursor from a previous partial run, if any. */
  cursor?: { offset: number; nextItem?: string } | null;
  /** Increment after each Custom Search call; returns true while under cap. */
  consumeQuery(): boolean;
  /** How many Custom Search queries have been used so far on this run. */
  queriesUsed(): number;
  /** Soft check without consuming. */
  hasQuota(): boolean;
}

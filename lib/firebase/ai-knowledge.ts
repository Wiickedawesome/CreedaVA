/**
 * Creeda AI Knowledge — Retrieval over curated site content and live SEO state
 *
 * The assistant answers from small, verified passages instead of relying on
 * whatever the model remembers about Creeda. Three sources feed the index:
 *
 * - Curated passages for the pages that already exist (about, services, pricing,
 *   FAQ). These are the claims the marketing site makes, kept short enough to
 *   fit several in a prompt.
 * - Published blog posts, read from Firestore and cached briefly so a chat turn
 *   does not refetch the collection.
 * - Live SEO state written by the scheduled SEO agent: open findings, keyword
 *   opportunities, recent runs, and the weekly digest. This is what makes the
 *   assistant aware of current audits instead of only published copy.
 *
 * Retrieval is semantic: passages are chunked and embedded, and `/api/knowledge`
 * ranks them by cosine similarity. The keyword scorer below is kept as the
 * fallback for when that route is unavailable or the corpus has not been
 * embedded yet — it is not the primary path.
 *
 * Why the change: the keyword scorer is synonym-blind. Measured 2026-12-12,
 * "cheap offshore helper" scored 0 against "virtual assistant" because the two
 * share no tokens, and a whole 2,000-word post scored on a single matching word.
 * Chunking + embeddings fixes both.
 */

import { fetchAll, where, limit } from "@/lib/firebase/firestore";
import { loadSeoInsightSources, clearSeoCache } from "./ai-knowledge-seo";
import type { BlogPost } from "@/lib/types/content";
import type { KnowledgeCitation, KnowledgeSource } from "@/lib/types/ai";

export type { KnowledgeSource };

const POST_CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_POSTS = 40;
const MAX_POST_TEXT = 700;
const DEFAULT_RESULT_COUNT = 4;

const STOPWORDS = new Set([
  "a", "about", "an", "and", "are", "as", "at", "be", "by", "can", "could",
  "did", "do", "does", "for", "from", "get", "give", "has", "have", "help",
  "how", "i", "in", "is", "it", "me", "my", "of", "on", "or", "our", "please",
  "should", "show", "tell", "that", "the", "their", "them", "then", "there",
  "these", "they", "this", "to", "us", "was", "we", "were", "what", "when",
  "where", "which", "who", "why", "will", "with", "would", "you", "your",
]);

const STATIC_SOURCES: KnowledgeSource[] = [
  {
    id: "company",
    title: "CreedaVA — company overview",
    url: "/about",
    kind: "page",
    text: "Creeda Virtual Assistants (CreedaVA) is a Belize-based virtual assistant agency founded in 2023. Belize is the only English-speaking country in Central America, and the team is professionally bilingual in English and Spanish. Assistants work Central Time, matching US business hours. Creeda's mission is to connect Belize's skilled workforce with global businesses through dedicated, long-term remote roles.",
  },
  {
    id: "services",
    title: "CreedaVA — services",
    url: "/services",
    kind: "page",
    text: "CreedaVA provides twelve services: administrative support, executive assistance, HR and recruiting, legal support, customer service, social media management, data entry and research, bookkeeping, web and digital tasks, real estate support, insurance processing, and workflow optimization. Each engagement is staffed by one dedicated bilingual assistant rather than a shared queue.",
  },
  {
    id: "pricing",
    title: "CreedaVA — pricing and plans",
    url: "/pricing",
    kind: "page",
    text: "Creeda does not publish prices: every plan is quoted for the business. Plans are built around monthly hours, commonly 80 or 160 hours, with custom hours available. Every plan includes a dedicated assistant, English and Spanish coverage, documented processes, and support for the client's existing tools (Gmail, Outlook, Google Calendar, Shopify, WooCommerce, Salesforce, HubSpot, Slack, Notion, Asana). There is no employer overhead, no per-minute billing, and one plan produces one invoice. Setup work is quoted in writing and approved before it starts; most clients need none.",
  },
  {
    id: "process",
    title: "CreedaVA — getting started",
    url: "/contact",
    kind: "page",
    text: "Getting started takes a free consultation, then matching with an assistant, then onboarding. Most clients are fully onboarded within 5–7 business days. Onboarding documents the client's tools, naming habits, approval rules, and workflows once so they do not need to be explained again. After onboarding the assistant works the client's office hours and provides a short weekly review of what moved and what is waiting on the client.",
  },
  {
    id: "commitment",
    title: "CreedaVA — commitment, billing, and plan changes",
    url: "/faq",
    kind: "page",
    text: "An initial one-year commitment is required. After the first year the agreement continues with 30 days' written notice to end. Clients can move up or down between plans as volume changes; hours are set by the plan, not adjusted within it. Payment is accepted by major credit card, bank transfer, or recurring billing.",
  },
  {
    id: "bilingual",
    title: "CreedaVA — bilingual advantage",
    url: "/about",
    kind: "page",
    text: "Creeda assistants are fluent in English and Spanish, with no translation layer. This matters for Spanish-language inquiries, bilingual customer support, and documents that need to sound natural rather than translated. Belize is on Central Time year-round, so assistants are online during US business hours.",
  },
  {
    id: "industries",
    title: "CreedaVA — industries served",
    url: "/services",
    kind: "page",
    text: "Creeda works with agencies, small businesses, HR teams, insurance agencies, real estate teams, and legal practices. Real estate support covers listing administration, lead follow-up, transaction paperwork, deadline tracking, and portal syndication. Insurance support covers policy processing, certificates, renewals, and compliance dates. Legal support covers intake, document filing, and scheduling.",
  },
  {
    id: "ai",
    title: "CreedaVA — AI-assisted admin",
    url: "/services",
    kind: "page",
    text: "Creeda pairs dedicated human assistants with an AI-assisted admin dashboard. The AI helps draft content, summarize records, and surface what needs attention, while a named human assistant remains accountable for the work. Creeda does not use AI auto-replies or phone trees for client support.",
  },
];

let postCache: { fetchedAt: number; sources: KnowledgeSource[] } | null = null;

function tokenize(value: string): string[] {
  return value
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 2 && !STOPWORDS.has(token));
}

function stripHtml(value: string): string {
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/&[a-z]+;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function toPostSource(post: BlogPost): KnowledgeSource | null {
  if (!post.slug) return null;

  const body = stripHtml(post.content ?? "").slice(0, MAX_POST_TEXT);
  const text = [post.excerpt, body].filter(Boolean).join(" ").trim();
  if (!text) return null;

  return {
    id: `post:${post.slug}`,
    title: post.title || post.slug,
    url: `/news/${post.slug}`,
    kind: "post",
    text,
  };
}

async function loadPostSources(): Promise<KnowledgeSource[]> {
  if (postCache && Date.now() - postCache.fetchedAt < POST_CACHE_TTL_MS) {
    return postCache.sources;
  }

  try {
    const posts = await fetchAll<BlogPost>(
      "blog",
      where("status", "==", "published"),
      limit(MAX_POSTS),
    );

    const sources = posts
      .map(toPostSource)
      .filter((source): source is KnowledgeSource => source !== null)
      .sort((a, b) => a.title.localeCompare(b.title));

    postCache = { fetchedAt: Date.now(), sources };
    return sources;
  } catch (err) {
    console.warn("[Creeda AI Knowledge] Blog index unavailable:", err);
    return postCache?.sources ?? [];
  }
}

/** Drop the cached indexes. Used by tests. */
export function clearKnowledgeCache(): void {
  postCache = null;
  clearSeoCache();
}

/**
 * Rank passages by keyword overlap and return the best matches.
 *
 * Falls back to the core company pages when nothing matches, so a vague
 * question ("what do you do?") is still answered from verified copy.
 */
export function rankKnowledge(
  sources: KnowledgeSource[],
  query: string,
  maxResults = DEFAULT_RESULT_COUNT,
): KnowledgeSource[] {
  const queryTokens = [...new Set(tokenize(query))];
  if (queryTokens.length === 0) {
    return STATIC_SOURCES.slice(0, 3);
  }

  const wantsFresh = queryTokens.some((token) =>
    ["latest", "recent", "current", "today", "now", "this", "week"].includes(token),
  );

  const scored = sources
    .map((source) => {
      const titleTokens = new Set(tokenize(source.title));
      const keywordTokens = new Set(
        (source.keywords ?? []).flatMap((keyword) => tokenize(keyword)),
      );
      const bodyTokens = new Set(tokenize(source.text));
      let score = 0;

      for (const token of queryTokens) {
        if (titleTokens.has(token)) score += 3;
        else if (keywordTokens.has(token)) score += 2;
        else if (bodyTokens.has(token)) score += 1;
      }

      if (wantsFresh && source.kind === "seo") score += 2;

      return { source, score };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score);

  if (scored.length === 0) {
    return STATIC_SOURCES.slice(0, 3);
  }

  return scored.slice(0, maxResults).map(({ source }) => source);
}

/** Retrieve the passages most likely to answer `query`. */
export async function retrieveKnowledge(
  query: string,
  maxResults = DEFAULT_RESULT_COUNT,
): Promise<KnowledgeSource[]> {
  const semantic = await semanticKnowledge(query, maxResults);
  if (semantic) return semantic;

  // Fallback: local lexical ranking over the freshly-read sources. Reached when
  // the route fails, the user is not signed in, or the corpus has no vectors.
  const [postSources, seoSources] = await Promise.all([
    loadPostSources(),
    loadSeoInsightSources(),
  ]);
  return rankKnowledge(
    [...STATIC_SOURCES, ...postSources, ...seoSources],
    query,
    maxResults,
  );
}

/**
 * Ask the server to embed the query and return the nearest chunks.
 *
 * `null` means "could not answer semantically, use the fallback" — never an
 * empty array, because an empty result from a working search is a real answer
 * (nothing in the corpus matches) and must not be silently replaced.
 */
async function semanticKnowledge(
  query: string,
  maxResults: number,
): Promise<KnowledgeSource[] | null> {
  try {
    const res = await fetch("/api/knowledge", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, maxResults }),
    });
    if (!res.ok) return null;

    const body = (await res.json()) as {
      sources?: KnowledgeSource[];
      chunkCount?: number;
    };

    // A zero-chunk corpus means the backfill has not run — that is a fallback
    // case, not an answer.
    if (!body.chunkCount) return null;
    return body.sources ?? [];
  } catch {
    return null;
  }
}

/** Format passages as a numbered block the model can cite as [1], [2]… */
export function formatKnowledgeForPrompt(sources: KnowledgeSource[]): string {
  if (sources.length === 0) return "";

  const passages = sources
    .map(
      (source, index) =>
        `[${index + 1}] ${source.kind === "seo" ? "[SEO] " : ""}${source.title} (${source.url})\n${source.text}`,
    )
    .join("\n\n");

  const hasSeo = sources.some((source) => source.kind === "seo");
  const seoNote = hasSeo
    ? "\nSEO passages are live output from Creeda's SEO agent — treat them as current state, not marketing copy. Use them for site health, audits, rankings, and what to fix next."
    : "";

  return `## Verified Creeda knowledge
Use these passages when they are relevant. Every answer that relies on a passage must cite it inline as [n] using its number below — without the number the source cannot be shown to the user. Never invent a source or a fact that is not in the passages or the page data.${seoNote}

${passages}`;
}

/**
 * Keep only the sources the answer actually cited. Each citation keeps its
 * original 1-based index so inline [n] references still line up. Answers that
 * cite nothing get no sources — better empty than a claim we cannot back up.
 */
export function citedSources(
  answer: string,
  sources: KnowledgeSource[],
): KnowledgeCitation[] {
  const cited = new Set(
    [...answer.matchAll(/\[(\d+)\]/g)].map((match) => Number(match[1])),
  );

  return sources
    .map((source, index) => ({ source, index: index + 1 }))
    .filter(({ index }) => cited.has(index))
    .map(({ source, index }) => ({
      title: source.title,
      url: source.url,
      index,
    }));
}

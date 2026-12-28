/**
 * On-page audit skill (Monday).
 *
 * Crawls every URL in /sitemap.xml, parses HTML with node-html-parser, and
 * writes one onpage-audits doc per URL plus a `findings` row per issue. It
 * never writes `page-seo`: the crawl is suggestion-only, and a finding carries
 * the fix a human can choose to apply.
 *
 * Uses zero Custom Search queries — only direct HTML fetches.
 */

import { parse, HTMLElement } from "node-html-parser";
import { db } from "../admin";
import { syncFindings, type FindingInput, type FindingSuggestion } from "./findings";
import { appliesToPage } from "./page-policy";
import { loadSitemap, urlToPathKey } from "./sitemap";
import { SEO_META_LIMITS } from "./content-rules";
import type { SkillContext, SkillResult } from "./types";

const SKILL = "onpage-audit";
/**
 * Target length for a *suggested* title. Not a rule applied to existing ones.
 * Defined once in `lib/utils/ai-design-2026.ts` so the metadata generator asks
 * for the same numbers the audit measures against.
 */
const TITLE_RANGE = { min: SEO_META_LIMITS.titleMin, max: SEO_META_LIMITS.titleMax } as const;
const DESCRIPTION_RANGE = {
  min: SEO_META_LIMITS.descriptionMin,
  max: SEO_META_LIMITS.descriptionMax,
} as const;

const FETCH_TIMEOUT_MS = 15_000;
const MAX_URLS_PER_RUN = 80;

export interface AuditOutput {
  url: string;
  pathKey: string;
  score: number;
  fetchedAt: string;
  status: number;
  responseTimeMs: number;
  title: string | null;
  titleLength: number;
  metaDescription: string | null;
  metaDescriptionLength: number;
  h1Count: number;
  canonical: string | null;
  ogTags: { property: string; content: string }[];
  hreflangTags: { hreflang: string; href: string }[];
  jsonLdTypes: string[];
  internalLinks: number;
  externalLinks: number;
  imageCount: number;
  imagesMissingAlt: number;
  wordCount: number;
  /** Raw body text for meta description extraction. */
  bodyText: string;
  issues: {
    code: string;
    severity: "info" | "low" | "medium" | "high";
    message: string;
    fix?: string;
    autoFixable?: boolean;
  }[];
}

async function fetchWithTimeout(url: string): Promise<{ status: number; html: string; ms: number }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  const start = Date.now();
  try {
    const r = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": "CreedaVA-SEO-Agent/1.0 (+https://creedava.com)" },
    });
    const html = await r.text();
    return { status: r.status, html, ms: Date.now() - start };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Strip a leading UTF-8 byte-order mark.
 *
 * A BOM before the doctype makes the HTML parser treat `<head>` as body
 * content: measured, `$("head title")` returns 0 for a BOM-prefixed document
 * while `$("title")` still finds it. Every head-scoped read therefore reported
 * nothing — measured 2026-11-25, nine pages stored `title: null`,
 * `metaDescriptionLength: 0` and `canonical: null` while the body text parsed
 * correctly, because the deployed crawler received BOM-prefixed responses and
 * a local fetch of the same URL did not.
 */
function stripBom(html: string): string {
  return html.charCodeAt(0) === 0xfeff ? html.slice(1) : html;
}

/**
 * Query `<head>` first, then the whole document.
 *
 * Head-scoped selectors keep SVG `<title>` elements and inline markup out of
 * the results, which is why they are preferred. They also return nothing at all
 * when the head did not survive parsing, so the fallback keeps a real value from
 * reading as absent. `parsedNothing()` relies on this distinction: head-empty
 * is a parser problem, document-empty is a fetch problem.
 */
function inHead(root: HTMLElement, selector: string): HTMLElement[] {
  const scoped = root.querySelectorAll(`head ${selector}`);
  return scoped.length > 0 ? scoped : root.querySelectorAll(selector);
}

/**
 * Read the document title.
 *
 * `<head>` first, then the whole document, because a head that did not survive
 * parsing must not read as a missing title. Should several titles appear, the
 * longest non-empty one wins — short ones are fallbacks, not the page's title.
 * Titles nested in an `<svg>` are dropped: every logo carries one for its
 * accessible name, and they are never the page's title.
 */
function readTitle(root: HTMLElement): string | null {
  const textOf = (selector: string) =>
    root
      .querySelectorAll(selector)
      .filter((el) => !el.closest("svg"))
      .map((el) => el.textContent.replace(/\s+/g, " ").trim())
      .filter(Boolean);

  const fromHead = textOf("head title");
  const candidates = fromHead.length > 0 ? fromHead : textOf("title");
  if (candidates.length === 0) return null;
  return candidates.reduce((longest, next) => (next.length > longest.length ? next : longest));
}

/**
 * Read the meta description, skipping empty declarations.
 *
 * A page can emit more than one <meta name="description">; the first is
 * conventionally authoritative, but an empty first tag is not a missing one.
 */
function readMetaDescription(root: HTMLElement): string | null {
  const values = inHead(root, "meta[name='description']")
    .map((el) => el.getAttribute("content")?.trim() ?? "")
    .filter(Boolean);
  return values[0] ?? null;
}

/**
 * The elements that hold the page's words.
 *
 * Next.js streams suspended content AFTER the shell: `<main>` receives a loading
 * skeleton and the real markup is appended in `<div hidden id="S:n">` for the
 * client to swap in. A plain fetch never runs that swap, so scoping to `<main>`
 * alone read the skeleton — measured on /about, 0 paragraphs inside `<main>` and
 * 38 in the hidden div. Every page therefore reported `wordCount: 0`, which
 * silently disabled the `thin-content` check.
 *
 * Both sources are read, because a page can split its content between them:
 * /forum keeps its guidance prose in `<main>` and only the thread list is
 * streamed, so preferring just the streamed nodes reported 11 words for a page
 * carrying several paragraphs. Skeleton placeholders contain no text, so
 * combining the two cannot inflate the count.
 */
function contentScopes(root: HTMLElement): HTMLElement[] {
  // Only the streamed nodes outside <main>, so nothing is counted twice.
  const streamed = root
    .querySelectorAll("div[hidden][id^='S:']")
    .filter((el) => !el.closest("main"));
  const scopes = root.querySelectorAll("main").concat(streamed);
  if (scopes.length > 0) return scopes;
  // A bare fragment has no <body>; its root plays that role.
  const bodies = root.querySelectorAll("body");
  return bodies.length > 0 ? bodies : [root];
}

export function auditOne(url: string, status: number, html: string, ms: number): AuditOutput {
  const pathKey = urlToPathKey(url);
  const root = parse(stripBom(html));
  const title = readTitle(root);
  const metaDescription = readMetaDescription(root);
  const h1s = root.querySelectorAll("h1");
  const canonical =
    inHead(root, "link[rel='canonical']")[0]?.getAttribute("href")?.trim() || null;

  const ogTags: { property: string; content: string }[] = [];
  for (const el of inHead(root, "meta[property^='og:']")) {
    const property = el.getAttribute("property")?.trim();
    const content = el.getAttribute("content")?.trim();
    if (property && content) ogTags.push({ property, content });
  }

  const hreflangTags: { hreflang: string; href: string }[] = [];
  for (const el of inHead(root, "link[rel='alternate'][hreflang]")) {
    const hreflang = el.getAttribute("hreflang")?.trim();
    const href = el.getAttribute("href")?.trim();
    if (hreflang && href) hreflangTags.push({ hreflang, href });
  }

  const jsonLdTypes: string[] = [];
  for (const el of root.querySelectorAll("script[type='application/ld+json']")) {
    try {
      const parsed = JSON.parse(el.textContent);
      const items = Array.isArray(parsed) ? parsed : [parsed];
      for (const it of items) {
        const t = (it as Record<string, unknown>)["@type"];
        if (typeof t === "string") jsonLdTypes.push(t);
      }
    } catch {
      /* ignore malformed JSON-LD */
    }
  }

  const host = new URL(url).hostname;
  let internalLinks = 0;
  let externalLinks = 0;
  for (const el of root.querySelectorAll("a[href]")) {
    const href = el.getAttribute("href") || "";
    if (!href || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("tel:")) continue;
    try {
      const abs = new URL(href, url);
      if (abs.hostname === host) internalLinks++;
      else externalLinks++;
    } catch {
      /* ignore */
    }
  }

  const imgs = root.querySelectorAll("img");
  let imagesMissingAlt = 0;
  for (const el of imgs) {
    // `alt=""` is deliberate: it marks a decorative image so a screen reader
    // skips it, which is the right call for a logo sitting beside the wordmark.
    // Only an absent attribute is a defect. Counting empty values flagged the
    // site logo on all 15 pages, every week, for markup that was already correct.
    if (el.getAttribute("alt") === undefined) imagesMissingAlt++;
  }

  // Strip non-visible nodes first: .textContent includes <script> contents,
  // which would feed inline JSON-LD into bodyText (and then into meta descriptions).
  //
  // Prefer <main> and drop site chrome. Falling back to the whole <body> pulls in
  // nav, footer and skip-links; because whitespace is collapsed afterwards, those
  // labels run together ("HomeServicesPricingAbout") and then get truncated into
  // a meta description that ships live. Joining block elements with ". " keeps a
  // sentence boundary between them.
  // `clone()` is typed to return a node; element clones stay elements.
  const scopes = contentScopes(root)
    .map((scope) => scope.clone())
    .filter((scope): scope is HTMLElement => scope instanceof HTMLElement);
  for (const scope of scopes) {
    scope
      .querySelectorAll("script, style, noscript, template, nav, footer, header, form, aside")
      .forEach((el) => el.remove());
  }

  const blockText = scopes
    .flatMap((scope) =>
      scope.querySelectorAll("p, li, h1, h2, h3, h4, h5, h6, blockquote, figcaption, td, th"),
    )
    .map((el) => el.textContent.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join(". ");

  const fallbackText = scopes
    .map((scope) => scope.textContent.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join(" ");
  const text = (blockText || fallbackText).trim();
  const wordCount = text ? text.split(/\s+/).length : 0;

  const issues: AuditOutput["issues"] = [];
  let score = 100;

  /**
   * Record an issue and its penalty, unless the check does not apply here.
   *
   * Every push goes through this so the policy and the score cannot disagree:
   * an issue that is withheld must not still cost the page points.
   */
  const flag = (issue: AuditOutput["issues"][number], penalty: number) => {
    if (!appliesToPage(issue.code, pathKey)) return;
    issues.push(issue);
    score -= penalty;
  };

  if (status >= 400) {
    flag({ code: "http-error", severity: "high", message: `HTTP ${status}` }, 40);
  }
  if (!title) {
    flag({ code: "title-missing", severity: "high", message: "Missing <title>", autoFixable: true }, 20);
  } else if (title.length > TITLE_RANGE.max + 10) {
    // No `title-short` check: there is no minimum title length, and a concise
    // "About | CreedaVA" is a perfectly good title. Measured 2026-11-25, that
    // rule fired on ten pages over wording the owner had already approved.
    flag(
      { code: "title-long", severity: "low", message: `Title is ${title.length} chars`, fix: "Aim for 30–60 chars." },
      3,
    );
  }
  if (!metaDescription) {
    flag({ code: "meta-missing", severity: "high", message: "Missing meta description", autoFixable: true }, 15);
  } else if (metaDescription.length < DESCRIPTION_RANGE.min) {
    flag(
      { code: "meta-short", severity: "medium", message: `Meta description only ${metaDescription.length} chars`, autoFixable: true },
      5,
    );
  } else if (metaDescription.length > DESCRIPTION_RANGE.max) {
    flag(
      { code: "meta-long", severity: "low", message: `Meta description is ${metaDescription.length} chars` },
      2,
    );
  }
  if (h1s.length === 0) {
    flag({ code: "h1-missing", severity: "high", message: "Missing <h1>" }, 10);
  } else if (h1s.length > 1) {
    flag({ code: "h1-multiple", severity: "low", message: `${h1s.length} <h1> tags found` }, 3);
  }
  if (!canonical) {
    flag({ code: "canonical-missing", severity: "low", message: "Missing canonical link" }, 3);
  }
  if (ogTags.length === 0) {
    flag({ code: "og-missing", severity: "low", message: "Missing Open Graph tags", autoFixable: true }, 4);
  }
  if (jsonLdTypes.length === 0) {
    flag(
      { code: "schema-missing", severity: "low", message: "No JSON-LD structured data", fix: "Add Article/FAQ/Breadcrumb schema." },
      4,
    );
  }
  // Bilingual site serves ?lang=es — hreflang tags should be present
  if (hreflangTags.length === 0) {
    flag(
      {
        code: "hreflang-missing",
        severity: "low",
        message: "No hreflang tags — risk of duplicate content for bilingual pages",
        fix: "Add hreflang alternate links for en + es.",
      },
      3,
    );
  }
  if (imgs.length > 0 && imagesMissingAlt > 0) {
    flag(
      {
        code: "alt-missing",
        severity: "medium",
        message: `${imagesMissingAlt}/${imgs.length} images missing alt text`,
        autoFixable: false,
      },
      Math.min(8, imagesMissingAlt),
    );
  }
  if (wordCount > 0 && wordCount < 250) {
    flag({ code: "thin-content", severity: "medium", message: `Only ${wordCount} words` }, 6);
  }
  if (ms > 4000) {
    flag({ code: "slow-response", severity: "low", message: `${ms}ms response time` }, 3);
  }

  return {
    url,
    pathKey,
    score: Math.max(0, Math.min(100, score)),
    fetchedAt: new Date().toISOString(),
    status,
    responseTimeMs: ms,
    title,
    titleLength: title?.length ?? 0,
    metaDescription,
    metaDescriptionLength: metaDescription?.length ?? 0,
    h1Count: h1s.length,
    canonical,
    ogTags,
    hreflangTags,
    jsonLdTypes,
    internalLinks,
    externalLinks,
    imageCount: imgs.length,
    imagesMissingAlt,
    wordCount,
    bodyText: text,
    issues,
  };
}

export async function runOnPageAudit(ctx: SkillContext): Promise<SkillResult> {
  const sitemap = await loadSitemap();
  if (sitemap.length === 0) {
    return { status: "skipped", findings: 0, queriesUsed: ctx.queriesUsed(), summary: { reason: "empty-sitemap" } };
  }

  const startOffset = ctx.cursor?.offset ?? 0;
  const slice = sitemap.slice(startOffset, startOffset + MAX_URLS_PER_RUN);

  let scoreTotal = 0;
  let issueTotal = 0;
  let highSeverityCount = 0;
  const failed: string[] = [];
  const collected: FindingInput[] = [];
  /** Path keys that produced a score. A clean page still belongs here. */
  const inspected: string[] = [];

  for (let i = 0; i < slice.length; i++) {
    const entry = slice[i];
    let audit: AuditOutput;
    try {
      const fetched = await fetchWithTimeout(entry.url);
      audit = auditOne(entry.url, fetched.status, fetched.html, fetched.ms);
    } catch (err) {
      console.warn(`[onpage-audit] ${entry.url} failed:`, err);
      failed.push(entry.url);
      continue;
    }

    if (parsedNothing(audit)) {
      console.warn(`[onpage-audit] ${entry.url} parsed to an empty document — not scoring it`);
      failed.push(entry.url);
      continue;
    }

    // Persist audit (one doc per URL, keyed for stable lookup).
    const auditId = `audit_${audit.pathKey.replace(/[^a-z0-9]/gi, "_") || "root"}`;
    try {
      await db.collection("onpage-audits").doc(auditId).set(
        {
          ...audit,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        { merge: true },
      );
    } catch (err) {
      console.warn(`[onpage-audit] persist ${auditId} failed:`, err);
    }

    scoreTotal += audit.score;
    issueTotal += audit.issues.length;
    highSeverityCount += audit.issues.filter((x) => x.severity === "high").length;
    inspected.push(audit.pathKey);

    // The crawl never writes page-seo: every issue becomes a finding a human
    // can act on, so a bad rewrite is impossible and every change is decided.
    collected.push(...buildFindings(audit, auditId));
  }

  // One batched write for the whole slice: upserts what was just detected and
  // resolves codes that this run no longer sees on the pages it inspected.
  // `inspected` is what makes that true for a page that is now clean — it
  // contributes no findings, so it has to be named separately.
  let findingsWritten = 0;
  let findingsResolved = 0;
  try {
    const synced = await syncFindings(SKILL, collected, { inspectedTargets: inspected });
    findingsWritten = synced.written;
    findingsResolved = synced.resolved;
  } catch (err) {
    console.warn("[onpage-audit] finding sync failed:", err);
  }

  const processed = slice.length;
  const reachedEnd = startOffset + processed >= sitemap.length;
  const cursor = reachedEnd
    ? null
    : { offset: startOffset + processed };

  return {
    status: failed.length === slice.length && slice.length > 0 ? "error" : reachedEnd ? "ok" : "partial",
    // `findings` is a FINDINGS count, not a page count. It used to be `processed`,
    // so every run reported the sitemap size (a constant 15) and the dashboard
    // summed those page counts into a "Findings" stat card.
    findings: collected.length,
    queriesUsed: ctx.queriesUsed(),
    cursor,
    summary: {
      total: sitemap.length,
      processedThisRun: processed,
      cursor,
      averageScore: processed > 0 ? Math.round(scoreTotal / processed) : 0,
      issueTotal,
      highSeverityCount,
      findingsWritten,
      findingsResolved,
      failedCount: failed.length,
    },
  };
}

/**
 * Build one finding per audit issue.
 *
 * `evidence` points at the audit doc that produced the finding, so "where did
 * this come from" is answerable from the UI without guessing.
 */
function buildFindings(audit: AuditOutput, auditId: string): FindingInput[] {
  const titleSuggestion = desiredTitle(audit);
  const descriptionSuggestion = extractFirstSentence(audit.bodyText);

  return audit.issues.map((issue) => {
    const suggestion = suggestionFor(issue.code, titleSuggestion, descriptionSuggestion);
    return {
      skill: SKILL,
      scope: "page" as const,
      target: audit.pathKey,
      code: issue.code,
      severity: issue.severity === "info" ? "low" : issue.severity,
      message: issue.fix ? `${issue.message} — ${issue.fix}` : issue.message,
      evidence: `onpage-audits/${auditId}`,
      ...(suggestion ? { suggested: suggestion } : {}),
    };
  });
}

/**
 * Did this fetch actually return a page?
 *
 * A 200 with an empty document is not a page that scored badly — it is a page
 * that was never read. Scoring it manufactured six unactionable findings per
 * URL (measured 2026-11-23: seven pages, all exactly 54, all "title-missing"
 * and "meta-missing" while the live site served both). Skipping the page keeps
 * its previous findings, because `syncFindings` only resolves findings whose
 * target was inspected this run.
 */
export function parsedNothing(audit: AuditOutput): boolean {
  return !audit.title && !audit.metaDescription && audit.h1Count === 0 && audit.bodyText.length === 0;
}

/** Brand line appended when the bare label is too short to rank. */
const BRAND_SUFFIX = SEO_META_LIMITS.brandSuffix;

/**
 * The title this page should have, or null when it has one.
 *
 * Only a *missing* title gets a suggestion. A short but real title is the
 * owner's wording — /about ships "About | CreedaVA", which is concise rather
 * than wrong — so the audit does not rewrite it.
 */
export function desiredTitle(audit: AuditOutput): string | null {
  if (audit.title) return null;

  const label = audit.pathKey === "/" ? BRAND_SUFFIX : prettyPath(audit.pathKey);
  const branded = `CreedaVA — ${label}`;

  // Pad a short path label so the suggestion is usable as-is. "CreedaVA — FAQ"
  // is 14 characters, which reads as a stub in a search result.
  return branded.length >= TITLE_RANGE.min ? branded : `${branded} | ${BRAND_SUFFIX}`;
}

/** Which `page-seo` field the Fix button would write, per issue code. */
const SUGGESTION_FIELD: Record<string, "title" | "description"> = {
  "title-missing": "title",
  "meta-missing": "description",
  "meta-short": "description",
};

function suggestionFor(
  code: string,
  title: string | null,
  description: string | null,
): FindingSuggestion | undefined {
  const field = SUGGESTION_FIELD[code];
  if (field === "title" && title) return { field: "title", value: title };
  if (field === "description" && description) return { field: "description", value: description };
  return undefined;
}

/**
 * Extract the first sentence of ≥70 chars from the body text.
 * Used for auto-generating meta descriptions.
 *
 * Only accepts text that reads as prose: navigation labels, cookie banners and
 * other chrome have no sentence-ending punctuation, so anything stitched
 * together from fragments is rejected rather than truncated into a description.
 */
function extractFirstSentence(bodyText: string): string | null {
  if (!bodyText || bodyText.length < 70) return null;
  // Split on sentence-ending punctuation followed by whitespace.
  const sentences = bodyText.split(/(?<=[.!?])\s+/).filter((s) => isProse(s));
  // Find the first sentence that's substantial (≥70 chars).
  for (const s of sentences) {
    const trimmed = s.trim();
    if (trimmed.length >= 70) {
      // Cap at 160 chars for meta description best practice.
      return trimmed.length > 160 ? trimmed.slice(0, 157) + "..." : trimmed;
    }
  }
  // Fallback: concatenate consecutive prose sentences until we hit 70+ chars.
  let combined = "";
  for (const s of sentences) {
    combined += (combined ? " " : "") + s.trim();
    if (combined.length >= 70) {
      return combined.length > 160 ? combined.slice(0, 157) + "..." : combined;
    }
  }
  return null;
}

/** Skip-link and menu labels that are never a page's description. */
const CHROME_LABEL =
  /^(skip to (main )?content|menu|home|services|pricing|about|news|contact|blog|faq|log ?in|sign ?in|get started|book a call|back to top)$/i;

/** A fragment is prose when it is long enough and ends like a sentence. */
function isProse(fragment: string): boolean {
  const trimmed = fragment.trim();
  if (trimmed.length < 25) return false;
  if (CHROME_LABEL.test(trimmed)) return false;
  return /[.!?]$/.test(trimmed);
}

/**
 * Labels that are acronyms or multi-word names, so the generic title-case rule
 * below does not mangle them. Without this the suggestion for /faq was
 * "CreedaVA — Faq", which a human applied and the live site served.
 */
const PATH_LABELS: Record<string, string> = {
  faq: "FAQ",
  privacy: "Privacy Policy",
  terms: "Terms of Service",
};

function prettyPath(p: string): string {
  return p
    .replace(/^\//, "")
    .split("/")
    .filter(Boolean)
    .map(
      (s) =>
        PATH_LABELS[s.toLowerCase()] ??
        s.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
    )
    .join(" — ");
}

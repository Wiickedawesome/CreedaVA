/**
 * Brief → blog-draft pipeline.
 *
 * For each /content-briefs doc the synthesizer just wrote (or any brief
 * whose status is "draft" without a linked blogId), produce a blog post
 * in the /blog collection with status="draft" so admins can review and
 * publish.
 *
 * - GEMINI_API_KEY writes the body. Without it the brief is skipped and counted
 *   as a failed attempt — a placeholder draft is worse than no draft, because it
 *   looks finished.
 * - UNSPLASH_ACCESS_KEY sources a unique cover and body images. Without it the
 *   twelve-photo curated pool is used instead.
 *
 * Respects autonomy.content:
 *   - "off"    → never writes a blog draft (briefs only)
 *   - "draft"  → writes blog status="draft" (default, safe)
 *   - "execute"→ writes blog status="draft" too (we never auto-publish AI
 *     content; admin must promote to "published" manually)
 */

import { db } from "../admin";
import type { SeoAgentConfigDoc } from "./types";
import { pickBodyImages, pickFeaturedImage, creditForPhoto } from "./thumbnails";
import { trackUnsplashDownloads, type UnsplashPhoto } from "./unsplash";
import { isUsableTopic } from "./topic-quality";
import {
  ARTICLE_FLOOR,
  articleGaps,
  bodyReferencesUrl,
  compositionClashes,
  countUnsourcedBlocks,
  FIGURE_KINDS,
  linkCitations,
  normalizeReferences,
  stripRepeatedImages,
  stripUnsourcedFigures,
  visualSignature,
  type DraftReference,
} from "./blog-body";
// Generated from lib/utils/ai-design-2026.ts — the same rules the admin
// generator pushes. The writer used to restate them here in compressed prose,
// which is how the two surfaces drifted apart.
import { BLOG_BODY_RULES_2026, PROMPT_VERSION, promptFingerprint } from "./content-rules";

interface BriefDoc {
  id: string;
  keyword?: string;
  /** Written by the synthesizer: `expand-thin-content`, `competitor-gap`, … */
  type?: string;
  status?: string;
  priority?: number;
  recommendedOutline?: string[];
  rankingPage?: string;
  blogId?: string | null;
  draftAttempts?: number;
}
export interface ContentWriterResult {
  draftsWritten: number;
  skipped: number;
}const MAX_BRIEFS_PER_RUN = 5;

/** Body images offered to the writer — the top of the 4–6 range the rules ask for. */
const BODY_IMAGE_SLOTS = 6;
/** The bottom of that range: below this the curated pool is topped up. */
const MIN_BODY_IMAGES = 4;

/** How many published/draft covers to read when avoiding a repeated photo. */
const MAX_KNOWN_COVERS = 300;

/**
 * Every image URL the blog collection already uses.
 *
 * Read once per run rather than per brief. The `.limit()` is a cost guard, not a
 * recency window — there is no `orderBy`, so the 300 documents are arbitrary
 * (document-id order) once the blog is larger than that. Below 300 posts the
 * list is complete, which is the realistic case here.
 *
 * If the read fails the run continues with an empty list: a repeated cover is a
 * cosmetic defect, a skipped draft is a lost week.
 */
async function loadUsedImages(): Promise<string[]> {
  const snap = await db
    .collection("blog")
    .select("featuredImage", "images")
    .limit(MAX_KNOWN_COVERS)
    .get()
    .catch((err) => {
      console.warn("[seo-agent] could not read existing covers:", err);
      return null;
    });

  if (!snap) return [];

  const urls: string[] = [];
  for (const doc of snap.docs) {
    const data = doc.data() as { featuredImage?: unknown; images?: unknown };
    if (typeof data.featuredImage === "string") urls.push(data.featuredImage);
    if (Array.isArray(data.images)) {
      for (const image of data.images) {
        if (typeof image === "string") urls.push(image);
      }
    }
  }
  return urls;
}

/**
 * Visual signatures of the posts already written.
 *
 * The variety floor only asks a post for four kinds of visual, which eight
 * posts can all satisfy while being structurally identical — measured
 * 2026-12-12, seven of eight were `img+tbl+flow+mock`. Reading the existing
 * mixes lets a new post be told which combinations are already taken.
 *
 * Best-effort, like `loadUsedImages`: a failed read returns an empty list, and
 * an empty list only costs variety, never a draft.
 */
async function loadExistingSignatures(): Promise<string[][]> {
  const snap = await db
    .collection("blog")
    .select("content")
    .limit(MAX_KNOWN_COVERS)
    .get()
    .catch((err) => {
      console.warn("[seo-agent] could not read existing compositions:", err);
      return null;
    });

  if (!snap) return [];
  return snap.docs
    .map((doc) => visualSignature(String((doc.data() as { content?: unknown }).content ?? "")))
    .filter((signature) => signature.length > 0);
}

/**
 * How a new body should differ from the blog's existing compositions.
 *
 * Returned as prompt text rather than a hard failure: a post must still be able
 * to pick the mix its argument needs. The demand names the two kinds missing
 * most often, which is the cheapest way to widen the range.
 */
function compositionGuidance(existing: string[][]): string {
  if (existing.length === 0) return "";

  const counts = new Map<string, number>();
  for (const signature of existing) counts.set(signature.join("+"), (counts.get(signature.join("+")) ?? 0) + 1);

  const overused = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  const used = new Set(existing.flat());
  const unused = FIGURE_KINDS.filter((kind) => !used.has(kind));

  const lines = [
    `COMPOSITION — the blog already contains these visual mixes: ${
      [...counts.keys()].slice(0, 6).join(" | ") || "none yet"
    }.`,
  ];
  if (overused && overused[1] > 1) {
    lines.push(
      `Do NOT reproduce "${overused[0]}" — ${overused[1]} existing posts already use it.`,
    );
  }
  if (unused.length > 0) {
    lines.push(
      `Never used yet: ${unused.join(", ")}. Prefer one of these when the argument allows.`,
    );
  }
  lines.push(
    "Use at least four kinds, and produce a mix that is not already on that list.",
  );
  return lines.join("\n");
}

/**
 * Stop retrying a brief that keeps failing.
 *
 * Without this, a brief the model can never compose would hold one of the
 * `MAX_BRIEFS_PER_RUN` slots every week forever. At the cap the brief is moved
 * to `needs-review` so it becomes visible in the admin instead of silently
 * consuming budget.
 */
const MAX_DRAFT_ATTEMPTS = 3;

/**
 * Brief types whose work happens ON an existing page.
 *
 * Both are written by the synthesizer with `keyword` holding the page they
 * describe — for thin content it is literally `pathKey`, i.e. "/contact".
 * Passing one to `composeBlogDraft()` asks Gemini to write a new article about
 * the topic "/contact", which is how five drafts duplicating existing pages
 * were minted (measured 2026-11-24; one of them was published and was
 * cannibalising /contact).
 *
 * These need a page edit, not a new article, so the writer skips them. The
 * striking-distance briefs — which carry a real query — are unaffected.
 */
const PAGE_EXPANSION_BRIEF_TYPES = new Set(["expand-thin-content", "competitor-gap"]);

/**
 * Can this brief become a blog draft?
 *
 * Pure, and exported, because the rule is the fix for a real defect: it decides
 * whether the writer is allowed to create a document in `blog`.
 *
 * Rejection reasons, all of which were seen in production:
 *   - it already produced a draft;
 *   - it describes work on an existing page, not a new article;
 *   - it exhausted its retries;
 *   - its keyword is not a topic at all — a route path, a brand misspelling, or
 *     a job-seeker query. That last check lives in `topic-quality.ts` so the
 *     brief-creating and draft-writing halves share one rule.
 */
export function canComposeBlogDraft(brief: BriefDoc): boolean {
  if (brief.blogId) return false;
  if ((brief.draftAttempts ?? 0) >= MAX_DRAFT_ATTEMPTS) return false;
  if (brief.type && PAGE_EXPANSION_BRIEF_TYPES.has(brief.type)) return false;
  return isUsableTopic(brief.keyword);
}

export async function writeBlogDraftsFromBriefs(
  config: SeoAgentConfigDoc,
  runId: string,
): Promise<ContentWriterResult> {
  if (config.autonomy.content === "off") {
    return { draftsWritten: 0, skipped: 0 };
  }

  // Select by status, not by date.
  //
  // This previously used `updatedAt >= now - 7d`, which silently expired any
  // brief the writer could not get to within a week — the brief stayed `draft`
  // with no `blogId` and was never queried again. Status is the real signal:
  // `draft` means "pending", and every path that consumes a brief rewrites the
  // status (`in-progress`, `draft-generated`, `archived`). No orderBy, because
  // `orderBy priority` would need a new composite index and prioritisation is
  // cheap to do in memory.
  const snap = await db
    .collection("content-briefs")
    .where("status", "==", "draft")
    .get()
    .catch(() => null);
  if (!snap || snap.empty) return { draftsWritten: 0, skipped: 0 };

  const candidates: BriefDoc[] = snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<BriefDoc, "id">) }))
    .filter(canComposeBlogDraft)
    .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0))
    .slice(0, MAX_BRIEFS_PER_RUN);

  let draftsWritten = 0;
  let skipped = 0;
  const usedImages = await loadUsedImages();

  /** Count a failed attempt and surface the brief once it stops being retryable. */
  async function recordAttempt(brief: BriefDoc) {
    const attempts = (brief.draftAttempts ?? 0) + 1;
    await db
      .collection("content-briefs")
      .doc(brief.id)
      .set(
        {
          draftAttempts: attempts,
          status: attempts >= MAX_DRAFT_ATTEMPTS ? "needs-review" : "draft",
          updatedAt: new Date(),
        },
        { merge: true },
      )
      .catch((err) => console.warn("[seo-agent] attempt marker failed:", err));
    skipped++;
  }

  for (const brief of candidates) {
    try {
      const blog = await composeBlogDraft(brief, usedImages);
      if (!blog) {
        await recordAttempt(brief);
        continue;
      }
      // This draft's own images are now used, so the next brief in this run
      // cannot pick them again.
      usedImages.push(blog.featuredImage, ...blog.images);
      const blogRef = db.collection("blog").doc(blog.slug);
      await blogRef.set(
        {
          ...blog,
          status: "draft",
          // Public byline. Mirrors BLOG_AUTHOR in lib/constants/blog.ts, which
          // the app cannot import from here (separate tsconfig + build).
          author: "CreedaVA Team",
          source: "seo-agent",
          briefId: brief.id,
          // Which prompt produced this body. Without it there is no way to tell
          // a post written before the article contract from one written after,
          // so a quality regression cannot be traced to a prompt change.
          promptVersion: PROMPT_VERSION,
          promptFingerprint: promptFingerprint(),
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        { merge: true },
      );

      await db.collection("content-briefs").doc(brief.id).set(
        { blogId: blog.slug, status: "draft-generated", draftAttempts: 0, updatedAt: new Date() },
        { merge: true },
      );

      await db.collection("ai-activity-log").add({
        kind: "auto-action",
        action: "blog-draft-generated",
        runId,
        target: `blog/${blog.slug}`,
        before: null,
        after: { title: blog.title, briefId: brief.id, keyword: brief.keyword },
        risk: "draft",
        createdAt: new Date(),
      });

      draftsWritten++;
    } catch (err) {
      console.warn("[seo-agent] content-writer brief", brief.id, "failed:", err);
      await recordAttempt(brief);
    }
  }

  return { draftsWritten, skipped };
}

interface BlogDraft {
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  tags: string[];
  metaDescription: string;
  lang: string;
  /** Unsplash CDN URL used as the post thumbnail + OG image. */
  featuredImage: string;
  /** Photographer credit, required when the cover came from the Unsplash API. */
  featuredImageCredit: { name: string; url: string } | null;
  /** Body images that actually made it into `content`. */
  images: string[];
  /**
   * Sources cited by the body, in marker order.
   *
   * The `Sources` component renders these and the body links to them as
   * `#source-1`…; without this field every agent-written post is source-less.
   */
  references: DraftReference[];
}

interface DraftImage {
  url: string;
  label: string;
}

interface DraftImages {
  body: DraftImage[];
  cover: { url: string; credit: { name: string; url: string } | null };
  /** Unsplash photos offered, so only the ones actually used get tracked. */
  photos: UnsplashPhoto[];
  /** True when the curated pool could not fill the range. */
  short: boolean;
}

/**
 * Choose the images for one post — from the reviewed catalogue, never a search.
 *
 * This used to search Unsplash with the post's keyword. Measured 2026-12-12:
 * that produced a green pencil photo for "virtual assistant" and a Hindu shrine
 * with a Ganesha statue for "ready grow contact", because a business concept is
 * not something a stock photo library indexes — it indexes visual subjects, and
 * a truncated title is not even a subject.
 *
 * The catalogue in `lib/constants/blog-images.ts` is 71 photos a human has
 * looked at, each described in plain language. Choosing from it is the only way
 * to guarantee a picture that belongs in an article about admin work. Search is
 * left to the admin editor, where a person sees the result before saving it.
 *
 * Relevance is still used: `pickFeaturedImage` scores labels against the
 * keyword, so an article about dashboards prefers a desk with monitors.
 */
async function resolveImages(keyword: string, usedImages: string[]): Promise<DraftImages> {
  const seeded = pickFeaturedImage(keyword, usedImages);
  const body = pickBodyImages(BODY_IMAGE_SLOTS, [...usedImages, seeded]);

  return {
    cover: { url: seeded, credit: creditForPhoto(seeded) },
    body,
    photos: [],
    short: body.length < MIN_BODY_IMAGES,
  };
}


/**
 * The image section of the prompt.
 *
 * Handing the model one reserved cover plus a short list of body images it has
 * never used is what stops the same photo appearing across posts and twice
 * inside one post.
 */
function buildImageInstructions(images: DraftImages): string {
  const list = images.body.map((image) => `- ${image.url}  (${image.label})`).join("\n");

  return `IMAGES — the list below is the only source of pictures. Copy every URL
verbatim; any URL from another host is discarded by the renderer.

THE COVER — use this exact URL for the \"featuredImage\" field:
${images.cover.url}

BODY IMAGES — use ${images.body.length} of these, each AT MOST ONCE:
${list}

- Never repeat a URL, and never use the cover URL in the body. Two identical
  photos in one article are a defect.`;
}

async function composeBlogDraft(brief: BriefDoc, usedImages: string[]): Promise<BlogDraft | null> {
  const keyword = (brief.keyword ?? "virtual assistants").trim();
  const outline =
    brief.recommendedOutline && brief.recommendedOutline.length
      ? brief.recommendedOutline
      : defaultOutline(keyword);

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.warn(
      "[seo-agent] GEMINI_API_KEY missing — skipping brief",
      brief.id,
      "rather than writing a placeholder post.",
    );
    return null;
  }

  try {
    const composition = compositionGuidance(await loadExistingSignatures());

    // Ask until the body clears the measured contract.
    //
    // Measured 2026-12-12: this path called `tryGemini` once with an empty
    // `demand` and accepted whatever came back, so a 1,089-word body was saved
    // as a draft and its brief marked `draft-generated` — the floor could never
    // be reached because nothing ever asked twice. `articleGaps` already existed
    // and already words the shortfall as arithmetic; the rewrite path used it
    // and this one did not.
    //
    // The longest attempt is kept rather than discarding all of them: a short
    // draft is still worth an editor's time, and this writer has never been the
    // thing that blocked publishing.
    let best: BlogDraft | null = null;
    let bestWords = -1;
    let demand = "";

    for (let attempt = 1; attempt <= REWRITE_ATTEMPTS; attempt++) {
      const draft = await tryGemini(
        apiKey,
        keyword,
        outline,
        usedImages,
        "new",
        demand,
        composition,
      );
      if (!draft) {
        // A malformed response is one bad attempt, not the end of the run.
        // Measured 2026-12-12: the first 3.8-flash call returned unparseable
        // JSON and this line returned early, so a recoverable parse error cost
        // the whole draft. Retrying is cheap; the model is stochastic.
        demand = "";
        continue;
      }

      const gaps = articleGaps(draft.content, draft.references.length);
      const words = countWords(draft.content);
      if (words > bestWords) {
        best = draft;
        bestWords = words;
      }
      if (gaps.length === 0) return draft;

      console.warn(
        "[seo-agent] draft attempt",
        attempt,
        "for",
        keyword,
        "missed the contract:",
        gaps.join("; "),
      );
      demand = gaps.join("; ");
    }

    return best;
  } catch (err) {
    console.warn("[seo-agent] Gemini draft failed for brief", brief.id, err);
    return null;
  }
}

/**
 * Track only the photos that ended up in the post.
 *
 * Unsplash's terms require a call per photo an app displays; tracking photos the
 * model ignored would inflate their analytics, so match against the body first.
 */
async function trackUsedPhotos(
  images: DraftImages,
  content: string,
  apiKey: string,
): Promise<void> {
  if (images.photos.length === 0) return;
  const used = images.photos.filter(
    (photo) => photo.url === images.cover.url || bodyReferencesUrl(content, photo.url),
  );
  await trackUnsplashDownloads(used, apiKey);
}

async function tryGemini(
  apiKey: string,
  keyword: string,
  outline: string[],
  usedImages: string[],
  mode: "new" | "rewrite" = "new",
  demand = "",
  composition = "",
): Promise<BlogDraft | null> {
  const mod = (await import("@google/generative-ai")) as unknown as {
    GoogleGenerativeAI: new (k: string) => {
      getGenerativeModel: (o: {
        model: string;
        generationConfig?: {
          maxOutputTokens?: number;
          temperature?: number;
          thinkingConfig?: { thinkingBudget?: number };
          /** Forces syntactically valid JSON; see the note on the call below. */
          responseMimeType?: string;
        };
      }) => {
        generateContent: (p: string) => Promise<{
          response: { text: () => string };
        }>;
      };
    };
  };
  const genAI = new mod.GoogleGenerativeAI(apiKey);
  // Measured 2026-12-12 against the live model list: `gemini-3.8-flash` is the
  // newest text model that answers a JSON request cleanly, and it only does so
  // with thinking disabled — with the default budget it hit MAX_TOKENS at 256
  // output tokens on a 23-token reply. The explicit ceiling and zero budget are
  // both load-bearing, not caution.
  //
  // `responseMimeType: "application/json"` is likewise load-bearing: the same
  // model produced invalid JSON at character 8,506 of a long article (an
  // unescaped quote inside the body HTML), and a prompt that asks politely for
  // JSON does not prevent that. The API does.
  const model = genAI.getGenerativeModel({
    model: "gemini-3.8-flash",
    generationConfig: {
      maxOutputTokens: 32768,
      temperature: 0.7,
      thinkingConfig: { thinkingBudget: 0 },
      responseMimeType: "application/json",
    },
  });
  const images = await resolveImages(keyword, usedImages);
  if (images.short) {
    console.warn(
      "[seo-agent] only",
      images.body.length,
      "body images available — the curated pool is running out.",
      "Add photos to lib/constants/blog-images.ts.",
    );
  }
  const prompt = `You are an SEO writer for CreedaVA, a bilingual (English/Spanish) virtual assistant agency in Belize serving US small businesses.

${
  mode === "rewrite"
    ? `Rewrite the existing article "${keyword}" to the contract below. Keep the
argument and the headings listed in the outline — those are why it ranks — but
the outline is a SPINE, NOT A CEILING: split a heading when it covers two
ideas, and add sections where the argument needs one, so the body reaches 8–14
<h2> sections. Replace the prose with a longer, more specific and properly
sourced version. Do not write an article on a different topic and do not shrink
it: the current body is too short and unsourced.

LENGTH IS THE POINT OF THIS REWRITE. Write 170–250 words under EVERY <h2>. Nine
sections at that length is a 1,500–2,200 word body; the phrase "be concise" does
not apply to this task. Measured reason: four attempts at this rewrite returned
996–1,390 words against a 1,500 floor, so the per-section budget is stated as
arithmetic rather than as a range to be interpreted.`
    : `Write a blog post draft targeting the keyword: "${keyword}"

LENGTH IS A REQUIREMENT, NOT A PREFERENCE. Write 180–250 words under EVERY
heading in the outline below. Nine headings at that length is a 1,600–2,200 word
body. The outline is a SPINE, NOT A CEILING: split a heading when it covers two
ideas and add sections where the argument needs one, so the body reaches 8–14
<h2> sections. Measured reason this is stated as arithmetic: the same writer
produced 1,089 words from a five-heading plan while obeying 170–250 words per
section exactly, so the plan length — not the model — is what sets the total.`
}

Use this outline:
${outline.map((s, i) => `${i + 1}. ${s}`).join("\n")}

${BLOG_BODY_RULES_2026}

${composition}

${buildImageInstructions(images)}

Return ONLY valid JSON (no markdown fences) with these exact fields:
{
  "title": "<article title; the page renders it as the only H1, so the body must not repeat it>",
  "excerpt": "<1-2 sentence summary>",
  "content": "<the article body HTML described above>",
  "tags": ["3-5", "topical", "tags"],
  "metaDescription": "<under 160 chars>",
  "references": [
    { "label": "<title of the page or report>", "url": "https://…", "source": "<publisher>", "year": "<YYYY>" }
  ]
}

REFERENCES — REQUIRED. This is a field and not a sentence in the rules above for
a measured reason: this writer previously asked for no references at all, so
every post it produced was source-less by construction while the rules told it
to fill a references array that did not exist.
- One entry per numbered marker in the body, in the order the markers appear.
- Marker 1 is the first <a href="#source-1">[1]</a> in the content, and so on.
- Every number, percentage, salary, market size or adoption rate MUST carry a
  marker. If you cannot cite a figure, do NOT put it in a metric strip, a bar
  chart or a table — write the sentence without the number instead.
- A metric strip or bar chart whose figures carry no citation is deleted before
  the draft is saved, so inventing one wastes the words around it. Write MORE
  prose to replace what is removed — the word floor is measured AFTER that
  deletion, so a body that only just reaches 1,500 words will fail.
${demand ? `\n- ALSO: ${demand}` : ""}
- Never invent a source. Three real references beat eight plausible ones.${
    demand ? `\n\nTHE PREVIOUS ATTEMPT WAS REJECTED. It failed these measurements:\n- ${demand}\nFix all of them. Do not shorten anything that already passed.` : ""
  }`;
  const result = await model.generateContent(prompt);
  const raw = result.response.text();
  const json = raw
    .replace(/```(?:json)?\s*/g, "")
    .replace(/```\s*$/g, "")
    .trim();

  // A malformed response is a failed attempt, not a crash.
  //
  // Measured 2026-12-12: a retry came back with an unescaped quote inside a
  // string, and the bare `JSON.parse` threw out of the whole rewrite loop. One
  // bad response should cost one attempt.
  let parsed: Partial<BlogDraft>;
  try {
    parsed = JSON.parse(json) as Partial<BlogDraft>;
  } catch (err) {
    console.warn(
      "[seo-agent] model returned invalid JSON for",
      keyword,
      "-",
      err instanceof Error ? err.message : err,
    );
    return null;
  }
  if (!parsed.title || !parsed.content) return null;
  const references = normalizeReferences(parsed.references);
  // Strip first, then de-duplicate, then link. A deleted figure cannot leave a
  // dangling citation behind, and a deleted image cannot break a marker whose
  // reference already survived.
  const body = stripRepeatedImages(
    stripUnsourcedFigures(String(parsed.content)),
    usedImages,
  );
  const content = linkCitations(body.html, references.length);

  if (body.dropped > 0) {
    console.warn(
      "[seo-agent] removed",
      body.dropped,
      "repeated image(s) from",
      keyword,
      "— another post or an earlier section already shows it.",
    );
  }

  // The cover is reserved before generation rather than chosen by the model, so
  // it cannot collide with a body image — the failure mode that produced the
  // same photo twice in one post.
  await trackUsedPhotos(images, content, apiKey);

  const droppedBlocks = countUnsourcedBlocks(String(parsed.content));
  if (droppedBlocks > 0) {
    console.warn(
      "[seo-agent] dropped",
      droppedBlocks,
      "unsourced metric block(s) from",
      keyword,
      "— a chart of invented numbers is worse than no chart.",
    );
  }
  if (references.length === 0) {
    console.warn(
      "[seo-agent] draft for",
      keyword,
      "returned no references; it will render without a Sources list.",
    );
  }

  return {
    title: String(parsed.title).slice(0, 70),
    slug: slugify(parsed.title ?? keyword),
    excerpt: parsed.excerpt ?? "",
    content,
    tags: Array.isArray(parsed.tags) ? parsed.tags.slice(0, 5).map(String) : [keyword],
    // `SEO_META_LIMITS.descriptionMax` is 170; Google truncates near 160 and the
    // public page clamps at 160 anyway, so storing more is storing a value the
    // site will never use. Six of the eight pre-existing posts broke this.
    metaDescription: clampDescription(parsed.metaDescription ?? parsed.excerpt ?? ""),
    lang: "en",
    featuredImage: images.cover.url,
    featuredImageCredit: images.cover.credit,
    // Only the images that actually reached the body, so the next brief's
    // exclusion list reflects the blog's real contents.
    images: images.body
      .filter((image) => bodyReferencesUrl(content, image.url))
      .map((image) => image.url),
    references,
  };
}

/** Longest description search results show, matching the app's render clamp. */
const DESCRIPTION_MAX = 160;

/** Cut at a word boundary and keep the trailing ellipsis inside the limit. */
function clampDescription(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length <= DESCRIPTION_MAX) return trimmed;
  const cut = trimmed.slice(0, DESCRIPTION_MAX - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 0 ? cut.slice(0, lastSpace) : cut).replace(/[.,;:\s]+$/, "")}…`;
}

function defaultOutline(keyword: string): string[] {
  // Nine headings, not six: this is the section plan the writer follows, and the
  // article floor is eight. A six-heading plan cannot reach 1,500 words at the
  // documented 170–250 words per section. See `fallbackOutline` for the measured
  // failure this fixes.
  return [
    `What is ${keyword}?`,
    `When to invest in ${keyword}`,
    `How to evaluate providers`,
    `Cost & ROI`,
    `Common pitfalls`,
    `Coverage across time zones`,
    `What onboarding looks like`,
    `How to measure whether it worked`,
    `FAQ`,
  ];
}

function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);
}

// ─── Rewriting an existing post ─────────────────────

export interface RewriteResult {
  slug: string;
  written: boolean;
  /** Why it was skipped, when `written` is false. */
  reason?: string;
  /** Contract items the final body still misses. Empty means it clears them. */
  gaps?: string[];
  words?: number;
  sections?: number;
  images?: number;
  references?: number;
}

/** Body word count, using the same measure the contract is checked with. */
function countWords(html: string): number {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .split(/\s+/)
    .filter(Boolean).length;
}

/** How many times a rewrite is asked to clear the measured contract. */
const REWRITE_ATTEMPTS = 4;

/** The stored post a rewrite needs. Everything else is preserved untouched. */
interface StoredPost {
  title?: unknown;
  slug?: unknown;
  excerpt?: unknown;
  content?: unknown;
  tags?: unknown;
  status?: unknown;
  author?: unknown;
  lang?: unknown;
  featuredImage?: unknown;
}

/**
 * Section titles from a stored body, for the rewrite to keep the argument.
 *
 * The spine of a published article is why it ranks; the prose around it is what
 * the contract fails on. Handing the model the existing `<h2>`s as the outline
 * rewrites the article rather than replacing it with a different one.
 */
function outlineFromBody(html: string): string[] {
  const sections = [...html.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/gi)].map((match) =>
    String(match[1])
      .replace(/<[^>]*>/g, "")
      .replace(/\s+/g, " ")
      .trim(),
  );
  return sections.filter(Boolean).slice(0, 14);
}

/**
 * The document that holds a post, by its public slug.
 *
 * Measured 2026-12-12: only the agent's own drafts use the slug as the document
 * id. The seven hand-written and admin-created posts have auto-generated ids
 * (`5wu7K0CnGT7QuevRYTCW`), so `doc(slug)` found nothing and a rewrite reported
 * "post not found" for every one of them. Look the id up first, then fall back
 * to `doc(slug)` for the agent's own rows.
 */
async function findPostBySlug(
  slug: string,
): Promise<FirebaseFirestore.DocumentReference | null> {
  const byField = await db.collection("blog").where("slug", "==", slug).limit(1).get();
  const found = byField.docs[0];
  if (found) return found.ref;

  const byId = db.collection("blog").doc(slug);
  const snap = await byId.get();
  return snap.exists ? byId : null;
}

/**
 * Rewrite one stored post to the current article contract, in place.
 *
 * This did not exist, and its absence is why the blog could not be fixed: the
 * only writer path was brief → new draft, and `PAGE_EXPANSION_BRIEF_TYPES`
 * deliberately excludes thin-content briefs to stop duplicate pages
 * cannibalising each other. So the 8 posts already published could be repaired
 * around the edges but never brought up to the contract.
 *
 * What is preserved, deliberately:
 * - `slug`     — it is the URL, and changing it breaks every existing link.
 * - `title`    — it is the H1 and the thing already indexed and ranking.
 * - `status`   — a published post stays published; this is a repair, not a launch.
 * - `author`, `lang`, `createdAt`, `translations`.
 *
 * What is replaced: `content`, `images`, `references`, `featuredImage` and its
 * credit (a new body needs new pictures), `metaDescription`, and the prompt
 * stamps so the post records which rules produced it.
 */
export async function rewriteBlogPost(slug: string): Promise<RewriteResult> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return { slug, written: false, reason: "GEMINI_API_KEY missing" };

  const ref = await findPostBySlug(slug);
  if (!ref) return { slug, written: false, reason: "post not found" };

  const snap = await ref.get().catch(() => null);
  if (!snap?.exists) return { slug, written: false, reason: "post not found" };

  const post = snap.data() as StoredPost;
  const title = String(post.title ?? "").trim();
  const oldBody = String(post.content ?? "");
  if (!title) return { slug, written: false, reason: "post has no title" };

  const outline = outlineFromBody(oldBody);
  if (outline.length === 0) {
    return { slug, written: false, reason: "post has no <h2> sections to preserve" };
  }

  // Exclude every image in use, this post's own included.
  //
  // Allowing a post to keep its own pictures looked harmless, but the stored
  // rows already contained collisions, so "its own" image was often an image
  // another post used too — and the rewrite reproduced it. Measured 2026-12-12:
  // 2 collisions came back this way. Fresh pictures are the safe rule; the old
  // ones are freed once the body no longer references them.
  const usedImages = await loadUsedImages();

  // Measure and retry rather than trust the prompt. The first attempt at this
  // came back at 1,148 words and 2 images against a 1,500–3,000 / 4–6 contract,
  // and saving that is how the blog got into this state.
  let contractDemand = "";
  let draft: BlogDraft | null = null;
  let gaps: string[] = ["not attempted"];
  const oldWords = countWords(oldBody);
  // The stored post's own reference count, not zero: passing 0 added a
  // "no references" gap to every post and made every rewrite look like an
  // improvement, including the ones that were not.
  const oldRefCount = Array.isArray((snap.data() as { references?: unknown }).references)
    ? ((snap.data() as { references: unknown[] }).references.length)
    : 0;
  const oldGaps = articleGaps(oldBody, oldRefCount).length;

  // Compositions of the OTHER posts, so this rewrite cannot reproduce one that
  // already exists. Without this, seven of eight posts ended up `img+tbl+flow+mock`
  // and every one of them passed the variety gate.
  const otherSignatures = (await loadExistingSignatures()).filter(
    (signature) => signature.join("+") !== visualSignature(oldBody).join("+"),
  );
  const composition = compositionGuidance(otherSignatures);

  for (let attempt = 1; attempt <= REWRITE_ATTEMPTS; attempt++) {
    // A malformed reply must not erase what the body still has to fix, so the
    // two demands are joined rather than one replacing the other.
    const demand = contractDemand;
    const candidate = await tryGemini(
      apiKey,
      title,
      outline,
      usedImages,
      "rewrite",
      demand,
      composition,
    );

    if (!candidate) {
      contractDemand = demand;
      continue;
    }

    const candidateGaps = articleGaps(candidate.content, candidate.references.length);
    // A mix the blog already uses is a gap like any other: two posts can each be
    // internally varied and still be structural twins.
    const clashes = compositionClashes(visualSignature(candidate.content), otherSignatures);
    if (clashes > 0) {
      candidateGaps.push(
        `this visual mix (${visualSignature(candidate.content).join("+")}) is already used by ${clashes} post(s); swap at least one kind for another`,
      );
    }
    // Keep the closest attempt: a later one can be worse.
    if (!draft || candidateGaps.length < gaps.length) {
      draft = candidate;
      gaps = candidateGaps;
    }
    if (candidateGaps.length === 0) break;

    console.warn(
      "[seo-agent] rewrite attempt",
      attempt,
      "for",
      slug,
      "missed:",
      candidateGaps.join("; "),
    );
    contractDemand = candidateGaps.join("; ");
  }

  if (!draft) return { slug, written: false, reason: "generation failed" };

  // Never replace a body with a worse one — judged by the contract, not by length.
  //
  // Measured 2026-12-12: the first version of this guard compared word counts, so
  // it refused three rewrites that had ZERO contract gaps (1,723 / 1,501 / 1,750
  // words) purely for being shorter than what was stored. Total length past the
  // 1,500 floor is not the goal; clearing the gaps is. The one thing it still
  // refuses is dropping a compliant body below the floor.
  const newWords = countWords(draft.content);
  const breaksFloor = newWords < ARTICLE_FLOOR.words && oldWords >= ARTICLE_FLOOR.words;
  if (gaps.length > oldGaps || breaksFloor) {
    return {
      slug,
      written: false,
      reason: `kept the stored body: rewrite had ${gaps.length} contract gap(s) vs ${oldGaps} stored, ${newWords} words vs ${oldWords}${breaksFloor ? ", and would drop below the floor" : ""}`,
      gaps,
    };
  }

  const now = new Date();
  const revisions = [
    ...(Array.isArray((snap.data() as { revisions?: unknown }).revisions)
      ? ((snap.data() as { revisions: unknown[] }).revisions as unknown[])
      : []),
    {
      // A string, not the Date. A Date is stored as a Firestore `Timestamp`,
      // which cannot cross the server→client boundary in an RSC payload — two
      // published pages returned HTTP 500 until the stored values were repaired
      // by hand on 2026-12-12. Writing a Date here would re-break them.
      at: now.toISOString(),
      action: "rewrite",
      reason: "article contract: word count, sections, visuals, sources",
      promptVersion: PROMPT_VERSION,
    },
  ].slice(-10);

  await ref.set(
    {
      // Generated values.
      content: draft.content,
      images: draft.images,
      references: draft.references,
      metaDescription: draft.metaDescription,
      featuredImage: draft.featuredImage,
      featuredImageCredit: draft.featuredImageCredit,
      excerpt: draft.excerpt,
      tags: draft.tags.length > 0 ? draft.tags : post.tags,
      // Provenance, so a post written before the contract can be told apart
      // from one written after it.
      promptVersion: PROMPT_VERSION,
      promptFingerprint: promptFingerprint(),
      rewriteCount: ((snap.data() as { rewriteCount?: number }).rewriteCount ?? 0) + 1,
      revisedAt: now,
      updatedAt: now,
      revisions,
      // Preserved on purpose. Restated so a partial update cannot drop them,
      // but only when they hold a value: Firestore rejects `undefined`, and a
      // post whose `author` was never set would fail the whole write.
      ...(title ? { title } : {}),
      slug: typeof post.slug === "string" ? post.slug : slug,
      ...(post.status !== undefined ? { status: post.status } : {}),
      ...(post.author !== undefined ? { author: post.author } : {}),
      ...(post.lang !== undefined ? { lang: post.lang } : {}),
    },
    { merge: true },
  );

  return {
    slug,
    written: true,
    gaps,
    words: draft.content.replace(/<[^>]*>/g, " ").split(/\s+/).filter(Boolean).length,
    sections: (draft.content.match(/<h2[\s>]/gi) ?? []).length,
    images: (draft.content.match(/<img[\s>]/gi) ?? []).length,
    references: draft.references.length,
  };
}

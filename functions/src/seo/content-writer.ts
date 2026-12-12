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
import { pickBodyImages, pickFeaturedImage } from "./thumbnails";
import {
  searchUnsplashPhotos,
  trackUnsplashDownloads,
  unsplashPhotoId,
  type UnsplashPhoto,
} from "./unsplash";
import { isUsableTopic } from "./topic-quality";
import {
  countUnsourcedBlocks,
  linkCitations,
  normalizeReferences,
  stripRepeatedImages,
  stripUnsourcedFigures,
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
}

const MAX_BRIEFS_PER_RUN = 5;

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
 * Choose the images for one post.
 *
 * Unsplash first, because the curated pool is twelve photos and the article
 * contract asks for 4–6 images per post: twelve photos cannot cover more than
 * two posts without repeating. One search returns the cover plus every body
 * slot, so the cover is guaranteed not to be one of the body images.
 *
 * Falls back to the curated pool when the key is missing or the search fails —
 * a repeated cover is a cosmetic defect, a skipped draft is a lost week.
 */
async function resolveImages(keyword: string, usedImages: string[]): Promise<DraftImages> {
  const apiKey = process.env.UNSPLASH_ACCESS_KEY;
  if (apiKey) {
    const usedPhotoIds = usedImages
      .map((url) => unsplashPhotoId(url))
      .filter((id): id is string => Boolean(id));

    const photos = await searchUnsplashPhotos(keyword, {
      apiKey,
      usedPhotoIds,
      count: BODY_IMAGE_SLOTS + 1,
    });

    if (photos.length > 1) {
      const [cover, ...body] = photos;
      const coverUrl = cover!.url;
      return {
        cover: { url: coverUrl, credit: cover!.credit },
        body: topUpBodyImages(
          body.map((photo) => ({ url: photo.url, label: photo.credit.name })),
          usedImages,
          coverUrl,
        ),
        photos,
        short: false,
      };
    }
    console.warn(
      "[seo-agent] unsplash returned no usable photos for",
      keyword,
      "— falling back to the curated pool.",
    );
  }

  const seeded = pickFeaturedImage(keyword, usedImages);
  const body = pickBodyImages(BODY_IMAGE_SLOTS, [...usedImages, seeded]);
  return {
    cover: { url: seeded, credit: null },
    body,
    photos: [],
    short: body.length < MIN_BODY_IMAGES,
  };
}

/** Fill the body up to the bottom of the 4–6 range from the curated pool. */
function topUpBodyImages(
  body: DraftImage[],
  usedImages: string[],
  coverUrl: string,
): DraftImage[] {
  if (body.length >= MIN_BODY_IMAGES) return body;
  // The cover must be excluded too. `usedImages` only holds OTHER posts'
  // images — this post's cover was chosen moments ago and is not in it, so
  // without this the top-up could hand back the cover as a body image and the
  // article would show the same picture twice.
  const exclude = [...usedImages, coverUrl, ...body.map((image) => image.url)];
  return [...body, ...pickBodyImages(MIN_BODY_IMAGES - body.length, exclude)];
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
    return await tryGemini(apiKey, keyword, outline, usedImages);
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
    (photo) => photo.url === images.cover.url || content.includes(photo.url),
  );
  await trackUnsplashDownloads(used, apiKey);
}

async function tryGemini(
  apiKey: string,
  keyword: string,
  outline: string[],
  usedImages: string[],
): Promise<BlogDraft | null> {
  const mod = (await import("@google/generative-ai")) as unknown as {
    GoogleGenerativeAI: new (k: string) => {
      getGenerativeModel: (o: { model: string }) => {
        generateContent: (p: string) => Promise<{
          response: { text: () => string };
        }>;
      };
    };
  };
  const genAI = new mod.GoogleGenerativeAI(apiKey);
  const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });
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

Write a blog post draft targeting the keyword: "${keyword}"

Use this outline:
${outline.map((s, i) => `${i + 1}. ${s}`).join("\n")}

${BLOG_BODY_RULES_2026}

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
  the draft is saved, so inventing one wastes the words around it.
- Never invent a source. Three real references beat eight plausible ones.`;
  const result = await model.generateContent(prompt);
  const raw = result.response.text();
  const json = raw
    .replace(/```(?:json)?\s*/g, "")
    .replace(/```\s*$/g, "")
    .trim();
  const parsed = JSON.parse(json) as Partial<BlogDraft>;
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
      .filter((image) => content.includes(image.url))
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
  return [
    `What is ${keyword}?`,
    `When to invest in ${keyword}`,
    `How to evaluate providers`,
    `Cost & ROI`,
    `Common pitfalls`,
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

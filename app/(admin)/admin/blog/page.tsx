"use client";

import { buildTrainedPrompt } from "@/lib/utils/ai-system-prompt";
import { PROMPT_VERSION, promptFingerprint } from "@/lib/utils/ai-design-2026";
import { useState, useRef } from "react";
import { useCollection } from "@/hooks/useCollection";
import {
  PageHeader,
  AdminTabs,
  DataTable,
  StatusBadge,
  Modal,
  useToast,
} from "@/components/admin";
import type { Column } from "@/components/admin";
import { Button, Input } from "@/components/ui";
import { AIPromptButton, RichTextEditor } from "@/components/admin";
import { uploadFile } from "@/lib/firebase/storage";
import type { BlogPost, BlogPostFormData, BlogReference } from "@/lib/types/content";
import Image from "next/image";
import { translateBlogInBackground } from "@/lib/firebase/translate";
import { parseAiJson } from "@/lib/utils/ai-json";
import { slugify } from "@/lib/utils/slug";
import { measureArticleVisuals, visualGaps } from "@/lib/utils/article-visuals";
import { unsourcedFigures } from "@/lib/utils/blog-citations";
import { isCuratedThumbnail, pickFeaturedImage } from "@/lib/constants/blog-images";

/** Cover returned by /api/admin/unsplash. */
interface CoverPhoto {
  url: string;
  photoId: string;
  credit: { name: string; url: string };
}

const emptyPost: BlogPostFormData = {
  title: "",
  slug: "",
  excerpt: "",
  content: "",
  tags: [],
  metaDescription: "",
  status: "draft",
  featuredImage: "",
  images: [],
  attachments: [],
  references: [],
};

/**
 * Ask the server to expire the blog caches so the change is live on the next visit.
 *
 * Best-effort: the pages also revalidate on their own 300 s timer, so a failed
 * hint costs a few minutes of lag, never the save.
 */
async function revalidateNews(slug: string): Promise<void> {
  try {
    await fetch("/api/admin/revalidate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slug }),
    });
  } catch {
    // The 300 s revalidate still picks the change up.
  }
}

export default function BlogPage() {
  const { data: posts, loading, error, refetch, add, edit, del } = useCollection<BlogPost>("blog", {
    orderByField: "createdAt",
  });
  const { toast } = useToast();
  const attachInputRef = useRef<HTMLInputElement>(null);

  const [tab, setTab] = useState("all");
  const [modalOpen, setModalOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [selected, setSelected] = useState<BlogPost | null>(null);
  const [form, setForm] = useState<BlogPostFormData>(emptyPost);
  const [uploading, setUploading] = useState(false);
  const [coverLoading, setCoverLoading] = useState(false);

  // AI generation (state reserved for future inline AI prompt UI)

  /**
   * Tell the author when a body is all prose or has no sources.
   *
   * The generator asks for figures, tables and metric blocks, but a prompt is a
   * request — this is the check that actually notices. It never blocks a save:
   * a short post is sometimes the right answer, and the author decides.
   */
  function warnOnThinContent(html: string, references: BlogReference[] = []) {
    const gaps = visualGaps(measureArticleVisuals(html));
    if (references.length === 0) gaps.push("no sources cited");
    // A figure in a strip is the easiest thing on the page to invent, and the
    // most persuasive to a reader. Name them rather than shipping them quietly.
    const unsourced = unsourcedFigures(html);
    if (unsourced.length > 0) {
      const shown = unsourced.slice(0, 3).map((figure) => `"${figure.value}"`).join(", ");
      gaps.push(
        `${unsourced.length} unsourced figure${unsourced.length === 1 ? "" : "s"} (${shown})`,
      );
    }
    if (gaps.length > 0) {
      toast(`Saved, but the post is thin: ${gaps.join(", ")}.`, "info");
    }
  }

  const filtered = posts.filter((p) => tab === "all" || p.status === tab);

  const tabs = [
    { label: "All", value: "all", badge: posts.length },
    { label: "Draft", value: "draft", badge: posts.filter((p) => p.status === "draft").length },
    { label: "Published", value: "published", badge: posts.filter((p) => p.status === "published").length },
  ];

  function openModal(post?: BlogPost) {
    if (post) {
      setSelected(post);
      setForm({
        title: post.title,
        slug: post.slug,
        excerpt: post.excerpt,
        content: post.content,
        tags: post.tags || [],
        metaDescription: post.metaDescription || "",
        status: post.status,
        featuredImage: post.featuredImage || "",
        featuredImageCredit: post.featuredImageCredit ?? null,
        images: post.images || [],
        attachments: post.attachments || [],
        // Without this an edit dropped the post's sources on save: the form is
        // written back whole, and the field was never populated from the post.
        references: post.references || [],
      });
    } else {
      setSelected(null);
      setForm(emptyPost);
    }
    setModalOpen(true);
  }

  // ── Cover photo ───────────────────────────────────
  function coverQuery(source: Partial<BlogPostFormData>): string {
    return [source.title, ...(source.tags ?? []), source.excerpt]
      .filter(Boolean)
      .join(" ")
      .trim();
  }

  async function requestCoverPhoto(query: string): Promise<CoverPhoto | null> {
    try {
      const res = await fetch("/api/admin/unsplash", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query,
          used: posts.map((post) => post.featuredImage).filter(Boolean),
        }),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { cover?: CoverPhoto };
      return data.cover ?? null;
    } catch {
      return null;
    }
  }

  /** Put a cover in the form and make sure it shows in the image gallery. */
  function applyCover(cover: CoverPhoto) {
    setForm((current) => ({
      ...current,
      featuredImage: cover.url,
      featuredImageCredit: cover.credit,
      images: [...(current.images ?? []).filter((url) => url !== cover.url), cover.url],
    }));
  }

  /** Fill an empty or generated cover without overwriting a deliberate pick. */
  async function applyAutomaticCover(query: string) {
    const cover = await requestCoverPhoto(query);
    if (!cover) return;
    setForm((current) => {
      if (current.featuredImage && !isCuratedThumbnail(current.featuredImage)) return current;
      return {
        ...current,
        featuredImage: cover.url,
        featuredImageCredit: cover.credit,
        images: [...(current.images ?? []).filter((url) => url !== cover.url), cover.url],
      };
    });
  }

  async function handleFindCover() {
    setCoverLoading(true);
    try {
      const cover = await requestCoverPhoto(
        coverQuery(form) || "business office",
      );
      if (!cover) {
        toast("Could not find a cover — try again", "error");
        return;
      }
      applyCover(cover);
      toast("Cover photo updated", "success");
    } finally {
      setCoverLoading(false);
    }
  }

  /**
   * Cover a post should ship with.
   *
   * A deliberate pick (an upload or a live Unsplash photo) is kept. An empty
   * value or one of the twelve curated fallbacks is replaced with a photo the
   * blog has not used yet — the fallback is what made new posts repeat an image.
   */
  async function resolveCover(
    source: Pick<
      BlogPostFormData,
      "title" | "tags" | "excerpt" | "featuredImage" | "featuredImageCredit" | "images"
    >,
  ): Promise<{
    featuredImage: string;
    featuredImageCredit: CoverPhoto["credit"] | null;
    images: string[];
  }> {
    const query = coverQuery(source);
    const featuredImage = source.featuredImage ?? "";
    const images = [...(source.images ?? [])];

    if (featuredImage && !isCuratedThumbnail(featuredImage)) {
      return { featuredImage, featuredImageCredit: source.featuredImageCredit ?? null, images };
    }

    const cover = await requestCoverPhoto(query || source.title);
    if (!cover) {
      return {
        featuredImage: featuredImage || pickFeaturedImage(query),
        featuredImageCredit: source.featuredImageCredit ?? null,
        images,
      };
    }

    if (!images.includes(cover.url)) images.push(cover.url);
    return { featuredImage: cover.url, featuredImageCredit: cover.credit, images };
  }

  // ── Attachment upload handler ─────────────────────
  async function handleAttachmentUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      const folder = `blog/${selected?.id || "new_" + Date.now()}/attachments`;
      const attachments = [...(form.attachments ?? [])];
      const images = [...(form.images ?? [])];
      for (const file of Array.from(files)) {
        const result = await uploadFile(file, folder);
        attachments.push({ name: result.name, url: result.url, type: result.type });
        // Images belong in the gallery too: that is what renders in the post
        // and what the cover picker chooses from.
        if (result.type.startsWith("image/")) images.push(result.url);
      }
      setForm({
        ...form,
        attachments,
        images,
        featuredImage: form.featuredImage || images[0] || "",
      });
      toast(`${files.length} file(s) attached`, "success");
    } catch {
      toast("Upload failed", "error");
    } finally {
      setUploading(false);
      if (attachInputRef.current) attachInputRef.current.value = "";
    }
  }

  function removeImage(index: number) {
    const imgs = [...(form.images || [])];
    const removed = imgs.splice(index, 1)[0];
    setForm({
      ...form,
      images: imgs,
      featuredImage: form.featuredImage === removed ? (imgs[0] || "") : form.featuredImage,
      featuredImageCredit: form.featuredImage === removed ? null : form.featuredImageCredit,
    });
  }

  function removeAttachment(index: number) {
    const atts = [...(form.attachments || [])];
    atts.splice(index, 1);
    setForm({ ...form, attachments: atts });
  }

  // ── Reference list ──────────────────────────
  function updateReference(index: number, patch: Partial<BlogReference>) {
    setForm((current) => ({
      ...current,
      references: (current.references ?? []).map((reference, i) =>
        i === index ? { ...reference, ...patch } : reference,
      ),
    }));
  }

  function addReference() {
    setForm((current) => ({
      ...current,
      references: [...(current.references ?? []), { label: "" }],
    }));
  }

  function removeReference(index: number) {
    setForm((current) => ({
      ...current,
      references: (current.references ?? []).filter((_, i) => i !== index),
    }));
  }

  /** Trim the rows and drop the ones an author added but never filled in. */
  function cleanReferences(references: BlogReference[] | undefined): BlogReference[] {
    return (references ?? [])
      .map((reference) => ({
        label: reference.label.trim(),
        url: reference.url?.trim() || undefined,
        source: reference.source?.trim() || undefined,
        year: reference.year?.trim() || undefined,
      }))
      .filter((reference) => reference.label.length > 0);
  }

  /**
   * Validate and write the open modal's form.
   *
   * Returns null after toasting when validation fails. `publish` flips the
   * status and stamps `publishedAt` in the same write, so editing a draft and
   * clicking Publish no longer drops the edits that were never saved.
   */
  async function persistForm(
    publish: boolean,
  ): Promise<{ slug: string; references: BlogReference[]; isPublished: boolean } | null> {
    if (!form.title.trim()) {
      toast("Title is required", "error");
      return null;
    }
    // Derive a URL-safe slug from the title when none was typed — a raw title
    // saved as the slug produced unreachable URLs like /news/My%20Post.
    const slug = slugify(form.slug || form.title);
    if (!slug) {
      toast("Slug is required", "error");
      return null;
    }

    const cover = await resolveCover(form);
    const references = cleanReferences(form.references);
    const status = publish ? "published" : form.status;
    const values = { ...form, ...cover, slug, references, status };

    if (selected) {
      await edit(
        selected.id,
        publish ? { ...values, publishedAt: new Date().toISOString() } : values,
      );
    } else {
      await add(values);
    }

    return { slug, references, isPublished: status === "published" };
  }

  async function handleSave() {
    setSaving(true);
    try {
      const saved = await persistForm(false);
      if (!saved) return;
      toast(selected ? "Post updated" : "Post created");
      setModalOpen(false);
      if (saved.isPublished) await revalidateNews(saved.slug);
      warnOnThinContent(form.content ?? "", saved.references);
    } catch {
      toast("Failed to save post", "error");
    } finally {
      setSaving(false);
    }
  }

  async function handlePublish() {
    if (!selected) return;
    setPublishing(true);
    try {
      const saved = await persistForm(true);
      if (!saved) return;
      // Fire-and-forget: translate the post to Spanish in the background
      translateBlogInBackground(
        selected.id,
        form.title,
        form.excerpt ?? "",
        form.content ?? "",
        selected.lang ?? "en",
      );
      toast("Post published!");
      setModalOpen(false);
      await revalidateNews(saved.slug);
      warnOnThinContent(form.content ?? "", saved.references);
    } catch {
      toast("Failed to publish", "error");
    } finally {
      setPublishing(false);
    }
  }

  async function handleDelete() {
    if (!selected) return;
    setDeleting(true);
    try {
      await del(selected.id);
      toast("Post deleted");
      setDeleteOpen(false);
      setModalOpen(false);
      if (selected.status === "published") await revalidateNews(selected.slug);
      setSelected(null);
    } catch {
      toast("Failed to delete post", "error");
    } finally {
      setDeleting(false);
    }
  }

  const columns: Column<BlogPost>[] = [
    {
      key: "title",
      header: "Title",
      render: (p) => (
        <div className="flex items-center gap-3">
          {p.featuredImage ? (
            <div className="relative w-10 h-10 shrink-0">
              <Image src={p.featuredImage} alt={`${p.title} featured image`} fill className="rounded-lg object-cover" />
            </div>
          ) : (
            <div className="w-10 h-10 rounded-lg bg-gray-10 shrink-0 flex items-center justify-center">
              <svg className="w-5 h-5 text-gray-30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><polyline points="21 15 16 10 5 21" /></svg>
            </div>
          )}
          <div className="min-w-0">
            <p className="font-medium text-gray-90">{p.title}</p>
            <p className="text-xs text-gray-50 mt-0.5 truncate max-w-xs">{p.excerpt}</p>
          </div>
        </div>
      ),
    },
    {
      key: "tags",
      header: "Tags",
      render: (p) =>
        p.tags?.length ? (
          <div className="flex flex-wrap gap-1">
            {p.tags.slice(0, 3).map((tag) => (
              <span key={tag} className="rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">
                {tag}
              </span>
            ))}
          </div>
        ) : (
          "—"
        ),
    },
    {
      key: "status",
      header: "Status",
      render: (p) => (
        <StatusBadge
          status={p.status}
          variant={p.status === "published" ? "success" : "default"}
        />
      ),
    },
    {
      key: "publishedAt",
      header: "Published",
      render: (p) => (p.publishedAt ? new Date(p.publishedAt).toLocaleDateString() : "—"),
    },
  ];

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Blog"
        description="Create and manage blog posts — AI-assisted writing included"
        actions={
          <div className="flex items-center gap-2">
            <AIPromptButton
              section="Blog AI"
              description="Generate a full blog post from a topic description. The AI will create a title, slug, excerpt, content, tags, and meta description."
              placeholder="Describe your blog post topic... e.g. 'How virtual assistants can save startups 20 hours per week'"
              previewable
              previewLabel="Preview Post"
              onResult={(raw) => {
                try {
                  const result = parseAiJson<Partial<BlogPostFormData>>(raw);
                  const generated = {
                    ...emptyPost,
                    ...result,
                    status: "draft" as const,
                    tags: result.tags ?? [],
                    // The cover comes from Unsplash's live search, not the
                    // model: a model picking from twelve photos is what made
                    // every new post repeat the same image.
                    featuredImage: "",
                    featuredImageCredit: null,
                    // Provenance, same shape the SEO agent writes. Without it
                    // there is no way to tell which prompt produced this body.
                    prompt: { version: PROMPT_VERSION, fingerprint: promptFingerprint() },
                  };
                  setSelected(null);
                  setForm(generated);
                  setModalOpen(true);
                  toast("AI content loaded — edit and save when ready", "success");
                  void applyAutomaticCover(coverQuery(generated));
                } catch {
                  toast("AI returned an unreadable response — try again", "error");
                }
              }}
              buildPrompt={(input) =>
                // The body rules live in BLOG_BODY_RULES_2026 and are injected by
                // `includeBlogRules`. This string only describes the JSON envelope
                // — it used to restate the old `<style>` / gradient / wave-divider
                // instructions, which the renderer strips and which produced the
                // dashboard-looking bodies this page is supposed to avoid.
                buildTrainedPrompt("Blog", `Write a complete blog post about: "${input}"

Return ONLY valid JSON with these fields:
- title: compelling blog title (SEO-optimized, under 60 chars)
- slug: URL-friendly slug
- excerpt: 1-2 sentence summary used as the lede
- content: the full article body as semantic HTML, following BLOG BODY RULES.
  Those rules are injected into this prompt and are the only source of truth for
  word count, section count, image count, visual variety and citations — do not
  substitute an older word count or a different mix from memory.
  NEVER use <h1> — the page renders the post title as the only H1.
  Never use the same image URL twice in one post, and never invent one.
- references: array of the sources cited above, in citation order:
  [{ "label": "Title of the page or report", "url": "https://…", "source": "Publisher", "year": "2025" }]
  Only sources you were given or can name as a primary publisher. If a claim
  cannot be sourced, remove the claim rather than inventing a citation.
- tags: array of 3-5 relevant tags
- metaDescription: SEO meta description (150-160 chars)

Do NOT return a featuredImage: the editor fetches a unique cover from Unsplash
after generation, so any image URL you invent will be discarded.

Return ONLY valid JSON, no markdown fences.`, "", { includeCompetitors: true, includeDesignSystem: true, includeBlogRules: true, includeCRO: true })
              }
            />
            <Button size="sm" onClick={() => openModal()}>
              + New Post
            </Button>
          </div>
        }
      />

      <AdminTabs tabs={tabs} defaultValue="all" onChange={setTab} />

      <DataTable
        columns={columns}
        data={filtered}
        keyExtractor={(p) => p.id}
        onRowClick={(p) => openModal(p)}
        loading={loading}
        error={error}
        onRetry={refetch}
        emptyMessage="No posts yet — create one or let AI generate a draft"
      />

      {/* Create / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={selected ? "Edit Post" : "New Post"}
        size="lg"
        footer={
          <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto sm:justify-end">
            {selected && (
              <Button variant="danger" size="sm" onClick={() => setDeleteOpen(true)} className="w-full sm:w-auto">
                Delete
              </Button>
            )}
            {selected?.status === "draft" && (
              <Button variant="outline" size="sm" onClick={handlePublish} isLoading={publishing} className="w-full sm:w-auto">
                Publish
              </Button>
            )}
            {selected && (
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  window.open(
                    selected.status === "published"
                      ? `/news/${selected.slug}`
                      : `/news/preview/${selected.id}`,
                    "_blank",
                    "noopener,noreferrer",
                  )
                }
                className="w-full sm:w-auto"
              >
                <svg className="w-4 h-4 mr-1" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z" /><circle cx="12" cy="12" r="3" /></svg>
                View
              </Button>
            )}
            <div className="flex-1 hidden sm:block" />
            <Button variant="outline" size="sm" onClick={() => setModalOpen(false)} className="w-full sm:w-auto">
              Cancel
            </Button>
            <Button size="sm" onClick={handleSave} isLoading={saving} className="w-full sm:w-auto">
              {selected ? "Save Changes" : "Save Draft"}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <Input label="Title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <Input label="Slug" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} />
          <Input label="Excerpt" value={form.excerpt} onChange={(e) => setForm({ ...form, excerpt: e.target.value })} />
          <Input label="Meta Description" value={form.metaDescription} onChange={(e) => setForm({ ...form, metaDescription: e.target.value })} />
          <RichTextEditor
            label="Content"
            value={form.content}
            onChange={(val) => setForm({ ...form, content: val })}
            placeholder="Write your blog post content..."
            minHeight="250px"
          />
          <Input
            label="Tags (comma-separated)"
            value={form.tags?.join(", ") || ""}
            onChange={(e) => setForm({ ...form, tags: e.target.value.split(",").map((t) => t.trim()).filter(Boolean) })}
          />

          {/* ── References ──────────────────────── */}
          <div className="rounded-lg border border-border p-3">
            <div className="mb-2 flex items-start justify-between gap-3">
              <div>
                <label className="text-sm font-medium text-gray-100">References</label>
                <p className="text-xs text-gray-50">
                  Sources cited in the body, in citation order. Row 1 is what
                  <code className="mx-1">[1]</code> links to. An unsourced claim
                  should be removed, not published.
                </p>
              </div>
              <Button variant="outline" size="sm" onClick={addReference}>
                + Source
              </Button>
            </div>
            {(form.references?.length ?? 0) === 0 ? (
              <p className="text-xs text-gray-50">No sources yet.</p>
            ) : (
              <div className="space-y-2">
                {(form.references ?? []).map((reference, index) => (
                  <div
                    key={index}
                    className="grid gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_minmax(0,1fr)_5rem_auto]"
                  >
                    <Input
                      label={`Label ${index + 1}`}
                      value={reference.label}
                      onChange={(e) => updateReference(index, { label: e.target.value })}
                      placeholder="Title of the page or report"
                    />
                    <Input
                      label="URL"
                      value={reference.url ?? ""}
                      onChange={(e) => updateReference(index, { url: e.target.value })}
                      placeholder="https://…"
                    />
                    <Input
                      label="Publisher"
                      value={reference.source ?? ""}
                      onChange={(e) => updateReference(index, { source: e.target.value })}
                    />
                    <Input
                      label="Year"
                      value={reference.year ?? ""}
                      onChange={(e) => updateReference(index, { year: e.target.value })}
                    />
                    <div className="flex items-end">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => removeReference(index)}
                        aria-label={`Remove reference ${index + 1}`}
                      >
                        Remove
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* ── Images ──────────────────────────────── */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-sm font-medium text-gray-100">Images</label>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={handleFindCover} isLoading={coverLoading}>
                  <svg className="w-4 h-4 mr-1" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M23 19a2 2 0 01-2 2H3a2 2 0 01-2-2V8a2 2 0 012-2h4l2-3h6l2 3h4a2 2 0 012 2z" /><circle cx="12" cy="13" r="4" /></svg>
                  Find cover
                </Button>
              </div>
            </div>
            {(form.images?.length ?? 0) > 0 ? (
              <div className="grid grid-cols-4 gap-2">
                {form.images!.map((url, i) => (
                  <div key={i} className="relative group w-full h-20">
                    <Image src={url} alt={`Blog image ${i + 1}`} fill className="rounded-lg object-cover" />
                    {url === form.featuredImage && (
                      <span className="absolute top-1 left-1 bg-primary text-primary-foreground text-[10px] px-1.5 py-0.5 rounded">Featured</span>
                    )}
                    <div className="absolute top-1 right-1 flex gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity">
                      {url !== form.featuredImage && (
                        <button
                          onClick={() => setForm({ ...form, featuredImage: url, featuredImageCredit: null })}
                          className="bg-gray-10/90 text-gray-60 rounded p-0.5 hover:text-primary"
                          title="Set as featured"
                        >
                          <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" /></svg>
                        </button>
                      )}
                      <button
                        onClick={() => removeImage(i)}
                        className="bg-gray-10/90 text-gray-60 rounded p-0.5 hover:text-error-text"
                        title="Remove"
                      >
                        <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-gray-50">No images — attach one below or find a cover</p>
            )}
          </div>

          {/* ── Attachments ─────────────────────────── */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <div>
                <label className="text-sm font-medium text-gray-100">Attachments</label>
                <p className="text-xs text-gray-50">The one uploader: files and images. Images also join the gallery above.</p>
              </div>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={() => attachInputRef.current?.click()} isLoading={uploading}>
                  <svg className="w-4 h-4 mr-1" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21.44 11.05l-9.19 9.19a6 6 0 01-8.49-8.49l9.19-9.19a4 4 0 015.66 5.66l-9.2 9.19a2 2 0 01-2.83-2.83l8.49-8.48" /></svg>
                  Attach
                </Button>
                <input ref={attachInputRef} type="file" multiple className="hidden" aria-label="Upload blog post attachments" onChange={handleAttachmentUpload} />
              </div>
            </div>
            {(form.attachments?.length ?? 0) > 0 ? (
              <div className="space-y-1">
                {form.attachments!.map((att, i) => (
                  <div key={i} className="flex items-center justify-between py-1.5 px-2 rounded-lg bg-gray-10 text-sm">
                    <div className="flex items-center gap-2 min-w-0">
                      <svg className="w-4 h-4 text-gray-50 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" /><polyline points="14 2 14 8 20 8" /></svg>
                      <a href={att.url} target="_blank" rel="noopener noreferrer" className="text-gray-70 hover:text-primary truncate">{att.name}</a>
                    </div>
                    <button
                      onClick={() => removeAttachment(i)}
                      className="text-gray-50 hover:text-error-text shrink-0 ml-2"
                      aria-label="Remove attachment"
                    >
                      <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-gray-50">No attachments</p>
            )}
          </div>
        </div>
      </Modal>

      {/* Delete Confirm */}
      <Modal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title="Delete Post"
        size="sm"
        footer={
          <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto sm:justify-end">
            <Button variant="outline" size="sm" onClick={() => setDeleteOpen(false)} className="w-full sm:w-auto">
              Cancel
            </Button>
            <Button variant="danger" size="sm" onClick={handleDelete} isLoading={deleting} className="w-full sm:w-auto">
              Delete
            </Button>
          </div>
        }
      >
        <p className="text-sm text-gray-70">
          Are you sure you want to delete <strong>{selected?.title}</strong>? This action cannot be undone.
        </p>
      </Modal>
    </div>
  );
}

"use client";

import { useState } from "react";
import { PageHeader, useToast } from "@/components/admin";
import { Button } from "@/components/ui";
import {
  FORMATS,
  FORMAT_IDS,
  LIMITS,
  creativeFilename,
  type CreativeFormat,
} from "@/lib/brand/creative";

/**
 * Image studio — a brief in, a designed social post out.
 *
 * The AI art director builds every post from scratch: it chooses the layout,
 * the shapes, the photos, the colours, the type, the logo placement and every
 * word (see `lib/brand/creative-pipeline.ts`). Satori draws the result in real
 * fonts. A click returns two concepts; the design JSON comes back with the
 * image, so a refinement ("make the headline bigger") edits the selected
 * design instead of starting over.
 *
 * Each generation is remembered server-side, so "Design another" moves to a
 * new layout. The vote buttons teach the memory: approved designs become the
 * bar to match, rejected ones are listed as approaches not to repeat.
 */

interface RenderedImage {
  dataUrl: string;
  width: number;
  height: number;
  filename: string;
}

interface StudioPlan {
  composition: string;
  caption: string;
  hashtags: string[];
}

interface PhotoCredit {
  name: string;
  url: string;
}

interface DesignReview {
  passed: boolean;
  issues: string[];
}

interface Concept {
  id: string | null;
  plan: StudioPlan;
  design: unknown;
  photos: PhotoCredit[];
  review?: DesignReview | null;
  image: RenderedImage | null;
}

interface CreativeResponse {
  concepts?: Concept[];
  error?: string;
}

type Verdict = "approved" | "rejected";

const MAX_INSTRUCTION = 400;

export default function ImageStudioPage() {
  const { toast } = useToast();

  const [brief, setBrief] = useState("");
  const [format, setFormat] = useState<CreativeFormat>("feed");

  const [busy, setBusy] = useState(false);
  const [concepts, setConcepts] = useState<Concept[]>([]);
  const [active, setActive] = useState(0);
  const [caption, setCaption] = useState("");
  const [verdicts, setVerdicts] = useState<Record<string, Verdict>>({});
  const [voting, setVoting] = useState(false);
  const [instruction, setInstruction] = useState("");

  const current = concepts[active] ?? null;
  const plan = current?.plan ?? null;
  const image = current?.image ?? null;
  const photos = current?.photos ?? [];
  const review = current?.review ?? null;
  const verdict = current?.id ? (verdicts[current.id] ?? null) : null;

  const tooLong = brief.length > LIMITS.brief;
  const canGenerate = brief.trim().length >= 10 && !tooLong && !busy;
  const canRefine =
    Boolean(current?.design) && instruction.trim().length >= 3 && !tooLong && !busy;

  /** One request — a fresh pair of concepts, or a refinement of the current one. */
  async function request(change?: string) {
    setBusy(true);
    try {
      const body: Record<string, unknown> = { brief, format };
      if (change) {
        body.instruction = change;
        body.previous = current?.design;
      }
      const res = await fetch("/api/brand/creative", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as CreativeResponse;

      if (!res.ok) {
        toast(data.error ?? "Could not build the post", "error");
        return;
      }

      const next = (data.concepts ?? []).filter((concept) => concept.plan);
      if (next.length === 0) {
        toast("The design came back empty. Try again.", "error");
        return;
      }
      setConcepts(next);
      setActive(0);
      setCaption(next[0].plan.caption);
      setVerdicts({});
      if (change) setInstruction("");
      toast(change ? "Change applied" : "Posts ready", "success");
    } catch {
      toast("Could not reach the server", "error");
    } finally {
      setBusy(false);
    }
  }

  function generate() {
    return request();
  }

  function refine() {
    if (!canRefine) return;
    return request(instruction.trim().slice(0, MAX_INSTRUCTION));
  }

  function selectConcept(index: number) {
    setActive(index);
    setCaption(concepts[index]?.plan.caption ?? "");
  }

  async function vote(next: Verdict) {
    if (!current?.id || voting) return;
    setVoting(true);
    try {
      const res = await fetch("/api/brand/creative/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ format, id: current.id, verdict: next }),
      });
      if (!res.ok) {
        toast("Could not save the vote", "error");
        return;
      }
      setVerdicts((prev) => ({ ...prev, [current.id as string]: next }));
      toast(
        next === "approved"
          ? "Saved — the next designs will match this"
          : "Saved — this approach will be avoided",
        "success",
      );
    } catch {
      toast("Could not reach the server", "error");
    } finally {
      setVoting(false);
    }
  }

  async function copy(label: string, value: string) {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      toast(`${label} copied`, "success");
    } catch {
      toast("Clipboard is blocked in this browser", "error");
    }
  }

  function download() {
    if (!image) return;
    const link = document.createElement("a");
    link.href = image.dataUrl;
    link.download = image.filename || creativeFilename(format);
    link.click();
  }

  const hashtagLine = plan ? plan.hashtags.map((tag) => `#${tag}`).join(" ") : "";
  const fullPost = [caption, hashtagLine].filter(Boolean).join("\n\n");

  return (
    <div className="space-y-6">
      <PageHeader
        title="Image studio"
        description="Describe the post. CreedaVA's AI designs two concepts — shapes, photos, type, colour, logo — and writes the caption."
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,25rem)_minmax(0,1fr)]">
        {/* ── Brief ───────────────────────────────────── */}
        <div className="space-y-5">
          <div>
            <label
              htmlFor="brief"
              className="mb-1 block text-sm font-medium text-gray-100"
            >
              What is this post about?
            </label>
            <textarea
              id="brief"
              value={brief}
              onChange={(e) => setBrief(e.target.value)}
              rows={7}
              placeholder="We just added 24/7 bilingual phone coverage. Small teams stop losing calls after hours without hiring anyone."
              className="w-full rounded-md border border-gray-40 bg-card px-4 py-2.5 text-sm text-gray-100 placeholder:text-gray-50 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <div className="mt-1 flex items-center justify-between text-xs">
              <span className="text-gray-50">
                A sentence or two is enough. Numbers you give here are the only
                ones it may use.
              </span>
              <span className={tooLong ? "text-error-text" : "text-gray-50"}>
                {brief.length}/{LIMITS.brief}
              </span>
            </div>
          </div>

          <div>
            <p className="mb-2 text-sm font-medium text-gray-100">Size</p>
            <div className="grid grid-cols-2 gap-1.5">
              {FORMAT_IDS.map((id) => {
                const activeFormat = id === format;
                const spec = FORMATS[id];
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setFormat(id)}
                    aria-pressed={activeFormat}
                    className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                      activeFormat
                        ? "border-primary bg-primary/10"
                        : "border-border bg-card hover:bg-gray-20"
                    }`}
                  >
                    <span
                      className={`block text-sm font-medium ${
                        activeFormat ? "text-primary" : "text-gray-100"
                      }`}
                    >
                      {spec.label}
                    </span>
                    <span className="block text-[11px] text-gray-50">
                      {spec.width}×{spec.height}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="mt-1 text-xs text-gray-50">{FORMATS[format].usage}</p>
          </div>

          <Button onClick={generate} disabled={!canGenerate} isLoading={busy}>
            {concepts.length > 0 ? "Design another" : "Design the post"}
          </Button>

          <div>
            <label
              htmlFor="instruction"
              className="mb-1 block text-sm font-medium text-gray-100"
            >
              Change this design
            </label>
            <textarea
              id="instruction"
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              rows={2}
              disabled={!current?.design}
              placeholder="Make the headline bigger. Use the dark green ground."
              className="w-full rounded-md border border-gray-40 bg-card px-4 py-2 text-sm text-gray-100 placeholder:text-gray-50 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50"
            />
            <div className="mt-1 flex items-center justify-between gap-2">
              <span className="text-xs text-gray-50">
                {current?.design
                  ? "Edits the design you have — layout, colour, copy or the photo."
                  : "Design the post first, then edit it here."}
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={refine}
                disabled={!canRefine}
                isLoading={busy}
              >
                Apply change
              </Button>
            </div>
          </div>

          <p className="text-xs text-gray-50">
            Each design is built from scratch and remembered, so the next one
            is different. Photos come from Unsplash. Nothing is uploaded.
          </p>
        </div>

        {/* ── Result ──────────────────────────────────── */}
        <div className="space-y-5">
          {!current && (
            <div className="rounded-xl border border-dashed border-border bg-card p-10 text-center">
              <p className="text-sm text-gray-70">
                Your creative and captions will appear here.
              </p>
            </div>
          )}

          {concepts.length > 1 && (
            <div className="grid grid-cols-2 gap-3">
              {concepts.map((concept, index) => (
                <button
                  key={concept.id ?? index}
                  type="button"
                  onClick={() => selectConcept(index)}
                  aria-pressed={index === active}
                  className={`overflow-hidden rounded-lg border-2 text-left transition-colors ${
                    index === active
                      ? "border-primary"
                      : "border-border hover:border-gray-40"
                  }`}
                >
                  {concept.image ? (
                    // eslint-disable-next-line @next/next/no-img-element -- data URL preview
                    <img
                      src={concept.image.dataUrl}
                      alt={`Concept ${index + 1}`}
                      className="block w-full"
                    />
                  ) : (
                    <div className="p-6 text-center text-xs text-gray-50">
                      No image
                    </div>
                  )}
                  <span className="block px-2 py-1 text-[11px] text-gray-50">
                    Concept {index + 1}
                  </span>
                </button>
              ))}
            </div>
          )}

          {current && image && (
            <div className="space-y-2">
              {/* Plain <img>: next/image would fetch through /_next/image
                  without the admin cookie and get a 401. The source is a data
                  URL, so there is nothing to optimize either. */}
              {/* eslint-disable-next-line @next/next/no-img-element -- see above */}
              <img
                src={image.dataUrl}
                alt="The designed post"
                className="w-full rounded-lg border border-border bg-gray-20"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-gray-50">
                  {image.width}×{image.height} · {plan?.composition}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => vote("approved")}
                    disabled={!current.id || voting || verdict !== null}
                  >
                    {verdict === "approved" ? "Approved" : "Looks good"}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => vote("rejected")}
                    disabled={!current.id || voting || verdict !== null}
                  >
                    {verdict === "rejected" ? "Noted" : "Not this"}
                  </Button>
                  <Button variant="outline" size="sm" onClick={download}>
                    Download PNG
                  </Button>
                </div>
              </div>
              {review === null && (
                <p className="text-[11px] text-gray-50">
                  The self-review could not run for this one — check it before
                  posting.
                </p>
              )}
              {review?.passed && (
                <p className="text-[11px] text-gray-50">
                  Self-review passed — checked for legibility, layout, brand
                  and facts.
                </p>
              )}
              {review && !review.passed && (
                <p className="text-[11px] text-error-text">
                  Self-review flagged: {review.issues.join("; ")}
                </p>
              )}
              {photos.length > 0 && (
                <p className="text-[11px] text-gray-50">
                  Photos:{" "}
                  {photos.map((photo, i) => (
                    <span key={photo.url}>
                      {i > 0 && ", "}
                      <a
                        href={photo.url}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="underline hover:text-gray-70"
                      >
                        {photo.name}
                      </a>
                    </span>
                  ))}{" "}
                  on Unsplash
                </p>
              )}
            </div>
          )}

          {current && !image && (
            <div className="rounded-xl border border-border bg-card p-4">
              <p className="text-sm text-gray-70">
                The words are ready below, but the image did not come through.
                Design another to try again.
              </p>
            </div>
          )}

          {current && plan && (
            <div className="rounded-xl border border-border bg-card p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-medium uppercase tracking-wide text-gray-50">
                  Caption
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => copy("Caption", fullPost)}
                >
                  Copy post
                </Button>
              </div>

              <textarea
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                rows={6}
                aria-label="Post caption"
                className="w-full rounded-md border border-gray-40 bg-card px-4 py-2.5 text-sm text-gray-100 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-ring"
              />

              {plan.hashtags.length > 0 && (
                <div className="mt-3">
                  <div className="mb-1 flex items-center justify-between">
                    <p className="text-xs font-medium text-gray-70">
                      Hashtags
                    </p>
                    <button
                      type="button"
                      onClick={() => copy("Hashtags", hashtagLine)}
                      className="text-xs font-medium text-primary hover:underline"
                    >
                      Copy
                    </button>
                  </div>
                  <p className="text-xs text-gray-50">{hashtagLine}</p>
                </div>
              )}

              <p className="mt-3 text-xs text-gray-50">
                Edit before posting. Copy post includes the hashtags.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

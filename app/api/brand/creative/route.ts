/**
 * /api/brand/creative — one brief in, a designed social post out.
 *
 * The art director model designs the post from scratch (see
 * `lib/brand/creative-pipeline.ts`); this handler is auth, validation, memory
 * and error mapping. Auth and budget mirror /api/ai: an admin session plus the
 * image limiter. Nothing is written to Storage — the PNG comes back as a data
 * URL and the client saves what it keeps. The design itself is remembered in
 * Firestore so the next prompt can avoid it and learn from the team's votes.
 */

import { NextRequest, NextResponse } from "next/server";
import { firebaseAIModel } from "@/lib/firebase/ai-server";
import type { CreativeAIClient } from "@/lib/brand/ai-client";
import { getAdminUidFromSession } from "@/lib/firebase/admin-session";
import { checkImageGenerationLimit } from "../../ai/rate-limit";
import {
  buildCreative,
  type DesignReview,
  type RefineRequest,
} from "@/lib/brand/creative-pipeline";
import { LIMITS, isFormat, type CreativeFormat } from "@/lib/brand/creative";
import { readDesignMemory, rememberDesign } from "@/lib/brand/creative-memory";

const MAX_INSTRUCTION = 400;

/** How many concepts one click produces. */
const CONCEPTS = 2;

const MESSAGES = {
  "planning-failed": "Could not design the post. Try again.",
  malformed: "The design came back malformed. Try again.",
  "render-failed": "Could not draw that composition. Try another angle.",
} as const;

interface StudioConcept {
  id: string | null;
  plan: { composition: string; caption: string; hashtags: string[] };
  design: unknown;
  photos: { name: string; url: string }[];
  review: DesignReview | null;
  image: { dataUrl: string; width: number; height: number; filename: string };
}

export async function POST(request: NextRequest) {
  const uid = await getAdminUidFromSession();
  if (!uid) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Expected a JSON body" }, { status: 400 });
  }

  const brief = typeof body.brief === "string" ? body.brief.trim() : "";
  if (brief.length < 10) {
    return NextResponse.json(
      { error: "Describe the post in a sentence or two" },
      { status: 400 },
    );
  }
  if (brief.length > LIMITS.brief) {
    return NextResponse.json(
      { error: `Keep the brief under ${LIMITS.brief} characters` },
      { status: 400 },
    );
  }

  const formatValue = typeof body.format === "string" ? body.format : "";
  if (!isFormat(formatValue)) {
    return NextResponse.json({ error: "Pick a size" }, { status: 400 });
  }
  const format: CreativeFormat = formatValue;

  // A refinement edits the current design instead of starting over: the
  // client sends the design it has back with a plain-language instruction.
  const instruction =
    typeof body.instruction === "string" ? body.instruction.trim().slice(0, MAX_INSTRUCTION) : "";
  const previous = body.previous;
  let refine: RefineRequest | undefined;
  if (instruction) {
    if (!previous || typeof previous !== "object" || Array.isArray(previous)) {
      return NextResponse.json(
        { error: "Send the design to change with the instruction" },
        { status: 400 },
      );
    }
    refine = { previous, instruction };
  }

  // Two concepts per click, so the studio offers a real choice. A refinement
  // edits one design and is always a single concept.
  const count = refine ? 1 : body.concepts === 1 ? 1 : CONCEPTS;

  // The image budget counts concepts — each one is a planning call plus a
  // vision review, so a two-concept click costs two units.
  const limited = await checkImageGenerationLimit(uid, count);
  if (!limited.allowed) {
    return NextResponse.json(
      { error: "Hourly image budget reached. Try again later." },
      { status: 429 },
    );
  }

  const memory = await readDesignMemory(format);
  const ai: CreativeAIClient = {
    models: {
      async generateContent(request) {
        const model = await firebaseAIModel(request.model, {
          generationConfig: {
            temperature: request.config?.temperature,
            responseMimeType: request.config?.responseMimeType,
          },
        });
        const result = await model.generateContent(
          request.contents as Parameters<typeof model.generateContent>[0],
        );
        return { text: result.response.text() };
      },
    },
  };
  const concepts: StudioConcept[] = [];
  let callMemory = memory;

  for (let i = 0; i < count; i += 1) {
    const result = await buildCreative(ai, brief, format, callMemory, refine);
    if (!result.ok) {
      if (concepts.length === 0) {
        return NextResponse.json(
          { error: MESSAGES[result.reason], plan: result.plan },
          { status: 502 },
        );
      }
      break;
    }
    const { plan, design, photos, review, image } = result.creative;
    const id = await rememberDesign({ format, brief, plan, design });
    concepts.push({ id, plan, design, photos, review, image });
    // The second concept must not repeat the first one's composition.
    callMemory = {
      ...memory,
      recent: [
        { id: id ?? "", brief, composition: plan.composition, verdict: null },
        ...memory.recent,
      ].slice(0, 8),
    };
  }

  return NextResponse.json({ ...concepts[0], concepts });
}

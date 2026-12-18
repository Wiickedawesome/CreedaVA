/**
 * The studio's memory — what the team approved, turned down and saw recently.
 *
 * Every generated design is saved under `brand-creatives/{format}/items` and
 * the text prompt reads the latest ones back: approved designs are shown as an
 * example of the level to match, turned-down ones and recent compositions are
 * listed to avoid. That is what makes "Design another" move to a new layout
 * across sessions and browsers, and what lets the art director improve from
 * the team's votes.
 *
 * Best-effort: a Firestore failure returns an empty memory (or null id) and
 * never blocks a render.
 */

import { adminDb, canUseAdminDb } from "@/lib/firebase-admin";
import type { CreativeFormat } from "./creative";
import type { CreativeDesign, DesignPlan } from "./creative-design";

export type DesignVerdict = "approved" | "rejected";

export interface DesignMemoryItem {
  id: string;
  brief: string;
  composition: string;
  verdict: DesignVerdict | null;
  design?: CreativeDesign;
}

export interface DesignMemory {
  approved: DesignMemoryItem[];
  rejected: DesignMemoryItem[];
  recent: DesignMemoryItem[];
}

const COLLECTION = "brand-creatives";
const ITEMS = "items";
const MEMORY_LIMIT = 24;

export function emptyMemory(): DesignMemory {
  return { approved: [], rejected: [], recent: [] };
}

function items(format: CreativeFormat) {
  return adminDb.collection(COLLECTION).doc(format).collection(ITEMS);
}

function isDesign(value: unknown): value is CreativeDesign {
  if (!value || typeof value !== "object") return false;
  const design = value as Record<string, unknown>;
  return typeof design.background === "object" && Array.isArray(design.elements);
}

export async function readDesignMemory(format: CreativeFormat): Promise<DesignMemory> {
  if (!canUseAdminDb) return emptyMemory();
  try {
    const snapshot = await items(format)
      .orderBy("createdAt", "desc")
      .limit(MEMORY_LIMIT)
      .get();

    const all: DesignMemoryItem[] = snapshot.docs.map((doc) => {
      const data = doc.data();
      const verdict =
        data.verdict === "approved" || data.verdict === "rejected"
          ? data.verdict
          : null;
      return {
        id: doc.id,
        brief: typeof data.brief === "string" ? data.brief : "",
        composition: typeof data.composition === "string" ? data.composition : "",
        verdict,
        design: isDesign(data.design) ? data.design : undefined,
      };
    });

    return {
      approved: all.filter((item) => item.verdict === "approved").slice(0, 4),
      rejected: all.filter((item) => item.verdict === "rejected").slice(0, 6),
      recent: all.filter((item) => item.composition).slice(0, 8),
    };
  } catch (err) {
    console.error("[creative] memory read failed:", err);
    return emptyMemory();
  }
}

export interface RememberDesignInput {
  format: CreativeFormat;
  brief: string;
  plan: DesignPlan;
  design: CreativeDesign;
}

/** Save a generation so the next one can avoid it and learn from it. */
export async function rememberDesign(input: RememberDesignInput): Promise<string | null> {
  if (!canUseAdminDb) return null;
  try {
    const ref = await items(input.format).add({
      brief: input.brief,
      composition: input.plan.composition,
      caption: input.plan.caption,
      hashtags: input.plan.hashtags,
      design: input.design,
      verdict: null,
      createdAt: Date.now(),
    });
    return ref.id;
  } catch (err) {
    console.error("[creative] memory write failed:", err);
    return null;
  }
}

/** Record the team's vote on a saved design. */
export async function setDesignVerdict(
  format: CreativeFormat,
  id: string,
  verdict: DesignVerdict,
): Promise<boolean> {
  if (!canUseAdminDb) return false;
  try {
    await items(format).doc(id).update({ verdict, verdictAt: Date.now() });
    return true;
  } catch (err) {
    console.error("[creative] verdict write failed:", err);
    return false;
  }
}

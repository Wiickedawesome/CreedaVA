// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { GoogleGenAI } from "@google/genai";
import {
  buildCreative,
  buildFillPrompt,
  buildPickPrompt,
  fillTemplate,
  pickTemplate,
} from "@/lib/brand/creative-pipeline";
import { templatesForFormat, textSlots } from "@/lib/brand/canvix-templates";

/** A fake AI client that answers with the given strings, in order. */
function fakeAi(responses: string[]) {
  const generateContent = vi.fn(
    async (_args: { model: string; contents: string; config: unknown }) => ({
      text: responses.shift() ?? "",
    }),
  );
  const ai = { models: { generateContent } } as unknown as GoogleGenAI;
  return { ai, generateContent };
}

const PICK_FEED = JSON.stringify({ slug: "podcast-quote-card" });

describe("prompts", () => {
  it("lists the candidates and the brief for the pick", () => {
    const candidates = templatesForFormat("feed");
    const prompt = buildPickPrompt("New offer", candidates);
    expect(prompt).toContain("New offer");
    expect(prompt).toContain("podcast-quote-card");
  });

  it("shows every text slot with its index for the fill", () => {
    const template = templatesForFormat("feed").find(
      (t) => t.slug === "podcast-quote-card",
    )!;
    const slots = textSlots(template);
    const prompt = buildFillPrompt("New offer", slots);
    for (const slot of slots) {
      expect(prompt).toContain(String(slot.index));
    }
  });
});

describe("pickTemplate", () => {
  it("returns the template the model named", async () => {
    const { ai } = fakeAi([PICK_FEED]);
    const picked = await pickTemplate(ai, "New offer", "feed");
    expect(picked?.slug).toBe("podcast-quote-card");
  });

  it("leaves avoided templates out of the menu and never returns them", async () => {
    const { ai, generateContent } = fakeAi([PICK_FEED]);
    const picked = await pickTemplate(ai, "New offer", "feed", [
      "podcast-quote-card",
    ]);
    expect(picked).not.toBeNull();
    expect(picked!.slug).not.toBe("podcast-quote-card");
    expect(generateContent.mock.calls[0][0].contents).not.toMatch(
      /^ {2}podcast-quote-card —/m,
    );
  });

  it("falls back to a candidate when the model names something unknown", async () => {
    const { ai } = fakeAi([JSON.stringify({ slug: "not-a-template" })]);
    const picked = await pickTemplate(ai, "New offer", "feed");
    expect(picked).not.toBeNull();
    expect(templatesForFormat("feed").some((t) => t.slug === picked!.slug)).toBe(
      true,
    );
  });

  it("returns null when the model call fails", async () => {
    const ai = {
      models: {
        generateContent: vi.fn(async () => {
          throw new Error("boom");
        }),
      },
    } as unknown as GoogleGenAI;
    expect(await pickTemplate(ai, "New offer", "feed")).toBeNull();
  });
});

describe("fillTemplate", () => {
  const template = templatesForFormat("feed").find(
    (t) => t.slug === "podcast-quote-card",
  )!;

  function fillResponse(texts: Record<string, string>) {
    return JSON.stringify({ texts, caption: "A caption.", hashtags: ["#astartup"] });
  }

  it("maps replacements onto the slot indexes and clamps them", async () => {
    const slots = textSlots(template);
    const [first, second] = slots;
    const { ai } = fakeAi([
      fillResponse({
        [String(first.index)]: "x".repeat(500),
        [String(second.index)]: "",
      }),
    ]);
    const result = await fillTemplate(ai, template, "New offer");
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const maxFirst = Math.max(
      first.text.length + 24,
      Math.ceil(first.text.length * 1.6),
    );
    expect(result.filled.overrides[first.index]).toHaveLength(maxFirst);
    // An empty replacement leaves the template's own text in place.
    expect(result.filled.overrides[second.index]).toBeUndefined();
  });

  it("cleans the hashtags", async () => {
    const { ai } = fakeAi([fillResponse({})]);
    const result = await fillTemplate(ai, template, "New offer");
    expect(result.ok && result.filled.hashtags).toEqual(["astartup"]);
  });

  it("fails as malformed when the caption is missing", async () => {
    const { ai } = fakeAi([JSON.stringify({ texts: {}, hashtags: [] })]);
    const result = await fillTemplate(ai, template, "New offer");
    expect(result).toEqual({ ok: false, reason: "malformed" });
  });
});

describe("buildCreative", () => {
  it("picks, fills and renders a PNG", async () => {
    const template = templatesForFormat("feed").find(
      (t) => t.slug === "podcast-quote-card",
    )!;
    const slots = textSlots(template);
    const { ai } = fakeAi([
      PICK_FEED,
      JSON.stringify({
        texts: { [String(slots[0].index)]: "“" },
        caption: "A caption.",
        hashtags: ["[hashtag]"],
      }),
    ]);

    const result = await buildCreative(ai, "New bilingual phone coverage", "feed");
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.creative.plan.template).toEqual({
      slug: "podcast-quote-card",
      name: template.name,
    });
    expect(result.creative.image.dataUrl).toMatch(
      /^data:image\/png;base64,/,
    );
    expect(result.creative.image.filename).toContain("podcast-quote-card");
  }, 60_000);

  it("reports planning-failed when the template pick fails", async () => {
    const ai = {
      models: {
        generateContent: vi.fn(async () => {
          throw new Error("boom");
        }),
      },
    } as unknown as GoogleGenAI;
    const result = await buildCreative(ai, "New bilingual phone coverage", "feed");
    expect(result).toEqual({ ok: false, reason: "planning-failed" });
  });
});

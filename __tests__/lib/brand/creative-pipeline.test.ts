// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { CreativeAIClient } from "@/lib/brand/ai-client";
import {
  buildCorrectionPrompt,
  buildCreative,
  buildDesignPrompt,
  buildRefinePrompt,
  memoryPrompt,
} from "@/lib/brand/creative-pipeline";
import type { DesignMemory } from "@/lib/brand/creative-memory";
import type { FontTable } from "@/lib/brand/creative-design";

/** A fake AI client that answers with the given strings, in order. */
function fakeAi(responses: string[]) {
  const generateContent = vi.fn(
    async (_args: { model: string; contents: unknown; config: unknown }) => ({
      text: responses.shift() ?? "",
    }),
  );
  const ai = { models: { generateContent } } as unknown as CreativeAIClient;
  return { ai, generateContent };
}

const PASS = JSON.stringify({ verdict: "pass", issues: [] });
const FAIL = JSON.stringify({
  verdict: "fix",
  issues: ["the headline loses contrast against the photo behind it"],
  fix: "move the headline off the photo",
});
const FAIL_TWO = JSON.stringify({
  verdict: "fix",
  issues: [
    "the headline loses contrast against the photo behind it",
    "the logo is too small to read",
  ],
});

const EMPTY_MEMORY: DesignMemory = { approved: [], rejected: [], recent: [] };

const MEMORY: DesignMemory = {
  approved: [
    { id: "a1", brief: "Old brief", composition: "Centred statement on paper", verdict: "approved" },
  ],
  rejected: [
    { id: "a2", brief: "Bad brief", composition: "Busy collage", verdict: "rejected" },
  ],
  recent: [
    { id: "a3", brief: "Recent brief", composition: "Split band", verdict: null },
  ],
};

const DESIGN = JSON.stringify({
  composition: "left-aligned headline on brand-deep",
  background: { type: "solid", color: "#06211D" },
  elements: [
    { type: "rect", x: 72, y: 820, width: 420, height: 96, fill: "#005148", cornerRadius: 48 },
    {
      type: "text",
      x: 72,
      y: 96,
      width: 936,
      text: "Stop losing calls after hours",
      fontFamily: "Poppins",
      fontSize: 96,
      bold: true,
      fill: "#F7F7F2",
    },
    { type: "logo", x: 72, y: 64, width: 56, tone: "paper" },
  ],
  caption: "A caption.",
  hashtags: ["virtualassistant"],
});

const FONTS: FontTable = {
  Poppins: { name: "Poppins", weights: [400, 700], hasItalic: false },
  Inter: { name: "Inter", weights: [400, 700], hasItalic: true },
};

describe("buildDesignPrompt", () => {
  it("carries the brief, the canvas, the palette and the available fonts", () => {
    const prompt = buildDesignPrompt("New offer for small firms", "story", FONTS);
    expect(prompt).toContain("New offer for small firms");
    expect(prompt).toContain("1080 × 1920 px");
    expect(prompt).toContain("#005148");
    expect(prompt).toContain("CREEDAVA DESIGN SKILL");
    expect(prompt).toContain("- Poppins (400/700)");
    expect(prompt).toContain("- Inter (400/700, italic)");
    expect(prompt).toContain("HARD RULES");
    expect(prompt).not.toContain("APPROVED EARLIER");
  });

  it("offers the image element and photo rules", () => {
    const prompt = buildDesignPrompt("New offer", "feed", FONTS);
    expect(prompt).toContain('"type":"image"');
    expect(prompt).toContain("PHOTOGRAPHS");
    expect(prompt).toContain("Unsplash");
  });

  it("lists what the team approved, turned down and saw recently", () => {
    const prompt = buildDesignPrompt("New offer", "feed", FONTS, MEMORY);
    expect(prompt).toContain("Centred statement on paper");
    expect(prompt).toContain("Busy collage");
    expect(prompt).toContain("Split band");
    expect(prompt).toContain("APPROVED EARLIER");
    expect(prompt).toContain("TURNED DOWN");
    expect(prompt).toContain("RECENT COMPOSITIONS");
  });

  it("embeds an approved design as a reference when one is stored", () => {
    const memory: DesignMemory = {
      approved: [
        {
          id: "a1",
          brief: "b",
          composition: "c",
          verdict: "approved",
          design: {
            background: { type: "solid", color: "#06211d" },
            elements: [
              {
                type: "text",
                x: 0,
                y: 0,
                width: 500,
                text: "Approved headline",
                fontFamily: "Poppins",
                fontSize: 64,
                bold: true,
                italic: false,
                fill: "#f7f7f2",
                align: "left",
                lineHeight: 1.15,
                letterSpacing: 0,
                rotation: 0,
                opacity: 1,
              },
            ],
          },
        },
      ],
      rejected: [],
      recent: [],
    };
    expect(memoryPrompt(memory)).toContain("Approved headline");
  });
});

describe("buildCreative", () => {
  it("designs, draws and returns a PNG with the plan", async () => {
    const { ai, generateContent } = fakeAi([DESIGN, PASS]);
    const result = await buildCreative(ai, "New offer", "feed", EMPTY_MEMORY);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.creative.plan.composition).toBe(
      "left-aligned headline on brand-deep",
    );
    expect(result.creative.plan.caption).toBe("A caption.");
    expect(result.creative.review).toEqual({ passed: true, issues: [] });
    expect(result.creative.image.width).toBe(1080);
    expect(result.creative.image.height).toBe(1080);
    expect(result.creative.image.filename).toBe("creedava-feed-1080x1080-1.png");
    expect(result.creative.image.dataUrl.startsWith("data:image/png;base64,")).toBe(true);
    expect(result.creative.design.elements.length).toBeGreaterThan(0);

    const call = generateContent.mock.calls[0][0];
    expect(call.contents).toContain("New offer");
    expect((call.config as { responseMimeType?: string }).responseMimeType).toBe(
      "application/json",
    );

    // The second call is the vision review, looking at the finished PNG.
    const reviewCall = generateContent.mock.calls[1][0] as unknown as {
      contents: { parts: { inlineData?: { mimeType: string; data: string } }[] }[];
    };
    const inline = reviewCall.contents[0].parts.find((part) => part.inlineData);
    expect(inline?.inlineData?.mimeType).toBe("image/png");
    expect(inline?.inlineData?.data.length).toBeGreaterThan(0);
  }, 60_000);

  it("reports planning-failed when the model call fails", async () => {
    const ai = {
      models: {
        generateContent: vi.fn(async () => {
          throw new Error("boom");
        }),
      },
    } as unknown as CreativeAIClient;
    const result = await buildCreative(ai, "New offer", "feed");
    expect(result).toEqual({ ok: false, reason: "planning-failed" });
  });

  it("reports malformed when the response is not a usable design", async () => {
    const { ai } = fakeAi(["not json at all"]);
    const result = await buildCreative(ai, "New offer", "feed");
    expect(result).toEqual({ ok: false, reason: "malformed" });
  });

  it("asks for a correction when the layout has a measurable fault", async () => {
    const BAD = JSON.stringify({
      composition: "broken",
      background: { type: "solid", color: "#06211D" },
      elements: [
        {
          type: "text",
          x: 900,
          y: 96,
          width: 936,
          text: "This runs off the right edge",
          fontFamily: "Poppins",
          fontSize: 64,
          bold: true,
          fill: "#F7F7F2",
        },
      ],
      caption: "A caption.",
      hashtags: [],
    });

    const { ai, generateContent } = fakeAi([BAD, DESIGN, PASS]);
    const result = await buildCreative(ai, "New offer", "feed", EMPTY_MEMORY);
    expect(result.ok).toBe(true);
    expect(generateContent).toHaveBeenCalledTimes(3);
    expect(generateContent.mock.calls[1][0].contents).toContain("CORRECTIONS");
    if (result.ok) expect(result.creative.plan.composition).toBe(
      "left-aligned headline on brand-deep",
    );
  }, 60_000);

  it("corrects once when the vision review flags a fault", async () => {
    const FIXED = JSON.stringify({
      ...JSON.parse(DESIGN),
      composition: "headline above the photo on brand-deep",
    });
    const { ai, generateContent } = fakeAi([DESIGN, FAIL, FIXED, PASS]);
    const result = await buildCreative(ai, "New offer", "feed", EMPTY_MEMORY);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(generateContent).toHaveBeenCalledTimes(4);
    expect(generateContent.mock.calls[2][0].contents).toContain("CORRECTIONS");
    expect(generateContent.mock.calls[2][0].contents).toContain(
      "the headline loses contrast against the photo behind it",
    );
    expect(result.creative.plan.composition).toBe(
      "headline above the photo on brand-deep",
    );
    expect(result.creative.review).toEqual({ passed: true, issues: [] });
  }, 60_000);

  it("keeps the first render when the second review is no better", async () => {
    const FIXED = JSON.stringify({
      ...JSON.parse(DESIGN),
      composition: "headline above the photo on brand-deep",
    });
    const { ai } = fakeAi([DESIGN, FAIL, FIXED, FAIL_TWO]);
    const result = await buildCreative(ai, "New offer", "feed", EMPTY_MEMORY);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.creative.plan.composition).toBe(
      "left-aligned headline on brand-deep",
    );
    expect(result.creative.review).toEqual({
      passed: false,
      issues: ["the headline loses contrast against the photo behind it"],
    });
  }, 60_000);

  it("returns the design unreviewed when the vision call fails", async () => {
    const { ai, generateContent } = fakeAi([DESIGN]);
    const result = await buildCreative(ai, "New offer", "feed", EMPTY_MEMORY);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(generateContent).toHaveBeenCalledTimes(2);
    expect(result.creative.review).toBeNull();
    expect(result.creative.plan.composition).toBe(
      "left-aligned headline on brand-deep",
    );
  }, 60_000);

  it("sends a refinement back with the previous design and the instruction", async () => {
    const previous = JSON.parse(DESIGN);
    const { ai, generateContent } = fakeAi([DESIGN, PASS]);
    const result = await buildCreative(ai, "New offer", "feed", EMPTY_MEMORY, {
      previous,
      instruction: "make the headline bigger",
    });
    expect(result.ok).toBe(true);
    const call = generateContent.mock.calls[0][0];
    expect(call.contents).toContain("make the headline bigger");
    expect(call.contents).toContain("left-aligned headline on brand-deep");
    expect((call.config as { temperature?: number }).temperature).toBe(0.7);
  }, 60_000);
});

describe("prompt builders", () => {
  it("lists the faults and the design in the correction prompt", () => {
    const prompt = buildCorrectionPrompt(
      "BASE",
      { background: { type: "solid", color: "#06211d" }, elements: [] },
      ["text runs outside the canvas"],
    );
    expect(prompt).toContain("BASE");
    expect(prompt).toContain("text runs outside the canvas");
    expect(prompt).toContain("#06211d");
    expect(prompt).toContain("Keep an image element's \"src\" and \"credit\"");
  });

  it("embeds the previous design and the change in the refine prompt", () => {
    const prompt = buildRefinePrompt(
      "New offer",
      "feed",
      FONTS,
      { background: { type: "solid", color: "#06211d" }, elements: [] },
      "Use the dark green ground",
    );
    expect(prompt).toContain("Use the dark green ground");
    expect(prompt).toContain("THE DESIGN YOU MADE");
    expect(prompt).toContain("Keep an image element's \"src\" and \"credit\"");
  });
});

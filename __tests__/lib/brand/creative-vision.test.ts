// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { CreativeAIClient } from "@/lib/brand/ai-client";
import {
  buildReviewPrompt,
  parseReview,
  reviewDesign,
  VISION_MODEL,
} from "@/lib/brand/creative-vision";

describe("buildReviewPrompt", () => {
  it("carries the brief, the size and the design note", () => {
    const prompt = buildReviewPrompt(
      "Bilingual receptionists answer every call",
      "story",
      "stacked editorial on brand-deep",
    );
    expect(prompt).toContain("Bilingual receptionists answer every call");
    expect(prompt).toContain("1080 × 1920 px");
    expect(prompt).toContain("stacked editorial on brand-deep");
    expect(prompt).toContain("Legibility");
    expect(prompt).toContain("Facts");
  });
});

describe("parseReview", () => {
  it("reads a pass with no issues", () => {
    expect(parseReview('{"verdict":"pass","issues":[]}')).toEqual({
      passed: true,
      issues: [],
    });
  });

  it("reads a fix with its issues", () => {
    expect(
      parseReview(
        '{"verdict":"fix","issues":["the headline runs past the right edge"],"fix":"shorten the headline"}',
      ),
    ).toEqual({ passed: false, issues: ["the headline runs past the right edge"] });
  });

  it("turns a fix with only a sentence into one issue", () => {
    expect(parseReview('{"verdict":"fix","issues":[],"fix":"logo is too small"}')).toEqual({
      passed: false,
      issues: ["logo is too small"],
    });
  });

  it("treats a fix with nothing actionable as a pass", () => {
    expect(parseReview('{"verdict":"fix","issues":[]}')).toEqual({
      passed: true,
      issues: [],
    });
  });

  it("caps the issue list and drops empty entries", () => {
    const review = parseReview(
      JSON.stringify({
        verdict: "fix",
        issues: [" ", "a", "b", "c", "d", "e", "f"],
      }),
    );
    expect(review?.issues).toEqual(["a", "b", "c", "d"]);
  });

  it("returns null when the answer is not JSON", () => {
    expect(parseReview("looks fine to me")).toBeNull();
  });
});

describe("reviewDesign", () => {
  it("sends the PNG inline with the prompt and parses the answer", async () => {
    const generateContent = vi.fn(async (_args: unknown) => ({
      text: '{"verdict":"pass","issues":[]}',
    }));
    const ai = { models: { generateContent } } as unknown as CreativeAIClient;

    const review = await reviewDesign(ai, "AAAA", "Brief", "feed", "centred statement");
    expect(review).toEqual({ passed: true, issues: [] });

    const call = generateContent.mock.calls[0][0] as unknown as {
      model: string;
      contents: { parts: { text?: string; inlineData?: { mimeType: string; data: string } }[] }[];
    };
    expect(call.model).toBe(VISION_MODEL);
    const parts = call.contents[0].parts;
    expect(parts[0].text).toContain("Brief");
    expect(parts[1].inlineData).toEqual({ mimeType: "image/png", data: "AAAA" });
  });

  it("returns null when the vision call fails", async () => {
    const ai = {
      models: {
        generateContent: vi.fn(async () => {
          throw new Error("boom");
        }),
      },
    } as unknown as CreativeAIClient;
    expect(await reviewDesign(ai, "AAAA", "Brief", "feed")).toBeNull();
  });
});

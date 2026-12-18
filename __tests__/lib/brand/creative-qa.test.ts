import { describe, expect, it } from "vitest";
import { designIssues } from "@/lib/brand/creative-qa";
import type { CreativeDesign, DesignText } from "@/lib/brand/creative-design";

function text(overrides: Partial<DesignText> = {}): DesignText {
  return {
    type: "text",
    x: 72,
    y: 96,
    width: 936,
    text: "A headline",
    fontFamily: "Poppins",
    fontSize: 64,
    bold: true,
    italic: false,
    fill: "#0b2135",
    align: "left",
    lineHeight: 1.1,
    letterSpacing: 0,
    rotation: 0,
    opacity: 1,
    ...overrides,
  };
}

function design(elements: CreativeDesign["elements"]): CreativeDesign {
  return { background: { type: "solid", color: "#f7f7f2" }, elements };
}

describe("designIssues", () => {
  it("accepts a clean design", () => {
    expect(designIssues(design([text()]), 1080, 1080)).toEqual([]);
  });

  it("flags text that runs past the edge", () => {
    const issues = designIssues(design([text({ x: 900 })]), 1080, 1080);
    expect(issues.some((issue) => /outside the canvas/.test(issue))).toBe(true);
  });

  it("flags text that runs off the bottom", () => {
    const issues = designIssues(
      design([text({ y: 1040, fontSize: 64 })]),
      1080,
      1080,
    );
    expect(issues.some((issue) => /outside the canvas/.test(issue))).toBe(true);
  });

  it("flags two text boxes that overlap", () => {
    const issues = designIssues(
      design([
        text({ text: "First line", y: 200 }),
        text({ text: "Second line", y: 210 }),
      ]),
      1080,
      1080,
    );
    expect(issues.some((issue) => /overlaps/.test(issue))).toBe(true);
  });

  it("flags text smaller than 14px", () => {
    const issues = designIssues(design([text({ fontSize: 10 })]), 1080, 1080);
    expect(issues.some((issue) => /too small to read/.test(issue))).toBe(true);
  });

  it("flags a photo box that is too small", () => {
    const issues = designIssues(
      design([
        text(),
        {
          type: "image",
          x: 72,
          y: 560,
          width: 60,
          height: 60,
          query: "office",
          radius: 0,
          rotation: 0,
          opacity: 1,
        },
      ]),
      1080,
      1080,
    );
    expect(issues.some((issue) => /too small to read as a photo/.test(issue))).toBe(true);
  });

  it("counts wrapped lines when measuring height", () => {
    const long = text({
      text: "A headline that wraps onto several lines when the box is narrow",
      width: 300,
      fontSize: 64,
      y: 900,
    });
    const issues = designIssues(design([long]), 1080, 1080);
    expect(issues.some((issue) => /outside the canvas/.test(issue))).toBe(true);
  });
});

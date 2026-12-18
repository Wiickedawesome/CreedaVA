// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  designToPage,
  parseCreativeResponse,
  type FontTable,
} from "@/lib/brand/creative-design";

const FONTS: FontTable = {
  Poppins: { name: "Poppins", weights: [400, 700], hasItalic: false },
  Inter: { name: "Inter", weights: [400, 700], hasItalic: true },
  Marcellus: { name: "Marcellus", weights: [400], hasItalic: false },
};

function raw(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    composition: "left-aligned headline",
    background: { type: "solid", color: "#06211D" },
    elements: [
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
    ],
    caption: "A caption.",
    hashtags: ["#VirtualAssistant", " belize "],
    ...overrides,
  });
}

describe("parseCreativeResponse", () => {
  it("returns null for non-JSON", () => {
    expect(parseCreativeResponse("nope", "feed", FONTS)).toBeNull();
  });

  it("parses a valid design and plan", () => {
    const parsed = parseCreativeResponse(raw(), "feed", FONTS);
    expect(parsed).not.toBeNull();
    expect(parsed!.plan.composition).toBe("left-aligned headline");
    expect(parsed!.plan.caption).toBe("A caption.");
    expect(parsed!.plan.hashtags).toEqual(["VirtualAssistant", "belize"]);
    expect(parsed!.design.background).toEqual({ type: "solid", color: "#06211d" });
  });

  it("requires a text element", () => {
    const parsed = parseCreativeResponse(raw({ elements: [] }), "feed", FONTS);
    expect(parsed).toBeNull();
  });

  it("requires a caption", () => {
    const parsed = parseCreativeResponse(raw({ caption: "  " }), "feed", FONTS);
    expect(parsed).toBeNull();
  });

  it("adds the brand mark when the model left it out", () => {
    const parsed = parseCreativeResponse(raw(), "feed", FONTS)!;
    const logos = parsed.design.elements.filter((el) => el.type === "logo");
    expect(logos).toHaveLength(1);
    expect(logos[0]).toMatchObject({ x: 72, y: 64, width: 56, tone: "paper" });
  });

  it("uses the brand tone for a light ground", () => {
    const parsed = parseCreativeResponse(
      raw({ background: { type: "solid", color: "#F7F7F2" } }),
      "feed",
      FONTS,
    )!;
    const logo = parsed.design.elements.find((el) => el.type === "logo");
    expect(logo).toMatchObject({ tone: "brand" });
  });

  it("keeps only the first logo the model drew", () => {
    const parsed = parseCreativeResponse(
      raw({
        elements: [
          { type: "logo", x: 80, y: 80, width: 64, tone: "accent" },
          { type: "logo", x: 900, y: 900, width: 64, tone: "white" },
          { type: "text", x: 72, y: 96, width: 936, text: "Headline", fontSize: 64 },
        ],
      }),
      "feed",
      FONTS,
    )!;
    const logos = parsed.design.elements.filter((el) => el.type === "logo");
    expect(logos).toHaveLength(1);
    expect(logos[0]).toMatchObject({ x: 80, tone: "accent" });
  });

  it("clamps out-of-range numbers", () => {
    const parsed = parseCreativeResponse(
      raw({
        elements: [
          {
            type: "text",
            x: 99999,
            y: -99999,
            width: 50000,
            text: "Hi",
            fontSize: 9999,
            opacity: 9,
          },
        ],
      }),
      "feed",
      FONTS,
    )!;
    const text = parsed.design.elements[0];
    expect(text.type).toBe("text");
    if (text.type !== "text") return;
    expect(text.x).toBe(1080);
    expect(text.y).toBe(-1080);
    expect(text.width).toBe(1080);
    expect(text.fontSize).toBe(400);
    expect(text.opacity).toBe(1);
  });

  it("falls back to a real font and drops bold when the family has no 700", () => {
    const parsed = parseCreativeResponse(
      raw({
        elements: [
          {
            type: "text",
            x: 72,
            y: 96,
            width: 800,
            text: "Serif line",
            fontFamily: "Marcellus",
            bold: true,
            fontSize: 64,
          },
        ],
      }),
      "feed",
      FONTS,
    )!;
    const text = parsed.design.elements[0];
    if (text.type !== "text") throw new Error("expected text");
    expect(text.fontFamily).toBe("Marcellus");
    expect(text.bold).toBe(false);

    const unknown = parseCreativeResponse(
      raw({
        elements: [{ type: "text", x: 0, y: 0, width: 800, text: "Hi", fontFamily: "Comic Sans" }],
      }),
      "feed",
      FONTS,
    )!;
    const fallback = unknown.design.elements[0];
    if (fallback.type !== "text") throw new Error("expected text");
    expect(fallback.fontFamily).toBe("Inter");
  });

  it("rejects an invented colour and keeps the palette default", () => {
    const parsed = parseCreativeResponse(
      raw({
        elements: [{ type: "text", x: 0, y: 0, width: 800, text: "Hi", fill: "rebeccapurple" }],
      }),
      "feed",
      FONTS,
    )!;
    const text = parsed.design.elements[0];
    if (text.type !== "text") throw new Error("expected text");
    expect(text.fill).toBe("#0b2135");
  });

  it("drops a shape that would draw nothing", () => {
    const parsed = parseCreativeResponse(
      raw({
        elements: [
          { type: "rect", x: 0, y: 0, width: 100, height: 100, fill: "transparent" },
          { type: "text", x: 0, y: 0, width: 800, text: "Hi" },
        ],
      }),
      "feed",
      FONTS,
    )!;
    expect(parsed.design.elements.some((el) => el.type === "rect")).toBe(false);
  });

  it("keeps a shape that only has a gradient", () => {
    const parsed = parseCreativeResponse(
      raw({
        elements: [
          {
            type: "rect",
            x: 0,
            y: 0,
            width: 100,
            height: 100,
            fillGradient: { type: "linear", from: "#005148", to: "#06211D", angle: 135 },
          },
          { type: "text", x: 0, y: 0, width: 800, text: "Hi" },
        ],
      }),
      "feed",
      FONTS,
    )!;
    const rect = parsed.design.elements.find((el) => el.type === "rect");
    expect(rect).toBeDefined();
    expect(rect && rect.type === "rect" && rect.fillGradient?.from).toBe("#005148");
  });
});

describe("image elements", () => {
  function withImage(image: Record<string, unknown>) {
    return JSON.stringify({
      composition: "photo card",
      background: { type: "solid", color: "#F7F7F2" },
      elements: [
        { type: "image", x: 72, y: 560, width: 936, height: 540, ...image },
        { type: "text", x: 72, y: 96, width: 936, text: "Headline", fontSize: 72 },
      ],
      caption: "A caption.",
      hashtags: [],
    });
  }

  it("keeps an image with a query and clamps its box", () => {
    const parsed = parseCreativeResponse(
      withImage({ query: "woman laptop office", cornerRadius: 28 }),
      "feed",
      FONTS,
    )!;
    const image = parsed.design.elements.find((el) => el.type === "image");
    expect(image).toMatchObject({ query: "woman laptop office", radius: 28 });
  });

  it("drops an image with no query", () => {
    const parsed = parseCreativeResponse(withImage({}), "feed", FONTS)!;
    expect(parsed.design.elements.some((el) => el.type === "image")).toBe(false);
  });

  it("accepts an images.unsplash.com src and credit, ignores any other src", () => {
    const parsed = parseCreativeResponse(
      withImage({
        query: "office",
        src: "https://images.unsplash.com/photo-1?w=800",
        credit: { name: "A Photographer", url: "https://unsplash.com/@aphoto?utm_source=creedava" },
      }),
      "feed",
      FONTS,
    )!;
    const image = parsed.design.elements.find((el) => el.type === "image");
    expect(image && image.type === "image" && image.src).toContain("images.unsplash.com/photo-1");
    expect(image && image.type === "image" && image.credit?.name).toBe("A Photographer");

    const hostile = parseCreativeResponse(
      withImage({ query: "office", src: "https://evil.example/x.jpg" }),
      "feed",
      FONTS,
    )!;
    const dropped = hostile.design.elements.find((el) => el.type === "image");
    expect(dropped && dropped.type === "image" && dropped.src).toBeUndefined();
  });
});

describe("designToPage", () => {
  it("converts every element type into a drawable page element", () => {
    const parsed = parseCreativeResponse(
      JSON.stringify({
        composition: "test",
        background: { type: "solid", color: "#06211D" },
        elements: [
          { type: "ellipse", x: 0, y: 0, width: 200, height: 200, fill: "#3FD9C0" },
          { type: "star", x: 0, y: 0, width: 60, height: 60, fill: "#3FD9C0", numPoints: 5 },
          { type: "line", x: 0, y: 400, width: 900, stroke: "#E2E2DE", strokeWidth: 2 },
          { type: "sticker", x: 800, y: 700, width: 140, char: "📞" },
          { type: "text", x: 72, y: 96, width: 936, text: "Hello", fontFamily: "Poppins", fontSize: 72 },
        ],
        caption: "Caption",
        hashtags: [],
      }),
      "feed",
      FONTS,
    )!;
    const page = designToPage(parsed.design);
    const types = page.elements.map((el) => el.type);
    expect(types).toEqual(
      expect.arrayContaining(["ellipse", "star", "line", "sticker", "text", "image"]),
    );
    const image = page.elements.find((el) => el.type === "image");
    expect(image && image.type === "image" && image.src).toMatch(
      /^data:image\/svg\+xml;base64,/,
    );
  });
});

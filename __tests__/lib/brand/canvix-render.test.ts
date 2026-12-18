// @vitest-environment node
import { describe, expect, it } from "vitest";
import { fontFamilies, renderPage } from "@/lib/brand/canvix-render";
import { designToPage, type CreativeDesign } from "@/lib/brand/creative-design";

function isPng(buf: Uint8Array): boolean {
  return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
}

const DESIGN: CreativeDesign = {
  background: { type: "solid", color: "#06211D" },
  elements: [
    {
      type: "ellipse",
      x: 760,
      y: 120,
      width: 260,
      height: 260,
      fill: "#3FD9C0",
      stroke: "transparent",
      strokeWidth: 0,
      cornerRadius: 0,
      numPoints: 5,
      innerRatio: 0.55,
      rotation: 0,
      opacity: 0.2,
    },
    {
      type: "star",
      x: 880,
      y: 760,
      width: 110,
      height: 110,
      fill: "#3FD9C0",
      stroke: "transparent",
      strokeWidth: 0,
      cornerRadius: 0,
      numPoints: 5,
      innerRatio: 0.5,
      rotation: 10,
      opacity: 1,
    },
    {
      type: "rect",
      x: 72,
      y: 820,
      width: 420,
      height: 96,
      fill: "#005148",
      stroke: "transparent",
      strokeWidth: 0,
      cornerRadius: 48,
      numPoints: 5,
      innerRatio: 0.55,
      rotation: 0,
      opacity: 1,
    },
    {
      type: "line",
      x: 72,
      y: 430,
      width: 300,
      stroke: "#3FD9C0",
      strokeWidth: 4,
      dashed: false,
      rotation: 0,
      opacity: 1,
    },
    {
      type: "text",
      x: 72,
      y: 96,
      width: 936,
      text: "Stop losing calls after hours",
      fontFamily: "Poppins",
      fontSize: 96,
      bold: true,
      italic: false,
      fill: "#F7F7F2",
      align: "left",
      lineHeight: 1.05,
      letterSpacing: -2,
      rotation: 0,
      opacity: 1,
    },
    {
      type: "sticker",
      x: 820,
      y: 640,
      width: 150,
      char: "📞",
      rotation: 0,
      opacity: 1,
    },
    { type: "logo", x: 72, y: 64, width: 56, tone: "paper", rotation: 0, opacity: 1 },
  ],
};

describe("canvix renderer", () => {
  it("renders a full design page as a PNG", async () => {
    const res = await renderPage(designToPage(DESIGN), 1080, 1080);
    const buf = new Uint8Array(await res.arrayBuffer());
    expect(res.status).toBe(200);
    expect(isPng(buf)).toBe(true);
    expect(buf.length).toBeGreaterThan(10_000);
  }, 60_000);

  it("renders a gradient ground with a rotated shape", async () => {
    const design: CreativeDesign = {
      background: { type: "gradient", from: "#005148", to: "#06211D", angle: 135 },
      elements: [
        {
          type: "rect",
          x: -120,
          y: 780,
          width: 700,
          height: 420,
          fill: "#3FD9C0",
          stroke: "transparent",
          strokeWidth: 0,
          cornerRadius: 0,
          numPoints: 5,
          innerRatio: 0.55,
          rotation: -18,
          opacity: 1,
        },
        {
          type: "text",
          x: 72,
          y: 120,
          width: 936,
          text: "Bilingual support",
          fontFamily: "Inter",
          fontSize: 72,
          bold: true,
          italic: false,
          fill: "#F7F7F2",
          align: "left",
          lineHeight: 1.1,
          letterSpacing: 0,
          rotation: 0,
          opacity: 1,
        },
      ],
    };
    const res = await renderPage(designToPage(design), 1080, 1080);
    const buf = new Uint8Array(await res.arrayBuffer());
    expect(isPng(buf)).toBe(true);
    expect(buf.length).toBeGreaterThan(5_000);
  }, 60_000);

  it("lists the vendored font families with their weights", async () => {
    const fonts = await fontFamilies();
    expect(Object.keys(fonts).length).toBeGreaterThanOrEqual(40);
    expect(fonts.Poppins.weights).toContain(700);
    expect(fonts.Inter.hasItalic).toBe(true);
  });
});

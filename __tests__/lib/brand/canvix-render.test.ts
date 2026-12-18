// @vitest-environment node
import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { fontFamilies, renderPage } from "@/lib/brand/canvix-render";
import { designToPage, type CreativeDesign } from "@/lib/brand/creative-design";

function isPng(buf: Uint8Array): boolean {
  return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
}

interface Region {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Leftmost and rightmost ink columns in a region of a rendered PNG. */
async function inkSpan(
  png: Buffer,
  region: Region,
  isInk: (r: number, g: number, b: number) => boolean,
): Promise<{ left: number; right: number }> {
  const { data, info } = await sharp(png)
    .extract(region)
    .raw()
    .toBuffer({ resolveWithObject: true });
  let min = Infinity;
  let max = -1;
  for (let y = 0; y < info.height; y += 1) {
    for (let x = 0; x < info.width; x += 1) {
      const i = (y * info.width + x) * info.channels;
      if (isInk(data[i], data[i + 1], data[i + 2])) {
        if (x < min) min = x;
        if (x > max) max = x;
      }
    }
  }
  return { left: region.left + min, right: region.left + max };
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

  it("centres a one-line label in its pill and right-aligns one-line text", async () => {
    // Satori skips `textAlign` for single-line text unless the box also uses
    // flex alignment — this pins the pill CTA fix (2026-12-18).
    const design: CreativeDesign = {
      background: { type: "solid", color: "#06211D" },
      elements: [
        {
          type: "rect",
          x: 72,
          y: 880,
          width: 440,
          height: 72,
          fill: "#F7F7F2",
          stroke: "transparent",
          strokeWidth: 0,
          cornerRadius: 36,
          numPoints: 5,
          innerRatio: 0.55,
          rotation: 0,
          opacity: 1,
        },
        {
          type: "text",
          x: 72,
          y: 902,
          width: 440,
          text: "Real people, not software",
          fontFamily: "Inter",
          fontSize: 22,
          bold: true,
          italic: false,
          fill: "#06211D",
          align: "center",
          lineHeight: 1,
          letterSpacing: 0,
          rotation: 0,
          opacity: 1,
        },
        {
          type: "text",
          x: 560,
          y: 200,
          width: 440,
          text: "Right aligned line",
          fontFamily: "Inter",
          fontSize: 22,
          bold: true,
          italic: false,
          fill: "#F7F7F2",
          align: "right",
          lineHeight: 1,
          letterSpacing: 0,
          rotation: 0,
          opacity: 1,
        },
      ],
    };
    const res = await renderPage(designToPage(design), 1080, 1080);
    const png = Buffer.from(await res.arrayBuffer());

    const pillText = await inkSpan(
      png,
      { left: 100, top: 904, width: 380, height: 22 },
      (r, g, b) => r < 120 && g < 120 && b < 120,
    );
    const leftGap = pillText.left - 72;
    const rightGap = 512 - pillText.right;
    expect(Math.abs(leftGap - rightGap)).toBeLessThanOrEqual(12);

    const rightText = await inkSpan(
      png,
      { left: 560, top: 200, width: 440, height: 24 },
      (r, g, b) => r > 150 && g > 150 && b > 150,
    );
    expect(1000 - rightText.right).toBeLessThanOrEqual(12);
  }, 60_000);

  it("keeps a wrapped centred block centred line by line", async () => {
    const design: CreativeDesign = {
      background: { type: "solid", color: "#06211D" },
      elements: [
        {
          type: "text",
          x: 72,
          y: 400,
          width: 936,
          text: "Delegating routine back-end operations allows you to maintain high service standards while leadership focuses on revenue-generating initiatives.",
          fontFamily: "Inter",
          fontSize: 32,
          bold: false,
          italic: false,
          fill: "#F7F7F2",
          align: "center",
          lineHeight: 1.35,
          letterSpacing: 0,
          rotation: 0,
          opacity: 1,
        },
      ],
    };
    const res = await renderPage(designToPage(design), 1080, 1080);
    const png = Buffer.from(await res.arrayBuffer());
    const span = await inkSpan(
      png,
      { left: 72, top: 400, width: 936, height: 260 },
      (r, g, b) => r > 150 && g > 150 && b > 150,
    );
    const centre = (span.left + span.right) / 2;
    expect(Math.abs(centre - 540)).toBeLessThanOrEqual(12);
  }, 60_000);

  it("lists the vendored font families with their weights", async () => {
    const fonts = await fontFamilies();
    expect(Object.keys(fonts).length).toBeGreaterThanOrEqual(40);
    expect(fonts.Poppins.weights).toContain(700);
    expect(fonts.Inter.hasItalic).toBe(true);
  });
});

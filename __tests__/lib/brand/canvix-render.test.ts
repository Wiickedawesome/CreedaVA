// @vitest-environment node
import { describe, expect, it } from "vitest";
import { TEMPLATES } from "@/lib/brand/canvix/templates";
import { canvixImage } from "@/lib/brand/canvix-render";

function isPng(buf: Uint8Array): boolean {
  return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
}

async function renderSlug(slug: string) {
  const template = TEMPLATES.find((t) => t.slug === slug);
  if (!template) throw new Error(`missing template ${slug}`);
  const res = await canvixImage(template);
  return { res, buf: new Uint8Array(await res.arrayBuffer()) };
}

describe("canvix renderer", () => {
  // One representative template per feature set: text + emoji stickers,
  // stroked ellipses + ribbon path, rotated rects + star + gradient bg,
  // gradient fills, solid frames, italic text (including Prata, which has
  // no italic cut).
  const cases = [
    "podcast-quote-card",
    "grand-opening",
    "birthday-story",
    "no-excuses-bootcamp",
    "prompt-playground",
    "black-friday-post",
    "nonprofit-impact",
    "fashion-lookbook",
  ];

  for (const slug of cases) {
    it(`renders ${slug} as a PNG`, async () => {
      const { res, buf } = await renderSlug(slug);
      expect(res.status).toBe(200);
      expect(isPng(buf)).toBe(true);
      expect(buf.length).toBeGreaterThan(10_000);
    }, 60_000);
  }

  it("applies text overrides", async () => {
    const template = TEMPLATES.find((t) => t.slug === "podcast-quote-card")!;
    const textIndex = template.pages[0].elements.findIndex((e) => e.type === "text");
    const res = await canvixImage(template, 0, { [textIndex]: "HELLO" });
    const buf = new Uint8Array(await res.arrayBuffer());
    expect(isPng(buf)).toBe(true);
  }, 60_000);
});

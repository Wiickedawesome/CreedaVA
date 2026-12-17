// @vitest-environment node
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { TEMPLATES, BASE_TEMPLATES } from "@/lib/brand/canvix/templates";
import { templatesForFormat } from "@/lib/brand/canvix-templates";

describe("vendored Canvix templates", () => {
  it("loads the full library: 122 originals + 244 variants = 366", () => {
    expect(BASE_TEMPLATES.length).toBe(122);
    expect(TEMPLATES.length).toBe(366);
  });

  it("has unique slugs", () => {
    const slugs = new Set(TEMPLATES.map((t) => t.slug));
    expect(slugs.size).toBe(TEMPLATES.length);
  });

  it("every template has at least one page with elements", () => {
    for (const t of TEMPLATES) {
      expect(t.pages.length).toBeGreaterThan(0);
      expect(t.pages[0].elements.length).toBeGreaterThan(0);
    }
  });

  it("has a vendored font file for every family + weight the templates use", () => {
    const manifest = JSON.parse(
      readFileSync(
        path.join(process.cwd(), "public", "fonts", "canvix", "manifest.json"),
        "utf8",
      ),
    ) as Record<string, { weight: number; style?: string; file: string }[]>;

    const missing = new Set<string>();
    for (const t of TEMPLATES) {
      for (const p of t.pages) {
        for (const el of p.elements) {
          if (el.type !== "text") continue;
          const weight = el.bold ? 700 : 400;
          const entries = manifest[el.fontFamily];
          if (!entries?.some((e) => e.weight === weight)) {
            missing.add(`${el.fontFamily}:${weight}`);
          }
        }
      }
    }
    expect([...missing]).toEqual([]);
  });

  it("buckets templates for all four studio formats", () => {
    for (const format of ["feed", "portrait", "story", "landscape"] as const) {
      const list = templatesForFormat(format);
      expect(list.length).toBeGreaterThan(0);
    }
  });

  it("keeps non-social categories out of the candidate lists", () => {
    for (const format of ["feed", "portrait", "story"] as const) {
      const list = templatesForFormat(format);
      expect(list.every((t) => t.category === "social")).toBe(true);
    }
    // Landscape is the one format that also accepts presentation covers.
    const landscape = templatesForFormat("landscape");
    expect(
      landscape.every((t) => t.category === "social" || t.category === "presentation"),
    ).toBe(true);
  });

  it("every format has enough candidates to vary", () => {
    for (const format of ["feed", "portrait", "story", "landscape"] as const) {
      expect(templatesForFormat(format).length).toBeGreaterThanOrEqual(10);
    }
  });
});

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import {
  countUnsourcedBlocks,
  linkCitations,
  normalizeReferences,
  stripUnsourcedFigures,
} from "../src/seo/blog-body";

const STRIP = (items: string) => `<div class="mk-stats">${items}</div>\n</div>`;
const STAT = (value: string, label: string) =>
  `<div class="mk-stat"><strong>${value}</strong><span>${label}</span></div>`;
const BAR = (label: string, value: string) =>
  `<div class="mk-bar"><span>${label}</span><strong>${value}</strong></div>`;

describe("normalizeReferences", () => {
  test("keeps only entries a reader could follow", () => {
    const refs = normalizeReferences([
      { label: "Real source", url: "https://example.com/x", source: "Example", year: "2025" },
      { label: "   " },
      { url: "https://example.com/no-label" },
      null,
      "not an object",
    ]);

    expect(refs).toEqual([
      { label: "Real source", url: "https://example.com/x", source: "Example", year: "2025" },
    ]);
  });

  test("drops a url that is not http instead of storing it", () => {
    const [ref] = normalizeReferences([{ label: "A", url: "javascript:alert(1)" }]);
    expect(ref).toEqual({ label: "A" });
  });

  test("returns an empty list for anything that is not an array", () => {
    expect(normalizeReferences(undefined)).toEqual([]);
    expect(normalizeReferences("refs")).toEqual([]);
  });
});

describe("linkCitations", () => {
  test("turns a bare marker into a link to the sources list", () => {
    expect(linkCitations("<p>41% of the week [1].</p>", 1)).toBe(
      '<p>41% of the week <a href="#source-1">[1]</a>.</p>',
    );
  });

  test("links every marker that has a reference", () => {
    const html = linkCitations("<p>One [1] and two [2].</p>", 2);
    expect(html).toContain('href="#source-1"');
    expect(html).toContain('href="#source-2"');
  });

  test("leaves a marker with no matching reference as text", () => {
    const html = linkCitations("<p>Claim [3].</p>", 2);
    expect(html).toBe("<p>Claim [3].</p>");
  });

  test("does nothing when the post stored no references", () => {
    const body = "<p>Claim [1].</p>";
    expect(linkCitations(body, 0)).toBe(body);
  });

  test("is idempotent — a real anchor is not wrapped twice", () => {
    const once = linkCitations("<p>Claim [1].</p>", 1);
    expect(linkCitations(once, 1)).toBe(once);
  });

  test("does not touch a marker that is already the anchor text", () => {
    const body = '<p><a href="#source-1">[1]</a></p>';
    expect(linkCitations(body, 1)).toBe(body);
  });
});

describe("stripUnsourcedFigures", () => {
  test("removes a metric strip whose figures carry no citation", () => {
    const html = `${STRIP(STAT("40%", "Cost savings") + STAT("90%", "Satisfaction"))}<p>After.</p>`;
    const stripped = stripUnsourcedFigures(html);
    expect(stripped).not.toContain("mk-stats");
    expect(stripped).toContain("<p>After.</p>");
  });

  test("keeps a strip where every figure is cited", () => {
    const html = STRIP(STAT("40%", "Cost savings [1]") + STAT("90%", "Satisfaction [2]"));
    expect(stripUnsourcedFigures(html)).toContain("mk-stats");
  });

  test("removes the whole strip when only one figure is cited", () => {
    const html = STRIP(STAT("40%", "Cost savings [1]") + STAT("90%", "Satisfaction"));
    expect(stripUnsourcedFigures(html)).not.toContain("mk-stats");
  });

  test("reads the bar chart's value from <strong>, not the label", () => {
    const cited = `<div class="mk-bars">${BAR("Referral [1]", "78%")}</div>\n</div>`;
    expect(stripUnsourcedFigures(cited)).toContain("mk-bars");

    const uncited = `<div class="mk-bars">${BAR("Referral", "78%")}</div>\n</div>`;
    expect(stripUnsourcedFigures(uncited)).not.toContain("mk-bars");
  });

  test("leaves a mockup alone — it is a frame, not a performance claim", () => {
    const html =
      '<div class="mk-mockup"><div class="mk-mockup-title">Bookings</div>' +
      STAT("12", "confirmed") +
      "</div>";
    expect(stripUnsourcedFigures(html)).toBe(html);
  });

  test("does not leave a dangling empty wrapper behind", () => {
    const html = `${STRIP(STAT("90%", "Satisfaction"))}\n<h2>Next</h2>`;
    expect(stripUnsourcedFigures(html)).not.toMatch(/mk-stats[\s\S]*<\/div>\s*<\/div>/);
  });
});

describe("countUnsourcedBlocks", () => {
  test("counts what stripping would remove", () => {
    const html = [STRIP(STAT("90%", "Satisfaction")), "<p>x</p>", STRIP(STAT("3", "days [1]"))]
      .join("\n");
    expect(countUnsourcedBlocks(html)).toBe(1);
  });

  test("is zero for a body with no metric blocks", () => {
    expect(countUnsourcedBlocks("<p>Prose only.</p>")).toBe(0);
  });
});

describe("parity with the app copy", () => {
  /**
   * `functions/` cannot import from `lib/` (separate tsconfig + rootDir), so the
   * citation logic is duplicated. These assertions are the guard that keeps the
   * two honest — the same arrangement the repo already uses for thumbnails and
   * content rules.
   */
  const appSource = readFileSync(join(__dirname, "../../lib/utils/blog-citations.ts"), "utf8");

  test("links markers with the same pattern and anchor shape", () => {
    expect(appSource).toContain("\\[(\\d{1,2})\\](?!\\s*<\\/a>)");
    expect(appSource).toContain('href="#source-${index}"');
  });

  test("reads mk-stat and mk-bar the same way", () => {
    for (const marker of ['class="mk-stat"', 'class="mk-bar"', "<strong>", "<span>"]) {
      expect(appSource).toContain(marker);
    }
  });

  test("both treat a missing reference as fatal to the link, not the post", () => {
    expect(appSource).toContain("index > referenceCount");
  });
});

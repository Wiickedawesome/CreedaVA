import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import {
  compositionClashes,
  countUnsourcedBlocks,
  linkCitations,
  normalizeReferences,
  stripRepeatedImages,
  stripUnsourcedFigures,
  visualSignature,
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

  test("a mockup is a claim like any other, so an unlabelled one goes", () => {
    // This test used to assert the opposite: mockups were exempt from the gate
    // as "a frame, not a performance claim". That exemption is what let eight
    // posts ship invented dashboards — "$4,250 pipeline velocity", "98.4% SLA" —
    // straight past it. A figure is a claim; the label is what makes an invented
    // one honest, so the label decides.
    const html =
      '<div class="mk-mockup"><div class="mk-mockup-title">Bookings</div>' +
      STAT("12", "confirmed") +
      "</div>";
    expect(stripUnsourcedFigures(html)).toBe("");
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

describe("stripRepeatedImages", () => {
  const url = (slug: string) => `https://images.unsplash.com/${slug}?w=1200&h=675&fit=crop&q=80`;
  const figure = (slug: string, caption: string) =>
    `<figure><img src="${url(slug)}" alt="a"><figcaption>${caption}</figcaption></figure>`;

  test("keeps a figure whose photo is new", () => {
    const html = figure("photo-aaa", "First");

    expect(stripRepeatedImages(html)).toEqual({ html, dropped: 0 });
  });

  test("drops the whole figure, caption included, when the photo was used", () => {
    const html = `${figure("photo-aaa", "Seen elsewhere")}\n<p>After</p>`;
    const result = stripRepeatedImages(html, [url("photo-aaa")]);

    // Removing only the <img> would leave a caption describing a missing photo.
    expect(result.html).not.toContain("figcaption");
    expect(result.html).not.toContain("Seen elsewhere");
    expect(result.html).toContain("<p>After</p>");
    expect(result.dropped).toBe(1);
  });

  test("keeps the first use and drops the second within one body", () => {
    const html = `${figure("photo-aaa", "One")}${figure("photo-aaa", "Two")}`;
    const result = stripRepeatedImages(html);

    expect(result.html).toContain("One");
    expect(result.html).not.toContain("Two");
    expect(result.dropped).toBe(1);
  });

  test("drops a bare <img> that repeats a figure above it", () => {
    const html = `${figure("photo-aaa", "F")}<p><img src="${url("photo-aaa")}" alt="x"></p>`;
    const result = stripRepeatedImages(html);

    expect(result.html.match(/photo-aaa/g)).toHaveLength(1);
    expect(result.dropped).toBe(1);
  });

  test("leaves an image on another host alone", () => {
    const html = '<img src="https://creedava.com/images/local.png" alt="x">';

    expect(stripRepeatedImages(html, ["https://creeda.va/images/local.png"])).toEqual({
      html,
      dropped: 0,
    });
  });

  test("reports nothing dropped for an empty body", () => {
    expect(stripRepeatedImages("", [url("photo-aaa")])).toEqual({ html: "", dropped: 0 });
  });
});

describe("illustrative figures are allowed, unlabelled ones are not", () => {
  /**
   * The policy: an invented number is honest when the figure says it is an
   * example, and a false claim when it does not. Prior to this, `mk-mockup` was
   * exempt from the gate entirely — which is how eight posts shipped invented
   * dashboards ("$4,250 pipeline velocity", "98.4% SLA compliance") unchallenged.
   */
  const mockup = (title: string, body: string) =>
    `<div class="mk-mockup"><div class="mk-mockup-title">${title}</div>${body}</div>`;
  const stat = (value: string, label: string) =>
    `<div class="mk-stat"><strong>${value}</strong><span>${label}</span></div>`;
  const survives = (block: string) => stripUnsourcedFigures(`<p>x</p>${block}<p>y</p>`).includes("mk-");

  test("keeps a mockup labelled as an illustrative example", () => {
    expect(survives(mockup("Illustrative example · daily BI panel", stat("42", "enquiries")))).toBe(
      true,
    );
  });

  test("removes a mockup that presents invented numbers as real", () => {
    expect(survives(mockup("CreedaVA Operations · Daily BI Panel", stat("$4,250", "pipeline")))).toBe(
      false,
    );
  });

  test("keeps a strip labelled as an example", () => {
    expect(
      survives(
        `<div class="mk-stats"><div class="mk-mockup-title">Example figures</div>${stat("12", "tasks")}</div>`,
      ),
    ).toBe(true);
  });

  test("removes an unlabelled and uncited strip", () => {
    expect(survives(`<div class="mk-stats">${stat("40%", "savings")}</div>`)).toBe(false);
  });

  test("removes unlabelled and uncited bars", () => {
    expect(
      survives(`<div class="mk-bars"><div class="mk-bar"><span>A</span><strong>78%</strong></div></div>`),
    ).toBe(false);
  });

  test("keeps a mockup whose figures carry a citation", () => {
    expect(
      survives(mockup("Panel", stat("4", 'churn <a href="#source-1">[1]</a>'))),
    ).toBe(true);
  });

  test("does not treat an unrelated use of the word as a label", () => {
    // The label must be the figure's own title line, not a passing mention.
    expect(
      survives(mockup("CreedaVA Operations", stat("98.4%", "SLA compliance"))),
    ).toBe(false);
  });
});

describe("visualSignature", () => {
  test("reads kinds in document order, not sorted", () => {
    // The variety floor counts kinds, so `img tbl flow` and `flow img tbl` both
    // pass it. They are not the same article, and only order can say so.
    expect(visualSignature(`<img src="/a.jpg"><table></table><div class="mk-flow"></div>`)).toEqual([
      "img",
      "tbl",
      "flow",
    ]);
    expect(visualSignature(`<div class="mk-flow"></div><img src="/a.jpg"><table></table>`)).toEqual([
      "flow",
      "img",
      "tbl",
    ]);
  });

  test("keeps repeats, because placement is the difference", () => {
    expect(visualSignature(`<img src="/a.jpg"><img src="/b.jpg"><table></table>`)).toEqual([
      "img",
      "img",
      "tbl",
    ]);
  });

  test("ignores prose that merely mentions a kind", () => {
    expect(visualSignature("<p>The mockup and the flow and the table.</p>")).toEqual([]);
  });
});

describe("compositionClashes", () => {
  // Measured 2026-12-12: seven of eight posts were `img+tbl+flow+mock`, and every
  // one passed the variety gate. Counting kinds cannot detect twins.
  const SAME = ["img", "tbl", "flow", "mock"];

  test("counts posts that share the exact mix", () => {
    expect(compositionClashes(SAME, [SAME, SAME, ["img", "tbl"]])).toBe(2);
  });

  test("treats a different order as a different mix", () => {
    expect(compositionClashes(SAME, [["tbl", "img", "flow", "mock"]])).toBe(0);
  });

  test("reports no clash against an empty blog", () => {
    expect(compositionClashes(SAME, [])).toBe(0);
  });
});

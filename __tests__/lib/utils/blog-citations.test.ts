import { describe, expect, it } from "vitest";
import { linkCitations, unsourcedFigures } from "@/lib/utils/blog-citations";
import { rebuildArticleBody } from "@/lib/utils/article-body";
import { demoteBodyH1 } from "@/lib/utils/blog-content";

const stat = (value: string, label: string) =>
  `<div class="mk-stat"><strong>${value}</strong><span>${label}</span></div>`;

const strip = (...items: string[]) => `<div class="mk-stats">${items.join("")}</div>`;

const bars = (...items: string[]) => `<div class="mk-bars">${items.join("")}</div>`;

const bar = (label: string, value: string) =>
  `<div class="mk-bar"><span>${label}</span><strong>${value}</strong></div>`;

describe("linkCitations", () => {
  /**
   * The defect this fixes: every stored post wrote `[1]` as plain text while the
   * `Sources` list rendered `<li id="source-1">`, so no reader could reach a
   * source. Measured 2026-12-12 across all 8 posts — zero `#source-` anchors.
   */
  it("links a bare marker to the sources list", () => {
    expect(linkCitations("<p>41% of the week [1].</p>", 1)).toBe(
      '<p>41% of the week <a href="#source-1">[1]</a>.</p>',
    );
  });

  it("links a marker inside a metric strip label", () => {
    const body = strip(stat("$1,200", "missed revenue [2]"));
    expect(linkCitations(body, 2)).toContain('<a href="#source-2">[2]</a>');
  });

  it("leaves a marker as text when no such reference exists", () => {
    expect(linkCitations("<p>Claim [4].</p>", 2)).toBe("<p>Claim [4].</p>");
  });

  it("does nothing when the post has no references at all", () => {
    const body = "<p>Claim [1].</p>";
    expect(linkCitations(body, 0)).toBe(body);
  });

  it("is idempotent and never nests an anchor inside an anchor", () => {
    const once = linkCitations("<p>Claim [1].</p>", 1);
    expect(linkCitations(once, 1)).toBe(once);
    expect(linkCitations(once, 1)).not.toContain("<a href=\"#source-1\"><a");
  });

  it("does not treat a bracketed year as a citation", () => {
    expect(linkCitations("<p>Growth in [2025] was flat.</p>", 3)).toBe(
      "<p>Growth in [2025] was flat.</p>",
    );
  });
});

describe("through the real article pipeline", () => {
  /**
   * The page runs `linkCitations` → `demoteBodyH1` → `rebuildArticleBody`. The
   * last step rebuilds the body from a tag whitelist, so the anchors only matter
   * if they survive it — this composes the real functions on a real stored body
   * shape rather than asserting the helper in isolation.
   */
  const stored = [
    "<h1>The True Cost of DIY Admin</h1>",
    "<p>Owners spend 41% of their time on admin [1].</p>",
    '<div class="mk-stats"><div class="mk-stat"><strong>$1,200</strong>',
    "<span>missed revenue per week [2]</span></div></div>",
    "<p>Delegation lifts output [3].</p>",
  ].join("\n");

  const render = (references: number): string =>
    rebuildArticleBody(demoteBodyH1(linkCitations(stored, references)));

  it("keeps a clickable citation after the body is rebuilt", () => {
    expect(render(3)).toContain('<a href="#source-1">[1]</a>');
    expect(render(3)).toContain('<a href="#source-2">[2]</a>');
    expect(render(3)).toContain('<a href="#source-3">[3]</a>');
  });

  it("leaves no bare marker behind when every reference exists", () => {
    expect(render(3)).not.toMatch(/\[\d\](?!<\/a>)/);
  });

  it("keeps an orphan marker as plain text through the rebuild", () => {
    expect(render(1)).toMatch(/\[3\]/);
    expect(render(1)).not.toContain('href="#source-3"');
  });

  it("still demotes the body h1", () => {
    expect(render(3)).not.toContain("<h1");
  });
});

describe("unsourcedFigures", () => {
  it("names every figure in a strip that carries no citation", () => {
    const body = strip(stat("40%", "Cost savings"), stat("90%", "Satisfaction"));
    expect(unsourcedFigures(body)).toEqual([
      { value: "40%", label: "Cost savings" },
      { value: "90%", label: "Satisfaction" },
    ]);
  });

  it("reports nothing when every figure is cited", () => {
    const body = strip(stat("40%", "Cost savings [1]"), stat("90%", "Satisfaction [2]"));
    expect(unsourcedFigures(body)).toEqual([]);
  });

  it("reads a bar chart's figure from <strong> and its label from <span>", () => {
    expect(unsourcedFigures(bars(bar("Referral", "78%")))).toEqual([
      { value: "78%", label: "Referral" },
    ]);
  });

  it("counts an existing anchor as a citation", () => {
    const body = strip(
      stat("40%", 'cost savings <a href="#source-1">[1]</a>'),
    );
    expect(unsourcedFigures(body)).toEqual([]);
  });

  it("ignores a mockup, which is a frame rather than a performance claim", () => {
    const body = `<div class="mk-mockup"><div class="mk-mockup-title">Bookings</div>${stat("12", "confirmed")}</div>`;
    expect(unsourcedFigures(body)).toEqual([]);
  });

  it("handles a body with no visual blocks", () => {
    expect(unsourcedFigures("<p>Prose only.</p>")).toEqual([]);
    expect(unsourcedFigures("")).toEqual([]);
  });

  it("catches the exact figures that shipped on a live post", () => {
    // ready-to-grow-contact-creedava-virtual-assistants-today, published.
    const body = strip(
      stat("40%", "Cost Savings"),
      stat("20+", "Hours Reclaimed Weekly"),
      stat("90%", "Client Satisfaction"),
    );
    expect(unsourcedFigures(body).map((figure) => figure.value)).toEqual([
      "40%",
      "20+",
      "90%",
    ]);
  });
});

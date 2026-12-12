import { describe, expect, it } from "vitest";
import { measureArticleVisuals, visualGaps, visualVariety } from "@/lib/utils/article-visuals";

/** Filler prose, so a fixture clears the word floor without padding by hand. */
const prose = (words = 1600) => `<p>${Array.from({ length: words }, () => "word").join(" ")}</p>`;

const SECTIONS = "<h2>A</h2><h2>B</h2><h2>C</h2><h2>D</h2><h2>E</h2><h2>F</h2>";

const IMAGES = `
  <figure><img src="/a.jpg" alt="A"><figcaption>A</figcaption></figure>
  <figure><img src="/b.jpg" alt="B"><figcaption>B</figcaption></figure>
  <figure><img src="/c.jpg" alt="C"><figcaption>C</figcaption></figure>
`;

const RICH_BODY = `
  <p>Opening paragraph that sets up the article.</p>
  ${SECTIONS}
  ${IMAGES}
  <table><tr><th>A</th></tr><tr><td>1</td></tr></table>
  <div class="mk-stats"><div class="mk-stat"><strong>15</strong><span>days</span></div></div>
  <div class="mk-bars"><div class="mk-bar"><span>A</span><strong>1</strong></div></div>
  <div class="mk-flow"><div class="mk-step"><strong>A</strong><span>B</span></div></div>
  <div class="mk-mockup"><div class="mk-stat"><strong>1</strong><span>B</span></div></div>
  ${prose()}
`;

/** Six sections, three images and one chart — clears every floor but variety. */
const COMPLETE_BUT_FLAT = `
  ${SECTIONS}
  ${IMAGES}
  <table><tr><td>1</td></tr></table>
  ${prose()}
`;

describe("measureArticleVisuals", () => {
  it("counts every sanctioned block", () => {
    const visuals = measureArticleVisuals(RICH_BODY);
    expect(visuals.sections).toBe(6);
    expect(visuals.figures).toBe(3);
    expect(visuals.repeatedImages).toBe(0);
    expect(visuals.tables).toBe(1);
    expect(visuals.metricStrips).toBe(1);
    expect(visuals.barCharts).toBe(1);
    expect(visuals.flows).toBe(1);
    expect(visuals.mockups).toBe(1);
  });

  it("does not count markup or stylesheet text as words", () => {
    const visuals = measureArticleVisuals("<style>p{color:red}</style><p>One two three.</p>");
    expect(visuals.words).toBe(3);
  });

  it("does not count a plain div as a visual", () => {
    const visuals = measureArticleVisuals('<div><div><p>Words only.</p></div></div>');
    expect(visuals.tables + visuals.metricStrips + visuals.barCharts).toBe(0);
  });

  it("counts a reused photo as a repeat, not as a second image", () => {
    const visuals = measureArticleVisuals(
      '<img src="/a.jpg" alt="A"><img src="/a.jpg" alt="A again"><img src="/b.jpg" alt="B">',
    );
    expect(visuals.figures).toBe(3);
    expect(visuals.repeatedImages).toBe(1);
  });
});

describe("visualVariety", () => {
  it("counts distinct kinds, not total blocks", () => {
    const visuals = measureArticleVisuals(
      '<img src="/a.jpg" alt="A"><img src="/b.jpg" alt="B"><img src="/c.jpg" alt="C">',
    );
    expect(visuals.figures).toBe(3);
    expect(visualVariety(visuals)).toBe(1);
  });

  it("counts each sanctioned block kind once", () => {
    expect(visualVariety(measureArticleVisuals(RICH_BODY))).toBe(6);
  });
});

describe("visualGaps", () => {
  it("reports nothing for a body that has the shapes", () => {
    expect(visualGaps(measureArticleVisuals(RICH_BODY))).toEqual([]);
  });

  it("names every gap in a prose-only body", () => {
    const gaps = visualGaps(measureArticleVisuals("<h2>One</h2><p>Short.</p>"));
    expect(gaps).toEqual([
      "under 1500 words",
      "fewer than 6 sections",
      "fewer than 3 images",
      "no table, bar chart or mockup",
      "no metric strip or bar chart",
    ]);
  });

  it("treats a mockup as a chart, and a metric strip as a figure", () => {
    const body = `
      ${SECTIONS}
      ${IMAGES}
      <div class="mk-mockup"><div class="mk-stat"><strong>1</strong><span>B</span></div></div>
      <div class="mk-stats"><div class="mk-stat"><strong>1</strong><span>B</span></div></div>
      <table><tr><td>1</td></tr></table>
      ${prose()}
    `;
    expect(visualGaps(measureArticleVisuals(body))).toEqual([]);
  });

  it("flags a body that got longer by padding", () => {
    const body = `${COMPLETE_BUT_FLAT}<div class="mk-stats"><div class="mk-stat"><strong>1</strong><span>B</span></div></div><div class="mk-flow"><div class="mk-step"><strong>A</strong><span>B</span></div></div>${prose(3100)}`;
    expect(visualGaps(measureArticleVisuals(body))).toEqual([
      "over 3000 words — trim, do not pad",
    ]);
  });

  it("flags a body that shows the same photo twice", () => {
    const body = `
      ${SECTIONS}
      <figure><img src="/a.jpg" alt="A"></figure>
      <figure><img src="/a.jpg" alt="A"></figure>
      <figure><img src="/b.jpg" alt="B"></figure>
      <table><tr><td>1</td></tr></table>
      <div class="mk-stats"><div class="mk-stat"><strong>1</strong><span>B</span></div></div>
      ${prose()}
    `;
    expect(visualGaps(measureArticleVisuals(body))).toEqual([
      "repeats an image 1× — every picture must be different",
    ]);
  });

  it("names the missing kinds before it complains about variety", () => {
    const body = `
      ${SECTIONS}
      <div class="mk-stats"><div class="mk-stat"><strong>1</strong><span>B</span></div></div>
      <div class="mk-stats"><div class="mk-stat"><strong>2</strong><span>C</span></div></div>
      ${prose()}
    `;
    const gaps = visualGaps(measureArticleVisuals(body));
    expect(gaps).toEqual(["fewer than 3 images", "no table, bar chart or mockup"]);
  });

  it("warns when a complete body still leans on three kinds", () => {
    const body = `${COMPLETE_BUT_FLAT}
      <div class="mk-stats"><div class="mk-stat"><strong>1</strong><span>B</span></div></div>
    `;
    expect(visualGaps(measureArticleVisuals(body))).toEqual([
      "only 3 kinds of visual — vary the mix across posts",
    ]);
  });

  it("does not warn about variety once four kinds are present", () => {
    const body = `${COMPLETE_BUT_FLAT}
      <div class="mk-stats"><div class="mk-stat"><strong>1</strong><span>B</span></div></div>
      <div class="mk-bars"><div class="mk-bar"><span>A</span><strong>1</strong></div></div>
    `;
    expect(visualGaps(measureArticleVisuals(body))).toEqual([]);
  });
});

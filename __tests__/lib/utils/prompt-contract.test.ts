/**
 * Prompt contract and generated-output gate.
 *
 * The existing `ai-system-prompt.test.ts` checks that the rule TEXT still says
 * the right things. That proves the words did not change; it cannot prove an
 * output would be acceptable. This file adds the second half: a synthetic
 * article that must clear every content floor, and one that must not.
 *
 * It does not call a model. A real eval needs API calls, which cannot run in a
 * test suite; what is pinned here is the gate itself, so a future prompt edit
 * that would ship an article with no visuals fails a test instead of a page.
 */

import { describe, expect, it } from "vitest";
import {
  BLOG_BODY_RULES_2026,
  DESIGN_SYSTEM_2026,
  HTML_CONTENT_RULES_2026,
  LANDING_PAGE_RULES_2026,
  PROMPT_VERSION,
  promptFingerprint,
} from "@/lib/utils/ai-design-2026";
import {
  measureArticleVisuals,
  visualGaps,
  visualVariety,
} from "@/lib/utils/article-visuals";

/** One paragraph of body copy. Repeated by the fixtures below. */
const PARAGRAPH =
  "<p>A dedicated assistant keeps a written record of every recurring task, so the work " +
  "does not depend on anyone remembering it. The record is the handover: when a task changes " +
  "hands, the next person reads what happened last time instead of asking again. That is the " +
  "whole difference between a role that scales and one that quietly absorbs a person's week.</p>";

function section(heading: string, body: string): string {
  return `<h2>${heading}</h2>${body}`;
}

/**
 * A body that clears every floor.
 *
 * Text is repeated on purpose: this fixture exists to exercise the counters,
 * not to read well. Keeping it generated means the gate cannot drift out of
 * sync with a word-count threshold.
 */
function goodArticle(): string {
  const body = PARAGRAPH.repeat(5);
  return [
    section("What a recurring task record is for", body),
    section(
      "How the handover actually works",
      `${body}
       <figure>
         <img src="https://images.unsplash.com/photo-approved" alt="A written task record beside a laptop">
         <figcaption>The record is the handover document.</figcaption>
       </figure>`,
    ),
    section(
      "Where the work usually breaks",
      `${body}
       <div class="mk-stats">
         <div class="mk-stat"><strong>15</strong><span>minutes to read the record</span></div>
         <div class="mk-stat"><strong>7</strong><span>days to a usable first version</span></div>
       </div>`,
    ),
    section(
      "Comparing the three staffing routes",
      `${body}
       <table>
         <tr><th>Route</th><th>What you own</th><th>Act when</th></tr>
         <tr><td>In-house</td><td>Hiring and cover</td><td>Volume is predictable</td></tr>
         <tr><td>Shared queue</td><td>Nothing</td><td>Tasks are one-off</td></tr>
         <tr><td>Dedicated assistant</td><td>The process</td><td>Work repeats weekly</td></tr>
       </table>
       <figure>
         <img src="https://images.unsplash.com/photo-approved-three" alt="Three columns compared on a whiteboard">
         <figcaption>Each route trades control for cover.</figcaption>
       </figure>`,
    ),
    section(
      "What to measure after the first month",
      `${body}
       <div class="mk-bars">
         <div class="mk-bar"><span>Tasks documented</span><strong>78</strong></div>
         <div class="mk-bar"><span>Tasks still undocumented</span><strong>22</strong></div>
       </div>`,
    ),
    section(
      "Next step",
      `${body}
       <figure>
         <img src="https://images.unsplash.com/photo-approved-two" alt="A team reviewing a process document">
         <figcaption>Review once a week, not once a quarter.</figcaption>
       </figure>
       <p>If the list above looks like your week, <a href="/contact">book a consultation</a>.</p>`,
    ),
  ].join("");
}

/** A body that should fail every visual floor. */
function thinArticle(): string {
  return `<p>${PARAGRAPH.replace(/<\/?p>/g, "")}</p>`.repeat(1);
}

describe("prompt versioning", () => {
  it("uses a dated version so a rule change is identifiable", () => {
    expect(PROMPT_VERSION).toMatch(/^\d{4}\.\d{2}\.\d{2}$/);
  });

  it("fingerprints the rules that reach the model", () => {
    const fingerprint = promptFingerprint();
    expect(fingerprint).toMatch(/^[0-9a-f]{8}$/);

    const changed = promptFingerprint({
      design: DESIGN_SYSTEM_2026,
      html: HTML_CONTENT_RULES_2026,
      landing: LANDING_PAGE_RULES_2026,
      blog: `${BLOG_BODY_RULES_2026} `,
    });
    expect(changed).not.toBe(fingerprint);
  });

  it("is stable for unchanged rules", () => {
    expect(promptFingerprint()).toBe(promptFingerprint());
  });
});

describe("generated-output gate", () => {
  it("accepts a body that carries visuals in every required kind", () => {
    const visuals = measureArticleVisuals(goodArticle());

    expect(visuals.words).toBeGreaterThanOrEqual(1500);
    expect(visuals.words).toBeLessThanOrEqual(3000);
    expect(visuals.sections).toBeGreaterThanOrEqual(6);
    expect(visuals.figures).toBeGreaterThanOrEqual(3);
    expect(visuals.repeatedImages).toBe(0);
    expect(visualVariety(visuals)).toBeGreaterThanOrEqual(4);
    expect(visualGaps(visuals)).toEqual([]);
  });

  it("rejects a body of paragraphs only", () => {
    const gaps = visualGaps(measureArticleVisuals(thinArticle()));

    expect(gaps.length).toBeGreaterThan(0);
    expect(gaps.some((gap) => gap.includes("words"))).toBe(true);
    expect(gaps.some((gap) => gap.includes("no table, bar chart or mockup"))).toBe(true);
  });

  it("carries no fabricated credibility phrases", () => {
    const body = goodArticle();
    const banned = [
      "500+ clients",
      "trusted by",
      "money-back guarantee",
      "risk-free",
      "rank #1",
      "guaranteed results",
    ];

    for (const phrase of banned) {
      expect(body.toLowerCase()).not.toContain(phrase);
    }
  });
});

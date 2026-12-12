/**
 * Make inline citations clickable.
 *
 * The rules ask the model to write `<a href="#source-1">[1]</a>`, but every
 * model that has actually run writes a bare `[1]` in a text node. Measured
 * 2026-12-12: all 8 published-or-drafted posts contained zero `#source-` anchors
 * while 5 of them stored a `references` array, so the `Sources` list rendered
 * `<li id="source-1">` and nothing on the page pointed at it. A citation a
 * reader cannot follow is decoration, not evidence.
 *
 * Fixing it at render instead of at write is deliberate: it repairs the posts
 * already in Firestore without rewriting a single document, and it keeps
 * working for any future writer that forgets.
 */

/**
 * Turn bare `[n]` markers into links to the numbered Sources list.
 *
 * `referenceCount` is how many entries the post actually stored. A marker
 * pointing past the end is left as literal text — a link to a source that does
 * not exist is worse than no link, because it looks verified and is not.
 *
 * Markers already inside an `<a>` are untouched, so this is idempotent and safe
 * on a body that already has anchors.
 */
export function linkCitations(html: string, referenceCount: number): string {
  if (!html || referenceCount < 1) return html;

  return html.replace(/\[(\d{1,2})\](?!\s*<\/a>)/g, (match, digits: string) => {
    const index = Number(digits);
    if (!Number.isInteger(index) || index < 1 || index > referenceCount) return match;
    return `<a href="#source-${index}">[${index}]</a>`;
  });
}

/**
 * A figure in a metric strip or bar chart that carries no citation.
 *
 * The strips are the most persuasive thing on the page and the easiest to
 * invent: the live `ready-to-grow-contact-…` post shipped "40% Cost Savings",
 * "90% Client Satisfaction" and "20+ Hours Reclaimed Weekly" with no source at
 * all, which is exactly the "invented credibility" the rules ban.
 */
export interface UnsourcedFigure {
  /** The figure as displayed, e.g. "40%" or "$1,200". */
  value: string;
  /** The words attached to it, so the admin can find it. */
  label: string;
}

/** Strip markup, collapse whitespace. */
function textOf(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** A citation marker the body can link: `[1]`, or an anchor to `#source-1`. */
function hasCitation(html: string): boolean {
  return /\[\d{1,2}\]/.test(html) || /<a[^>]+href="#source-\d+"/i.test(html);
}

/**
 * Remove every `<div class="mk-mockup">…</div>` span.
 *
 * A mockup is the sanctioned stand-in for a product screenshot: a frame around
 * the reader's own numbers, explicitly not a measurement of ours. Its figures are
 * illustrations, so flagging them as unsourced claims would train the author to
 * ignore this check. Nesting means the close tag has to be counted, not matched.
 */
function withoutMockups(html: string): string {
  const OPEN = '<div class="mk-mockup">';
  let result = "";
  let cursor = 0;

  for (;;) {
    const start = html.indexOf(OPEN, cursor);
    if (start === -1) return result + html.slice(cursor);
    result += html.slice(cursor, start);

    let depth = 0;
    let scan = start;
    for (;;) {
      const nextOpen = html.indexOf("<div", scan);
      const nextClose = html.indexOf("</div>", scan);
      if (nextClose === -1) {
        cursor = html.length;
        break;
      }
      if (nextOpen !== -1 && nextOpen < nextClose) {
        depth += 1;
        scan = nextOpen + 4;
      } else {
        depth -= 1;
        scan = nextClose + 6;
        if (depth === 0) {
          cursor = scan;
          break;
        }
      }
    }
  }
}

/**
 * Every metric-strip or bar-chart figure with no citation attached.
 *
 * The two blocks put their value on opposite sides, which is why they are read
 * separately rather than with one clever pattern:
 *
 *   mk-stat → `<strong>` is the figure, `<span>` the words
 *   mk-bar  → `<span>` is the row label, `<strong>` the figure
 *
 * Only sanctioned blocks are inspected: they are the ones that state a number
 * as a standalone claim. A figure inside a sentence is the prose rules' job, and
 * a table cell cannot be attributed to one number without guessing.
 */
export function unsourcedFigures(html: string): UnsourcedFigure[] {
  if (!html) return [];

  const scannable = withoutMockups(html);
  const figures: UnsourcedFigure[] = [];

  for (const item of scannable.matchAll(/<div class="mk-stat">([\s\S]*?)<\/div>/g)) {
    const inner = item[1] ?? "";
    if (hasCitation(inner)) continue;
    const value = textOf(/<strong>([\s\S]*?)<\/strong>/.exec(inner)?.[1] ?? "");
    const label = textOf(/<span>([\s\S]*?)<\/span>/.exec(inner)?.[1] ?? "");
    if (value) figures.push({ value, label });
  }

  for (const item of scannable.matchAll(/<div class="mk-bar">([\s\S]*?)<\/div>/g)) {
    const inner = item[1] ?? "";
    if (hasCitation(inner)) continue;
    const value = textOf(/<strong>([\s\S]*?)<\/strong>/.exec(inner)?.[1] ?? "");
    const label = textOf(/<span>([\s\S]*?)<\/span>/.exec(inner)?.[1] ?? "");
    if (value) figures.push({ value, label });
  }

  return figures;
}

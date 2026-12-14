/**
 * Framework-agnostic HTML sanitizer using an element/attribute allowlist.
 *
 * Runs identically on the server and in the browser (no DOMParser), so the
 * server-rendered markup matches what hydration produces and SSR can actually
 * keep safe markup instead of stripping every tag.
 */

export interface SanitizeHtmlOptions {
  /** Preserve `style` attributes unless they contain a dangerous construct. */
  allowStyle?: boolean;
  /** Preserve `class` attributes (admin previews of styled content). */
  allowClass?: boolean;
}

const ALLOWED_TAGS = new Set([
  "p", "br", "b", "i", "u", "em", "strong", "a", "ul", "ol", "li",
  "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "pre", "code",
  "span", "div", "hr", "sub", "sup", "mark", "small", "del", "ins",
  "table", "thead", "tbody", "tfoot", "tr", "th", "td", "caption",
  "img", "figure", "figcaption", "details", "summary",
]);

const VOID_TAGS = new Set(["br", "hr", "img"]);

/** Elements whose content must be discarded along with the tag. */
const DANGEROUS_BLOCK_TAGS = [
  "script",
  "style",
  "iframe",
  "object",
  "embed",
  "template",
  "noscript",
  "textarea",
  "title",
  "svg",
  "math",
  "form",
  "select",
  "button",
];

const ALLOWED_ATTRS: Record<string, Set<string>> = {
  a: new Set(["href", "title"]),
  img: new Set(["src", "alt", "width", "height"]),
  td: new Set(["colspan", "rowspan"]),
  th: new Set(["colspan", "rowspan"]),
  details: new Set(["open"]),
};

const SAFE_URL_PATTERN = /^(?:https?:\/\/|mailto:|tel:|\/|#)/i;
const DANGEROUS_STYLE =
  /expression\s*\(|javascript:|vbscript:|behavior\s*:|@import/i;

function isUrlSafe(url: string): boolean {
  return SAFE_URL_PATTERN.test(url.trim());
}

function decodeEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex: string) =>
      String.fromCodePoint(parseInt(hex, 16)),
    )
    .replace(/&#(\d+);?/g, (_, dec: string) =>
      String.fromCodePoint(Number(dec)),
    )
    .replace(/&colon;/gi, ":")
    .replace(/&tab;/gi, "\t")
    .replace(/&newline;/gi, "\n")
    .replace(/&amp;/gi, "&");
}

function escapeAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function stripDangerousBlocks(input: string): string {
  const pattern = new RegExp(
    `<(${DANGEROUS_BLOCK_TAGS.join("|")})\\b[^>]*>[\\s\\S]*?<\\/\\1\\s*>`,
    "gi",
  );
  let output = input;
  // Repeat so nested blocks cannot reassemble after one pass.
  for (let i = 0; i < 5; i++) {
    const next = output.replace(pattern, "");
    if (next === output) break;
    output = next;
  }
  return output;
}

function sanitizeTagAttributes(
  tag: string,
  rawAttrs: string,
  options: SanitizeHtmlOptions,
): string {
  const allowedForTag = ALLOWED_ATTRS[tag];
  const kept: string[] = [];
  let hrefValue: string | null = null;
  const attrPattern =
    /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;

  let match: RegExpExecArray | null;
  while ((match = attrPattern.exec(rawAttrs)) !== null) {
    const name = match[1].toLowerCase();
    const value = match[2] ?? match[3] ?? match[4] ?? "";

    if (name.startsWith("on")) continue;

    if (name === "style") {
      if (options.allowStyle && !DANGEROUS_STYLE.test(value)) {
        kept.push(`style="${escapeAttr(value)}"`);
      }
      continue;
    }
    if (name === "class") {
      if (options.allowClass) kept.push(`class="${escapeAttr(value)}"`);
      continue;
    }
    if (!allowedForTag?.has(name)) continue;

    if (name === "href" || name === "src") {
      const decoded = decodeEntities(value).replace(/[\u0000-\u0020]+/g, "");
      if (!isUrlSafe(decoded)) continue;
      if (name === "href") hrefValue = decoded;
    }
    kept.push(`${name}="${escapeAttr(value)}"`);
  }

  // Same-document anchors (e.g. citation markers) must navigate in place.
  if (tag === "a" && !hrefValue?.startsWith("#")) {
    kept.push('rel="noopener noreferrer ugc"');
    kept.push('target="_blank"');
  }

  return kept.length > 0 ? ` ${kept.join(" ")}` : "";
}

export function sanitizeHtml(
  dirty: string,
  options: SanitizeHtmlOptions = {},
): string {
  if (!dirty) return "";

  const withoutComments = stripDangerousBlocks(dirty)
    .replace(/<!DOCTYPE[^>]*>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "");
  const tagPattern = /<\s*(\/?)\s*([a-zA-Z][a-zA-Z0-9-]*)([^<>]*?)>/g;
  const output: string[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tagPattern.exec(withoutComments)) !== null) {
    const text = withoutComments.slice(lastIndex, match.index);
    // Escape stray `<` so split/disallowed tags cannot recombine into markup.
    if (text) output.push(text.replace(/</g, "&lt;"));
    lastIndex = tagPattern.lastIndex;

    const closing = match[1] === "/";
    const tag = match[2].toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) continue;
    if (closing) {
      if (!VOID_TAGS.has(tag)) output.push(`</${tag}>`);
      continue;
    }

    const attrs = sanitizeTagAttributes(tag, match[3], options);
    output.push(`<${tag}${attrs}>`);
  }

  const trailing = withoutComments.slice(lastIndex);
  if (trailing) output.push(trailing.replace(/</g, "&lt;"));

  return output.join("");
}

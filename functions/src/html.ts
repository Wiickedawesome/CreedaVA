/**
 * HTML helpers shared by Cloud Functions that build or store HTML for the
 * admin dashboard.
 */

import { parse } from "node-html-parser";

/** Escape text for interpolation into an HTML body or attribute. */
export function escapeHtml(input: string): string {
  return input
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

const DANGEROUS_TAGS = [
  "script",
  "style",
  "iframe",
  "object",
  "embed",
  "form",
  "input",
  "button",
  "textarea",
  "select",
  "option",
  "meta",
  "link",
  "base",
  "svg",
  "math",
  "video",
  "audio",
  "source",
  "track",
  "canvas",
  "template",
  "noscript",
  "frame",
  "frameset",
  "applet",
].join(", ");

const SAFE_URL = /^(?:https?:\/\/|mailto:|tel:|cid:|data:image\/(?:png|jpe?g|gif|webp);base64,)/i;
const DANGEROUS_STYLE = /expression\s*\(|javascript:|vbscript:|behavior\s*:|@import/i;
const URL_ATTRS = new Set(["href", "src", "xlink:href", "action", "formaction", "poster", "background"]);

/**
 * Reduce untrusted email HTML to content that is safe to render inside the
 * admin dashboard.
 *
 * The raw Gmail body is attacker-controlled: anyone who can send mail to the
 * inbox can include scripts, event handlers or javascript: URLs. The parser
 * builds a DOM first, then dangerous elements and attributes are removed
 * before it is serialized back to a fragment.
 */
export function sanitizeEmailHtml(dirty: string): string {
  if (!dirty) return "";

  const root = parse(dirty);
  for (const element of root.querySelectorAll(DANGEROUS_TAGS)) element.remove();

  for (const element of root.querySelectorAll("*")) {
    const attribs = element.attributes;

    for (const rawName of Object.keys(attribs)) {
      const name = rawName.toLowerCase();
      const value = attribs[rawName] ?? "";

      if (
        name.startsWith("on") ||
        name === "srcdoc" ||
        (name === "style" && DANGEROUS_STYLE.test(value))
      ) {
        element.removeAttribute(rawName);
        continue;
      }
      if (URL_ATTRS.has(name) && !SAFE_URL.test(value.trim())) {
        element.removeAttribute(rawName);
      }
    }

    if (element.tagName.toLowerCase() === "a") {
      element.setAttribute("rel", "noopener noreferrer nofollow");
      element.setAttribute("target", "_blank");
    }
  }

  const body = root.querySelector("body");
  return (body ?? root).innerHTML;
}

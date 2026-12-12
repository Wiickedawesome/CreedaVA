import { describe, expect, it } from "vitest";
import { bodyReferencesUrl } from "../src/seo/blog-body";

/**
 * Measured 2026-12-12: a generated article held six `<img>` tags whose `src`
 * used `&amp;`, while the resolved URLs used a bare `&`. Every source check was
 * false, so `images` was stored as `[]` — the next post then had no exclusion
 * list and could reuse the same photos, and no Unsplash download was reported.
 * The image still rendered, which is why nothing looked wrong.
 */
const URL = "https://images.unsplash.com/photo-123?w=1200&h=675&fit=crop";

describe("bodyReferencesUrl", () => {
  it("matches a raw URL", () => {
    expect(bodyReferencesUrl(`<img src="${URL}">`, URL)).toBe(true);
  });

  it("matches an HTML-escaped URL, which is what the writer actually emits", () => {
    const escaped = URL.replace(/&/g, "&amp;");
    expect(bodyReferencesUrl(`<img src="${escaped}">`, URL)).toBe(true);
  });

  it("does not match a different photo", () => {
    const other = URL.replace("photo-123", "photo-999");
    expect(bodyReferencesUrl(`<img src="${other}">`, URL)).toBe(false);
  });

  it("returns false for an empty URL rather than matching everything", () => {
    // `"".includes("")` is true, so an unguarded helper would claim every body
    // contains an empty URL — the exact shape of a silent always-true bug.
    expect(bodyReferencesUrl("<p>anything</p>", "")).toBe(false);
  });
});

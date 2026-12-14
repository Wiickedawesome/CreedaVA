import { describe, expect, it } from "vitest";
import { sanitizeHtml } from "@/lib/utils/sanitize-html";

describe("sanitizeHtml", () => {
  it("keeps allowed markup and removes script blocks", () => {
    const result = sanitizeHtml(
      '<p>Hello <strong>team</strong></p><script>alert(1)</script>',
    );
    expect(result).toBe("<p>Hello <strong>team</strong></p>");
  });

  it("strips event handlers and javascript URLs, including entity-encoded ones", () => {
    const result = sanitizeHtml(
      '<img src="x" onerror="alert(1)">' +
        '<a href="javascript:alert(1)">bad</a>' +
        '<a href="jav&#97;script:alert(1)">encoded</a>' +
        '<a href="https://creedava.com">good</a>',
    );
    expect(result).not.toContain("onerror");
    expect(result).not.toContain("javascript:");
    expect(result).toContain('href="https://creedava.com"');
    expect(result).toContain('rel="noopener noreferrer ugc"');
  });

  it("keeps same-document fragment links usable in place", () => {
    const result = sanitizeHtml('<p>Citation <a href="#source-1">[1]</a></p>');
    expect(result).toBe('<p>Citation <a href="#source-1">[1]</a></p>');
  });

  it("escapes stray angle brackets so split tags cannot recombine", () => {
    const result = sanitizeHtml("<scr<script>ipt>alert(1)</script>");
    expect(result).not.toContain("<script");
    expect(result).toContain("&lt;scr");
  });

  it("preserves style and class only when asked", () => {
    const html = '<div class="hero" style="color:red">Hi</div>';
    expect(sanitizeHtml(html)).toBe("<div>Hi</div>");
    expect(sanitizeHtml(html, { allowStyle: true, allowClass: true })).toBe(
      '<div class="hero" style="color:red">Hi</div>',
    );
  });

  it("drops dangerous CSS constructs even when styles are allowed", () => {
    const result = sanitizeHtml(
      '<div style="background:url(javascript:alert(1))">x</div>',
      { allowStyle: true },
    );
    expect(result).toBe("<div>x</div>");
  });
});

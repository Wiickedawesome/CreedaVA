import { describe, expect, it } from "vitest";
import { escapeHtml, sanitizeEmailHtml } from "../src/html";

describe("escapeHtml", () => {
  it("escapes all HTML-significant characters", () => {
    expect(escapeHtml(`<a href="x" title='y'>&`)).toBe(
      "&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;",
    );
  });
});

describe("sanitizeEmailHtml", () => {
  it("removes scripts, handlers and javascript URLs", () => {
    const result = sanitizeEmailHtml(
      '<p style="color:red">Hi</p>' +
        "<script>alert(1)</script>" +
        '<img src="https://x/y.png" onerror="alert(2)">' +
        '<a href="javascript:alert(3)">click</a>',
    );
    expect(result).toContain('<p style="color:red">Hi</p>');
    expect(result).not.toContain("<script");
    expect(result).not.toContain("onerror");
    expect(result).not.toContain("javascript:");
    expect(result).toContain('src="https://x/y.png"');
  });

  it("keeps safe mail links", () => {
    const result = sanitizeEmailHtml(
      '<a href="mailto:hello@creedava.com">Email us</a>',
    );
    expect(result).toContain('href="mailto:hello@creedava.com"');
  });
});

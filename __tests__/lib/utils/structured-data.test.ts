import { describe, it, expect } from "vitest";

import {
  ORGANIZATION,
  ORGANIZATION_ID,
  websiteJsonLd,
  breadcrumbJsonLd,
  serviceJsonLd,
  faqJsonLd,
  blogPostingJsonLd,
  webPageJsonLd,
  forumPostingJsonLd,
  contactPageJsonLd,
  jsonLdHtml,
} from "@/lib/utils/structured-data";

const SITE = "https://creedava.com";

describe("Structured Data (JSON-LD)", () => {
  // ─── ORGIZATION, the shared node ────────────────────

  describe("ORGANIZATION", () => {
    it("has a stable @id", () => {
      expect(ORGANIZATION_ID).toBe(`${SITE}/#organization`);
      expect(ORGANIZATION["@id"]).toBe(ORGANIZATION_ID);
    });

    it("carries the identity a crawler reads", () => {
      expect(ORGANIZATION.name).toBe("Creeda Virtual Assistants");
      expect(ORGANIZATION.alternateName).toContain("CreedaVA");
      expect(ORGANIZATION.url).toBe(SITE);
    });

    it("publishes a raster logo, not the vector one", () => {
      // /icon.svg served fine but is vector; /apple-icon is a measured 180×180
      // PNG, which is what Google's logo guidance asks for.
      expect(ORGANIZATION.logo).toBe(`${SITE}/apple-icon`);
      expect(ORGANIZATION.logo.endsWith(".svg")).toBe(false);
    });

    it("is referenced by @id everywhere, never copied", () => {
      // Catches the regression this refactor fixed: three full copies of the
      // node per page, with nothing tying them together.
      const references = [
        websiteJsonLd().publisher,
        serviceJsonLd({ name: "X", description: "Y" }).provider,
        blogPostingJsonLd({ title: "T", slug: "t", excerpt: "X" }).author,
        blogPostingJsonLd({ title: "T", slug: "t", excerpt: "X" }).publisher,
        webPageJsonLd({ name: "N", description: "D", url: "/x" }).publisher,
      ];
      for (const reference of references) {
        expect(reference).toEqual({ "@id": ORGANIZATION_ID });
      }
    });
  });

  // ─── websiteJsonLd ──────────────────────────────────

  describe("websiteJsonLd", () => {
    it("returns WebSite schema with no sitelinks searchbox", () => {
      const ld = websiteJsonLd();
      expect(ld["@context"]).toBe("https://schema.org");
      expect(ld["@type"]).toBe("WebSite");
      expect(ld.name).toBe("Creeda Virtual Assistants");
      expect(ld.url).toBe(SITE);
      // It advertised a SearchAction against /forum?q=…, which no route reads,
      // and Google retired the sitelinks searchbox in November 2024.
      expect("potentialAction" in ld).toBe(false);
    });

    it("has publisher organization", () => {
      const ld = websiteJsonLd();
      expect(ld.publisher).toEqual({ "@id": ORGANIZATION_ID });
      expect(ORGANIZATION.name).toBe("Creeda Virtual Assistants");
    });
  });

  // ─── breadcrumbJsonLd ───────────────────────────────

  describe("breadcrumbJsonLd", () => {
    it("builds BreadcrumbList with correct positions", () => {
      const ld = breadcrumbJsonLd([
        { name: "Home", href: "/" },
        { name: "Services", href: "/services" },
      ]);
      expect(ld["@type"]).toBe("BreadcrumbList");
      expect(ld.itemListElement).toHaveLength(2);
      expect(ld.itemListElement[0].position).toBe(1);
      expect(ld.itemListElement[1].position).toBe(2);
    });

    it("prepends SITE to relative hrefs", () => {
      const ld = breadcrumbJsonLd([{ name: "About", href: "/about" }]);
      expect(ld.itemListElement[0].item).toBe(`${SITE}/about`);
    });

    it("keeps absolute URLs as-is", () => {
      const ld = breadcrumbJsonLd([
        { name: "External", href: "https://other.com" },
      ]);
      expect(ld.itemListElement[0].item).toBe("https://other.com");
    });
  });

  // ─── serviceJsonLd ─────────────────────────────────

  describe("serviceJsonLd", () => {
    it("returns Service schema with provider", () => {
      const ld = serviceJsonLd({
        name: "Executive VA",
        description: "Dedicated executive assistant services",
      });
      expect(ld["@type"]).toBe("Service");
      expect(ld.name).toBe("Executive VA");
      expect(ld.provider).toEqual({ "@id": ORGANIZATION_ID });
      expect(ld.availableLanguage).toContain("Spanish");
    });

    it("uses default URL when not provided", () => {
      const ld = serviceJsonLd({ name: "X", description: "Y" });
      expect(ld.url).toBe(`${SITE}/services`);
    });

    it("uses custom URL when provided", () => {
      const ld = serviceJsonLd({
        name: "X",
        description: "Y",
        url: "/services/custom",
      });
      expect(ld.url).toBe("/services/custom");
    });
  });

  // ─── faqJsonLd ──────────────────────────────────────

  describe("faqJsonLd", () => {
    it("builds FAQPage with questions", () => {
      const ld = faqJsonLd([
        { question: "What is a VA?", answer: "A virtual assistant." },
        { question: "Pricing?", answer: "Starting at $X/hr." },
      ]);
      expect(ld["@type"]).toBe("FAQPage");
      expect(ld.mainEntity).toHaveLength(2);
      expect(ld.mainEntity[0]["@type"]).toBe("Question");
      expect(ld.mainEntity[0].acceptedAnswer.text).toContain("virtual assistant");
    });
  });

  // ─── blogPostingJsonLd ──────────────────────────────

  describe("blogPostingJsonLd", () => {
    it("returns BlogPosting with correct URL", () => {
      const ld = blogPostingJsonLd({
        title: "Top 10 VA Tips",
        slug: "top-10-va-tips",
        excerpt: "Best practices for virtual assistants.",
        publishedAt: "2025-01-15",
        tags: ["VA", "productivity"],
      });
      expect(ld["@type"]).toBe("BlogPosting");
      expect(ld.headline).toBe("Top 10 VA Tips");
      expect(ld.url).toBe(`${SITE}/news/top-10-va-tips`);
      expect(ld.keywords).toBe("VA, productivity");
    });

    it("uses publishedAt as dateModified fallback", () => {
      const ld = blogPostingJsonLd({
        title: "T",
        slug: "t",
        excerpt: "X",
        publishedAt: "2025-06-01",
      });
      expect(ld.dateModified).toBe("2025-06-01");
    });

    it("prefers explicit updatedAt over publishedAt for dateModified", () => {
      const ld = blogPostingJsonLd({
        title: "T",
        slug: "t",
        excerpt: "X",
        publishedAt: "2025-06-01",
        updatedAt: "2025-07-01",
      });
      expect(ld.dateModified).toBe("2025-07-01");
    });

    it("omits citation entirely when a post has no sources", () => {
      const ld = blogPostingJsonLd({ title: "T", slug: "t", excerpt: "X", citations: [] });
      expect("citation" in ld).toBe(false);
      expect("citation" in blogPostingJsonLd({ title: "T", slug: "t", excerpt: "X" })).toBe(false);
    });

    it("emits the sources as Schema.org citations", () => {
      const ld = blogPostingJsonLd({
        title: "T",
        slug: "t",
        excerpt: "X",
        citations: [
          { label: "OECD Employment Outlook", url: "https://oecd.org/x" },
          { label: "In-house survey" },
        ],
      });
      expect(ld.citation).toEqual([
        { label: "OECD Employment Outlook", url: "https://oecd.org/x" },
        { label: "In-house survey" },
      ]);
    });

    it("drops entries with no label rather than publishing an empty citation", () => {
      const ld = blogPostingJsonLd({
        title: "T",
        slug: "t",
        excerpt: "X",
        citations: [{ label: "" }, { label: "Valid" }],
      });
      expect(ld.citation).toEqual([{ label: "Valid" }]);
    });
  });

  // ─── webPageJsonLd ──────────────────────────────────

  describe("webPageJsonLd", () => {
    it("returns WebPage with absolute URL", () => {
      const ld = webPageJsonLd({
        name: "Pricing",
        description: "Our plans",
        url: "/services",
      });
      expect(ld["@type"]).toBe("WebPage");
      expect(ld.url).toBe(`${SITE}/services`);
    });

    it("keeps absolute URLs as-is", () => {
      const ld = webPageJsonLd({
        name: "X",
        description: "Y",
        url: "https://creedava.com/custom",
      });
      expect(ld.url).toBe("https://creedava.com/custom");
    });
  });

  // ─── forumPostingJsonLd ─────────────────────────────

  describe("forumPostingJsonLd", () => {
    it("returns DiscussionForumPosting with interaction count", () => {
      const ld = forumPostingJsonLd({
        id: "thread-1",
        title: "Best VA tools",
        author: "Jane",
        datePublished: "2025-03-01",
        text: "What are your favorite tools for virtual assistance?",
        replyCount: 5,
      });
      expect(ld["@type"]).toBe("DiscussionForumPosting");
      expect(ld.url).toBe(`${SITE}/forum/thread-1`);
      expect(ld.author.name).toBe("Jane");
      expect(ld.interactionStatistic.userInteractionCount).toBe(5);
    });

    it("truncates long text to 200 chars", () => {
      const longText = "a".repeat(500);
      const ld = forumPostingJsonLd({
        id: "t",
        title: "T",
        author: "A",
        datePublished: "2025-01-01",
        text: longText,
        replyCount: 0,
      });
      expect(ld.text.length).toBe(200);
    });
  });

  // ─── contactPageJsonLd ──────────────────────────────

  describe("contactPageJsonLd", () => {
    it("returns ContactPage with organization", () => {
      const ld = contactPageJsonLd();
      expect(ld["@type"]).toBe("ContactPage");
      expect(ld.url).toBe(`${SITE}/contact`);
      expect(ld.mainEntity.telephone).toBeTruthy();
      expect(ld.mainEntity.contactPoint.availableLanguage).toContain("English");
    });
  });

  // ─── jsonLdHtml ─────────────────────────────────────

  describe("jsonLdHtml", () => {
    it("escapes sequences that could break out of the script element", () => {
      const html = jsonLdHtml({ title: "</script><img src=x onerror=1>" });
      expect(html).not.toContain("</script");
      expect(html).not.toContain("<img");
      expect(html).toContain("\\u003c/script\\u003e");
    });
  });
});

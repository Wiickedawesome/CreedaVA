import { describe, it, expect } from "vitest";
import { demoteBodyH1, withHeadingAnchors } from "@/lib/utils/blog-content";
import {
  isCuratedThumbnail,
  pickBodyImages,
  pickFeaturedImage,
  thumbnailPromptList,
  thumbnailUrl,
  THUMBNAIL_PHOTOS,
} from "@/lib/constants/blog-images";

describe("demoteBodyH1", () => {
  it("demotes a plain h1 to h2", () => {
    expect(demoteBodyH1("<h1>Title</h1>")).toBe("<h2>Title</h2>");
  });

  it("preserves attributes on the heading", () => {
    const html = '<h1 style="color:#002D72">Title</h1>';
    expect(demoteBodyH1(html)).toBe('<h2 style="color:#002D72">Title</h2>');
  });

  it("demotes every h1 in the fragment", () => {
    const html = "<h1>A</h1><p>x</p><h1>B</h1>";
    expect(demoteBodyH1(html)).toBe("<h2>A</h2><p>x</p><h2>B</h2>");
  });

  it("leaves existing h2/h3 untouched", () => {
    const html = "<h2>A</h2><h3>B</h3>";
    expect(demoteBodyH1(html)).toBe(html);
  });

  it("returns the input unchanged when there is no h1", () => {
    expect(demoteBodyH1("<p>body</p>")).toBe("<p>body</p>");
  });

  it("handles empty input", () => {
    expect(demoteBodyH1("")).toBe("");
  });
});

describe("withHeadingAnchors", () => {
  it("gives each h2 an id and reports it", () => {
    const { html, headings } = withHeadingAnchors("<h2>Why it matters</h2>");
    expect(html).toBe('<h2 id="why-it-matters">Why it matters</h2>');
    expect(headings).toEqual([{ id: "why-it-matters", text: "Why it matters", level: 2 }]);
  });

  it("keeps heading attributes it already had", () => {
    const { html } = withHeadingAnchors('<h3 class="k">Step one</h3>');
    expect(html).toBe('<h3 class="k" id="step-one">Step one</h3>');
  });

  it("respects an id already on the heading", () => {
    const { html, headings } = withHeadingAnchors('<h2 id="custom">Title</h2>');
    expect(html).toBe('<h2 id="custom">Title</h2>');
    expect(headings[0].id).toBe("custom");
  });

  it("suffixes repeated headings instead of colliding", () => {
    const { headings } = withHeadingAnchors("<h2>Tools</h2><h2>Tools</h2><h2>Tools</h2>");
    expect(headings.map((h) => h.id)).toEqual(["tools", "tools-2", "tools-3"]);
  });

  it("uses the text content, not the inline markup, as the label", () => {
    const { headings } = withHeadingAnchors("<h2>Save <strong>hours</strong> a week</h2>");
    expect(headings[0].text).toBe("Save hours a week");
  });

  it("decodes common entities in the label", () => {
    const { headings } = withHeadingAnchors("<h2>Time &amp; money</h2>");
    expect(headings[0].text).toBe("Time & money");
    expect(headings[0].id).toBe("time-money");
  });

  it("folds accents into the id", () => {
    const { headings } = withHeadingAnchors("<h2>Información útil</h2>");
    expect(headings[0].id).toBe("informacion-util");
  });

  it("ignores empty headings", () => {
    const { html, headings } = withHeadingAnchors("<h2>  </h2><h2>Real</h2>");
    expect(headings).toHaveLength(1);
    expect(html).toContain("<h2>  </h2>");
  });

  it("records h3 as level 3 and leaves h4 alone", () => {
    const { html, headings } = withHeadingAnchors("<h3>Sub</h3><h4>Deep</h4>");
    expect(headings).toEqual([{ id: "sub", text: "Sub", level: 3 }]);
    expect(html).toContain("<h4>Deep</h4>");
  });

  it("returns an empty list when there are no headings", () => {
    const { html, headings } = withHeadingAnchors("<p>body</p>");
    expect(headings).toEqual([]);
    expect(html).toBe("<p>body</p>");
  });
});

describe("blog thumbnails", () => {
  it("builds a 16:9 Unsplash URL", () => {
    const url = thumbnailUrl("photo-123");
    expect(url).toContain("images.unsplash.com/photo-123");
    expect(url).toContain("w=1200");
    expect(url).toContain("h=675");
    expect(url).toContain("fit=crop");
  });

  it("only ever returns allow-listed Unsplash URLs", () => {
    const allowed = new Set(THUMBNAIL_PHOTOS.map((p) => thumbnailUrl(p.id)));
    const samples = [
      "virtual assistant growth",
      "customer support chatbot",
      "bilingual team onboarding",
      "",
      "zzzzz no keywords here",
    ];
    for (const sample of samples) {
      expect(allowed.has(pickFeaturedImage(sample))).toBe(true);
    }
  });

  it("matches a topical keyword over the default", () => {
    // Assert the behaviour, not a photo id: the catalogue is curated by hand and
    // ids change when a picture is replaced. Pinning an id made this test fail
    // for a reason that had nothing to do with topical matching.
    const query = "Improving customer support response times";
    const chosen = pickFeaturedImage(query);
    const photo = THUMBNAIL_PHOTOS.find((candidate) => chosen === thumbnailUrl(candidate.id));

    expect(photo).toBeDefined();
    const words = query.toLowerCase();
    expect(photo!.keywords.some((keyword) => words.includes(keyword))).toBe(true);
  });

  it("is deterministic for the same input", () => {
    const text = "analytics dashboard reporting";
    expect(pickFeaturedImage(text)).toBe(pickFeaturedImage(text));
  });

  it("falls back to a default image when nothing matches", () => {
    expect(pickFeaturedImage("qqqq wwww")).toBe(thumbnailUrl(THUMBNAIL_PHOTOS[0]!.id));
  });

  it("never returns a cover another post already used", () => {
    const first = pickFeaturedImage("Improving customer support response times");
    for (let i = 0; i < 20; i++) {
      const next = pickFeaturedImage("Improving customer support response times", [first]);
      expect(next).not.toBe(first);
    }
  });

  it("recognises the same photo at a different size as used", () => {
    const photo = THUMBNAIL_PHOTOS[0]!;
    const resized = `https://images.unsplash.com/${photo.id}?w=800&h=450&fit=crop`;
    expect(pickFeaturedImage(`${photo.keywords[0]}`, [resized])).not.toBe(
      thumbnailUrl(photo.id),
    );
  });

  it("reuses a photo rather than returning nothing when the pool is exhausted", () => {
    const everyPhoto = THUMBNAIL_PHOTOS.map((photo) => thumbnailUrl(photo.id));
    const allowed = new Set(everyPhoto);
    expect(allowed.has(pickFeaturedImage("customer support", everyPhoto))).toBe(true);
  });
});

describe("pickBodyImages", () => {
  it("returns distinct, allow-listed URLs", () => {
    const images = pickBodyImages(4);
    expect(images).toHaveLength(4);
    expect(new Set(images.map((image) => image.url)).size).toBe(4);
  });

  it("skips photos the post already used", () => {
    const used = pickBodyImages(3).map((image) => image.url);
    for (const image of pickBodyImages(3, used)) {
      expect(used).not.toContain(image.url);
    }
  });

  it("returns fewer than asked when the pool runs out", () => {
    const everything = THUMBNAIL_PHOTOS.map((photo) => thumbnailUrl(photo.id));
    expect(pickBodyImages(4, everything)).toEqual([]);
  });

  it("lists every thumbnail for prompts", () => {
    const list = thumbnailPromptList();
    expect(list.split("\n")).toHaveLength(THUMBNAIL_PHOTOS.length);
    for (const photo of THUMBNAIL_PHOTOS) {
      expect(list).toContain(thumbnailUrl(photo.id));
    }
  });

  it("recognises generated covers but not uploads", () => {
    expect(isCuratedThumbnail(thumbnailUrl(THUMBNAIL_PHOTOS[0]!.id))).toBe(true);
    expect(isCuratedThumbnail("https://firebasestorage.googleapis.com/v0/b/x/o/hero.jpg")).toBe(false);
  });
});

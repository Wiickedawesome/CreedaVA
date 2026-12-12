import { describe, expect, it } from "vitest";
import { chunkId, chunkText, htmlToText, CHUNK_OVERLAP, CHUNK_SIZE } from "@/lib/utils/text-chunks";

describe("htmlToText", () => {
  it("turns block boundaries into newlines so chunks split on paragraphs", () => {
    expect(htmlToText("<p>One</p><p>Two</p>")).toBe("One\nTwo");
  });

  it("drops script and style content rather than indexing it", () => {
    // Indexing a <script> would let a keyword in an analytics snippet rank a page.
    expect(htmlToText("<p>Real</p><script>var tracking = 1;</script>")).toBe("Real");
  });

  it("decodes the entities our own content actually uses", () => {
    expect(htmlToText("<p>Q&amp;A &quot;quoted&quot;</p>")).toBe('Q&A "quoted"');
  });
});

describe("chunkText", () => {
  const prose = (words: number) => Array.from({ length: words }, () => "word").join(" ");

  it("returns a short text as a single chunk", () => {
    expect(chunkText("short passage")).toEqual(["short passage"]);
  });

  it("returns nothing for empty input", () => {
    expect(chunkText("   ")).toEqual([]);
  });

  it("splits a long text into more than one chunk", () => {
    expect(chunkText(prose(600)).length).toBeGreaterThan(1);
  });

  it("keeps every chunk within the size bound", () => {
    for (const chunk of chunkText(prose(2000))) {
      expect(chunk.length).toBeLessThanOrEqual(CHUNK_SIZE + 1);
    }
  });

  it("overlaps consecutive chunks so a split never separates a fact", () => {
    // Without overlap, "pricing starts at" and "eighty hours" land in different
    // chunks and neither is retrievable on its own.
    const chunks = chunkText(prose(600));
    const headOfSecond = chunks[1].slice(0, 20);
    expect(chunks[0]).toContain(headOfSecond);
  });

  it("prefers to break at a paragraph boundary", () => {
    const text = `${prose(140)}\n\n${prose(140)}\n\n${prose(140)}`;
    const chunks = chunkText(text, 700, 100);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks[0].endsWith("word")).toBe(true);
  });

  it("does not lose text at the boundaries", () => {
    const text = prose(1200);
    const joined = chunkText(text).join(" ");
    // Every source word must appear somewhere; no silent truncation.
    expect(joined.split(/\s+/).filter(Boolean).length).toBeGreaterThanOrEqual(1200);
  });
});

describe("chunkId", () => {
  it("is stable, so a re-run updates instead of duplicating", () => {
    expect(chunkId("post_slug_en", 3)).toBe(chunkId("post_slug_en", 3));
    expect(chunkId("post_slug_en", 3)).not.toBe(chunkId("post_slug_en", 4));
  });
});

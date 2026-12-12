import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CHUNK_OVERLAP, CHUNK_SIZE, chunkId, chunkText, htmlToText } from "../src/seo/text-chunks";

/**
 * The pragmatic half of the app/functions split.
 *
 * `functions/` cannot import from `lib/`, so `src/seo/text-chunks.ts` is a copy.
 * A copy that drifts is worse than no copy at all: the trigger derives chunk ids
 * from these boundaries, so a changed constant makes re-embedded posts produce
 * different ids than the backfill — the corpus fills with orphans that are never
 * cited, and nothing errors.
 *
 * This reads the app file and compares the values that define a boundary. It is
 * a text comparison because a module import across the two tsconfigs is not
 * possible here.
 */

const APP_SOURCE = readFileSync(
  join(__dirname, "..", "..", "lib", "utils", "text-chunks.ts"),
  "utf8",
);

/** Pull `export const NAME = <number>;` out of a source file. */
function numericConstant(source: string, name: string): number | null {
  const match = source.match(new RegExp(`export const ${name}\\s*=\\s*(\\d+)`));
  return match ? Number(match[1]) : null;
}

describe("text-chunks parity with the app", () => {
  it("uses the same chunk size", () => {
    expect(numericConstant(APP_SOURCE, "CHUNK_SIZE")).toBe(CHUNK_SIZE);
  });

  it("uses the same overlap", () => {
    expect(numericConstant(APP_SOURCE, "CHUNK_OVERLAP")).toBe(CHUNK_OVERLAP);
  });

  it("exports the same helpers", () => {
    // Both sides must expose the same surface, or a caller written against one
    // will not compile against the other after a copy-paste.
    for (const name of ["htmlToText", "chunkText", "chunkId"]) {
      expect(APP_SOURCE).toContain(`export function ${name}`);
    }
    expect(typeof htmlToText).toBe("function");
    expect(typeof chunkText).toBe("function");
    expect(typeof chunkId).toBe("function");
  });

  it("builds chunk ids the same way, because they are document ids", () => {
    // If the app and the trigger disagree, a re-embed writes a NEW document
    // instead of updating the old one and the stale text stays retrievable.
    expect(chunkId("post_slug_en", 3)).toBe("post_slug_en__3");
  });
});

describe("htmlToText", () => {
  it("turns block boundaries into newlines", () => {
    expect(htmlToText("<p>One</p><p>Two</p>")).toBe("One\nTwo");
  });

  it("drops script and style content", () => {
    expect(htmlToText("<p>Real</p><script>var tracked = 1;</script>")).toBe("Real");
  });

  it("decodes the entities our content uses", () => {
    expect(htmlToText("<p>Q&amp;A &quot;quoted&quot;</p>")).toBe('Q&A "quoted"');
  });
});

describe("chunkText", () => {
  const prose = (words: number) => Array.from({ length: words }, () => "word").join(" ");

  it("returns short text whole", () => {
    expect(chunkText("short passage")).toEqual(["short passage"]);
  });

  it("returns nothing for empty input", () => {
    expect(chunkText("   ")).toEqual([]);
  });

  it("bounds every chunk", () => {
    for (const chunk of chunkText(prose(2000))) {
      expect(chunk.length).toBeLessThanOrEqual(CHUNK_SIZE + 1);
    }
  });

  it("overlaps consecutive chunks", () => {
    const chunks = chunkText(prose(600));
    expect(chunks[0]).toContain(chunks[1].slice(0, 20));
  });

  it("does not lose text", () => {
    const total = chunkText(prose(1200))
      .join(" ")
      .split(/\s+/)
      .filter(Boolean).length;
    expect(total).toBeGreaterThanOrEqual(1200);
  });
});

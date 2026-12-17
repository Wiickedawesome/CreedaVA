import { describe, it, expect } from "vitest";
import {
  FORMATS,
  FORMAT_IDS,
  creativeFilename,
  isFormat,
} from "@/lib/brand/creative";

describe("guards", () => {
  it("accepts only known format ids", () => {
    for (const id of FORMAT_IDS) expect(isFormat(id)).toBe(true);
    expect(isFormat("square")).toBe(false);
    expect(isFormat("")).toBe(false);
    expect(isFormat("FEED")).toBe(false);
  });

  it("does not accept inherited object keys", () => {
    for (const key of ["constructor", "toString", "hasOwnProperty"]) {
      expect(isFormat(key)).toBe(false);
    }
  });
});

describe("formats", () => {
  it("gives every format a canvas", () => {
    for (const id of FORMAT_IDS) {
      const spec = FORMATS[id];
      expect(spec.width).toBeGreaterThan(0);
      expect(spec.height).toBeGreaterThan(0);
    }
  });

  it("matches each ratio to its canvas", () => {
    expect(FORMATS.feed.width).toBe(FORMATS.feed.height);
    expect(FORMATS.portrait.height).toBeGreaterThan(FORMATS.portrait.width);
    expect(FORMATS.story.height).toBeGreaterThan(FORMATS.story.width);
    expect(FORMATS.landscape.width).toBeGreaterThan(FORMATS.landscape.height);
  });
});

describe("creativeFilename", () => {
  it("names the export after the size", () => {
    expect(creativeFilename("story")).toBe("creedava-story-1080x1920-1.png");
  });

  it("numbers a batch from one", () => {
    expect(creativeFilename("feed", 2)).toBe("creedava-feed-1080x1080-3.png");
  });
});

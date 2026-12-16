import { afterEach, describe, expect, it } from "vitest";
import { formatPostDate } from "@/lib/utils/blog-date";

const originalTz = process.env.TZ;

afterEach(() => {
  process.env.TZ = originalTz;
});

describe("formatPostDate", () => {
  it("formats in UTC regardless of the browser timezone", () => {
    // 2026-11-30T03:33Z is still November 29 in New York. The server renders
    // UTC, so the client must too or hydration fails with React #418.
    process.env.TZ = "America/New_York";
    expect(formatPostDate("2026-11-30T03:33:48.274Z", "en")).toBe("November 30, 2026");
  });

  it("returns an empty string when the post has no date", () => {
    expect(formatPostDate(undefined, "en")).toBe("");
  });
});

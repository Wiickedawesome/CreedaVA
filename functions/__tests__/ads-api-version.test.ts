import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Google retires Ads API versions on a schedule, and a retired version answers
 * HTTP 404 with an HTML error page rather than a useful JSON message.
 *
 * Measured 2026-12-12: the code called `v19` in four places, and every one of
 * them was dead — v17, v18 and v19 all 404, while v22–v27 answer 401 (alive,
 * unauthenticated). Volume lookup could never have worked, whatever the
 * credentials said, and the failure surfaced as "ads credentials are incomplete"
 * because the catch-all swallowed it.
 *
 * This asserts only that the version is a single named constant in one place, so
 * the next bump is one edit and cannot be missed in a sibling file.
 */

const ROOT = join(__dirname, "..");
const FILES = [
  "src/ads.ts",
  "src/test-integration.ts",
  "src/scheduled-sync.ts",
  "src/seo/keyword-volume.ts",
];

/** v22 was the oldest version still answering when this was measured. */
const OLDEST_LIVE = 22;

/**
 * Every Ads API version a file would actually call.
 *
 * A file may inline the version or name it as a constant and interpolate it, so
 * both shapes are resolved — asserting only on literals would pass vacuously on
 * whichever file used a constant, which is exactly how this guard failed its
 * first run.
 */
function versionsIn(source: string, file: string): number[] {
  const literals = [...source.matchAll(/googleads\.googleapis\.com\/(v\d+)/g)].map(
    (match) => Number(match[1].slice(1)),
  );
  const interpolated = /googleads\.googleapis\.com\/\$\{([A-Z_][A-Z0-9_]*)\}/.exec(source);
  if (!interpolated) return literals;

  const name = interpolated[1];
  const declared = new RegExp(`const ${name}\\s*=\\s*"v(\\d+)"`).exec(source);
  if (!declared) {
    throw new Error(`${file} interpolates ${name} but does not declare it as "vNN"`);
  }
  return [...literals, Number(declared[1])];
}

describe("Google Ads API version", () => {
  it.each(FILES)("%s calls a live version", (file) => {
    const versions = versionsIn(readFileSync(join(ROOT, file), "utf8"), file);
    expect(versions.length).toBeGreaterThan(0);
    for (const version of versions) {
      expect(version).toBeGreaterThanOrEqual(OLDEST_LIVE);
    }
  });

  it("does not pin a version Google has retired", () => {
    for (const file of FILES) {
      const source = readFileSync(join(ROOT, file), "utf8");
      expect(source).not.toMatch(/googleads\.googleapis\.com\/v1[789]\b/);
    }
  });
});

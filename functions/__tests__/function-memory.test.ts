import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CONFIG } from "../src/config";

/**
 * Guards against reintroducing the outage measured on 2026-12-13/14.
 *
 * Every deployed function was dying with
 * `Memory limit of 256 MiB exceeded with 256-264 MiB used`, because the runtime
 * floor — `firebase-admin` 13 + `firebase-functions` 7 + `nodemailer` 10 loaded
 * at module scope — is already above 256 MiB. No handler code ran, so
 * `onEmailCreatedQueued` never delivered a booking notification and ten emails
 * sat stranded in Firestore, the oldest from 2026-02-25.
 *
 * A number in an options object is easy to copy back in from an old snippet, so
 * this asserts on the source rather than trusting review.
 */

const SOURCE_ROOT = join(__dirname, "..", "src");

/** 512 is the smallest tier measured to clear the floor. */
const MINIMUM_MEBIBYTES = 512;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return entry.endsWith(".ts") ? [full] : [];
  });
}

/** Parses `"512MiB"`, `"1GiB"` and friends into mebibytes. */
function toMebibytes(value: string): number {
  const match = /^(\d+)(MiB|GiB)$/.exec(value.trim());
  if (!match) throw new Error(`Unrecognised memory value: ${value}`);
  const amount = Number(match[1]);
  return match[2] === "GiB" ? amount * 1024 : amount;
}

describe("function memory floor", () => {
  it("keeps the shared default above the runtime floor", () => {
    expect(toMebibytes(CONFIG.DEFAULT_MEMORY)).toBeGreaterThanOrEqual(MINIMUM_MEBIBYTES);
  });

  it("declares no literal memory value below the floor", () => {
    const offenders: string[] = [];

    for (const file of sourceFiles(SOURCE_ROOT)) {
      const source = readFileSync(file, "utf8");
      for (const [, literal] of source.matchAll(/memory:\s*"([^"]+)"/g)) {
        if (toMebibytes(literal) < MINIMUM_MEBIBYTES) {
          offenders.push(`${file}: ${literal}`);
        }
      }
    }

    expect(offenders).toEqual([]);
  });

  // An omitted `memory` inherits the platform default, which is what caused the
  // outage. `setGlobalOptions` in index.ts is what makes omission safe, so its
  // presence is load-bearing rather than stylistic.
  it("sets a global option so an omitted memory cannot fall back to 256MiB", () => {
    const index = readFileSync(join(SOURCE_ROOT, "index.ts"), "utf8");
    expect(index).toContain("setGlobalOptions({ memory: CONFIG.DEFAULT_MEMORY })");
  });
});

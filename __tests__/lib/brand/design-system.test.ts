import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CANVAS_DESIGN_RULES, PALETTE } from "@/lib/brand/design-system";

describe("canvas design system", () => {
  it("keeps every palette colour identical to the --mk-* tokens", () => {
    const css = fs.readFileSync(
      path.join(process.cwd(), "app", "globals.css"),
      "utf8",
    );
    const tokens = new Map<string, string>();
    for (const match of css.matchAll(/--mk-([a-z-]+):\s*(#[0-9a-fA-F]{3,8})/g)) {
      tokens.set(match[1], match[2].toLowerCase());
    }

    for (const [key, value] of Object.entries(PALETTE)) {
      const token = key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
      expect(tokens.get(token), token).toBe(value.toLowerCase());
    }
  });

  it("tells the designer the house rules", () => {
    expect(CANVAS_DESIGN_RULES).toContain("CREEDAVA DESIGN SKILL");
    expect(CANVAS_DESIGN_RULES).toContain("fontFamily");
    expect(CANVAS_DESIGN_RULES).toContain("logo");
    expect(CANVAS_DESIGN_RULES).toContain("Poppins");
  });
});

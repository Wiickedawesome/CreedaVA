import { describe, expect, it, vi } from "vitest";
import { INDUSTRIES, PRICING_PATH, SECTOR_PAGES, SERVICE_ANCHORS } from "@/lib/constants/services";
import en from "@/lib/i18n/en";
import es from "@/lib/i18n/es";

describe("service anchors", () => {
  it("has a label for every anchor in both locales", () => {
    expect(en.footer.serviceLinks).toHaveLength(SERVICE_ANCHORS.length);
    expect(es.footer.serviceLinks).toHaveLength(SERVICE_ANCHORS.length);
  });

  it("keeps anchors unique so deep links resolve to one section", () => {
    expect(new Set(SERVICE_ANCHORS).size).toBe(SERVICE_ANCHORS.length);
  });

  // /services pairs categories with anchors by index, and the booking form
  // mirrors the categories — a count mismatch silently drops a section id.
  it("keeps each locale's category list aligned with the anchors", () => {
    expect(en.services.categories).toHaveLength(SERVICE_ANCHORS.length);
    expect(es.services.categories).toHaveLength(SERVICE_ANCHORS.length);
  });

  it("gives every package a unique anchor id", () => {
    for (const locale of [en, es]) {
      const ids = locale.services.packages.items.map((item) => item.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  // Packages moved off /services onto their own route, so no service anchor may
  // collide with it and the pricing path must not be a fragment.
  it("keeps the pricing route separate from the service anchors", () => {
    expect(PRICING_PATH).toBe("/pricing");
    expect(SERVICE_ANCHORS.some((anchor) => PRICING_PATH.includes(anchor))).toBe(false);
  });
});

describe("industries", () => {
  // The industry cards deep-link into the service grid by anchor id, so an
  // anchor that is not in SERVICE_ANCHORS is a dead link with no compile error
  // to catch it.
  it("links only to anchors that exist in the grid", () => {
    const known = new Set<string>(SERVICE_ANCHORS);

    for (const industry of INDUSTRIES) {
      expect(industry.anchors.length).toBeGreaterThan(0);
      for (const anchor of industry.anchors) {
        expect(known.has(anchor)).toBe(true);
      }
    }
  });

  // The card renders `copy.industries[index]` by position, so a count mismatch
  // silently drops a card or renders one with no copy.
  it("has a copy entry for every industry in both locales", () => {
    expect(en.services.industries).toHaveLength(INDUSTRIES.length);
    expect(es.services.industries).toHaveLength(INDUSTRIES.length);
  });

  // Every service must be reachable from the industries band. Adding a service to
  // SERVICE_ANCHORS without giving it a sector silently hides it from the band
  // while its card still renders below — the reader sees 13 services in the grid
  // and 12 accounted for above, with no error to explain the gap.
  it("covers every service with at least one sector", () => {
    const covered = new Set(INDUSTRIES.flatMap((industry) => [...industry.anchors]));
    const uncovered = SERVICE_ANCHORS.filter((anchor) => !covered.has(anchor));

    expect(uncovered).toEqual([]);
  });

  it("keeps industry ids unique so React keys stay stable", () => {
    const ids = INDUSTRIES.map((industry) => industry.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("sector pages", () => {
  // A sector page only earns its keep if it is crawlable. Adding an entry to
  // SECTOR_PAGES wires the /services card and the heading link automatically,
  // but the sitemap is a separate list — forgetting it ships a page that is
  // linked internally yet never advertised, which is exactly how the two blog
  // posts ended up with zero impressions.
  //
  // The Admin SDK is mocked to "unavailable" so `sitemap()` takes its static-only
  // branch. Without the mock the function attempts real Firestore reads, which
  // hang until the test timeout — and the dynamic half is not what this asserts.
  it("advertises every sector page in the sitemap", async () => {
    vi.resetModules();
    vi.doMock("@/lib/firebase-admin", () => ({
      __esModule: true,
      canUseAdminDb: false,
      adminDb: {},
    }));

    const { default: sitemap } = await import("@/app/sitemap");
    const entries = await sitemap();
    const urls = new Set(entries.map((entry) => entry.url));

    for (const path of Object.values(SECTOR_PAGES)) {
      expect(urls.has(`https://creedava.com${path}`)).toBe(true);
    }

    vi.doUnmock("@/lib/firebase-admin");
    vi.resetModules();
  });

  // The map is keyed by IndustryId, so a renamed or removed sector would leave a
  // dead key behind and a card that links nowhere.
  it("keys every sector page to a sector that exists", () => {
    const ids = new Set<string>(INDUSTRIES.map((industry) => industry.id));

    for (const id of Object.keys(SECTOR_PAGES)) {
      expect(ids.has(id)).toBe(true);
    }
  });

  it("uses absolute paths so a link can never resolve relative to a sector page", () => {
    for (const path of Object.values(SECTOR_PAGES)) {
      expect(path.startsWith("/")).toBe(true);
    }
  });
});

describe("sector pages — copy", () => {
  // The card row is driven by `services.sectorGuideLabel`, and a missing key in
  // one locale renders an empty link with only an arrow — invisible to a reader
  // but obviously broken to a screen reader.
  it("labels the sector-guide row in both locales", () => {
    expect(en.services.sectorGuideLabel.length).toBeGreaterThan(0);
    expect(es.services.sectorGuideLabel.length).toBeGreaterThan(0);
  });

  // `realEstate` is a whole page of copy. A key present in English but missing in
  // Spanish type-checks (the dictionaries are independent) and renders blank, so
  // the shapes are compared directly.
  it("keeps the real-estate page fully translated", () => {
    const shape = (copy: unknown): string[] => {
      const out: string[] = [];
      const walk = (value: unknown, path: string) => {
        if (Array.isArray(value)) {
          value.forEach((item, index) => walk(item, `${path}[${index}]`));
        } else if (value && typeof value === "object") {
          for (const [key, child] of Object.entries(value)) walk(child, `${path}.${key}`);
        } else {
          out.push(path);
        }
      };
      walk(copy, "realEstate");
      return out.sort();
    };

    expect(shape(es.realEstate)).toEqual(shape(en.realEstate));
  });
});

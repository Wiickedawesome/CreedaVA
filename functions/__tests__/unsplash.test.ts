import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  pickUnusedPhotos,
  searchUnsplashPhotos,
  trackUnsplashDownloads,
  unsplashCdnUrl,
  unsplashPhotoId,
} from "../src/seo/unsplash";

/** Minimal shape the Unsplash search returns. */
const result = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  urls: { raw: `https://images.unsplash.com/${id}?ixid=abc` },
  links: { download_location: `https://api.unsplash.com/photos/${id}/download` },
  user: { name: "A Photographer", username: "aphoto", links: { html: "https://unsplash.com/@aphoto" } },
  ...extra,
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the CDN contract the Next app already relies on", () => {
  /**
   * `lib/server/unsplash.ts` is the admin editor's copy. The two files cannot
   * import each other (separate TS projects), so the shapes are pinned here: a
   * body image written by the agent must render exactly like a cover written by
   * the admin.
   */
  test("matches the app's size, filter and premium rules", () => {
    const appSource = readFileSync(join(__dirname, "../../lib/server/unsplash.ts"), "utf8");

    expect(appSource).toContain("THUMBNAIL_WIDTH = 1200");
    expect(appSource).toContain("THUMBNAIL_HEIGHT = 675");
    expect(appSource).toContain('content_filter: "high"');
    expect(appSource).toContain("filter((photo) => !photo.premium)");

    expect(unsplashCdnUrl("photo-1")).toBe(
      "https://images.unsplash.com/photo-1?w=1200&h=675&fit=crop&auto=format&q=80",
    );
  });

  test("reads the photo id from any size of the same CDN URL", () => {
    expect(unsplashPhotoId("https://images.unsplash.com/photo-9?w=800&h=450")).toBe("photo-9");
    expect(unsplashPhotoId("https://plus.unsplash.com/photo-9")).toBeNull();
    expect(unsplashPhotoId("not-a-url")).toBeNull();
  });
});

describe("pickUnusedPhotos", () => {
  test("skips used photos and premium results", () => {
    const picked = pickUnusedPhotos(
      [result("used"), result("premium", { premium: true }), result("fresh"), result("later")],
      ["used"],
      2,
    );

    expect(picked.map((photo) => photo.photoId)).toEqual(["fresh", "later"]);
  });

  test("never returns the same id twice", () => {
    const picked = pickUnusedPhotos([result("a"), result("a"), result("b")], [], 3);
    expect(picked.map((photo) => photo.photoId)).toEqual(["a", "b"]);
  });

  test("carries the credit and download endpoint each photo needs", () => {
    const [photo] = pickUnusedPhotos([result("a")], [], 1);
    expect(photo?.credit.name).toBe("A Photographer");
    expect(photo?.credit.url).toContain("utm_source=creedava");
    expect(photo?.downloadLocation).toBe("https://api.unsplash.com/photos/a/download");
  });

  test("returns nothing when the count is zero", () => {
    expect(pickUnusedPhotos([result("a")], [], 0)).toEqual([]);
  });
});

describe("searchUnsplashPhotos", () => {
  test("returns nothing without a key rather than calling the API", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    expect(await searchUnsplashPhotos("virtual assistants", { apiKey: "", count: 6 })).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  test("returns nothing when the query is blank", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    expect(await searchUnsplashPhotos("   ", { apiKey: "key", count: 6 })).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  test("sends the landscape, high-content-filter search the app sends", async () => {
    const fetchSpy = vi.fn(async () => ({
      ok: true,
      json: async () => ({ results: [result("a"), result("b")] }),
    }));
    vi.stubGlobal("fetch", fetchSpy);

    const photos = await searchUnsplashPhotos("bilingual assistants", {
      apiKey: "key",
      usedPhotoIds: ["b"],
      count: 4,
    });

    expect(photos.map((photo) => photo.photoId)).toEqual(["a"]);
    const url = String(fetchSpy.mock.calls[0]?.[0]);
    expect(url).toContain("query=bilingual+assistants");
    expect(url).toContain("orientation=landscape");
    expect(url).toContain("content_filter=high");
    expect(url).toContain("per_page=");
  });

  test("fails soft so a draft is never lost to a search error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 403, statusText: "Forbidden" })));
    expect(await searchUnsplashPhotos("topic", { apiKey: "key", count: 6 })).toEqual([]);

    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("network"))));
    expect(await searchUnsplashPhotos("topic", { apiKey: "key", count: 6 })).toEqual([]);
  });
});

describe("trackUnsplashDownloads", () => {
  test("never throws when a tracking call fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("offline"))));
    const photos = pickUnusedPhotos([result("a")], [], 1);

    await expect(trackUnsplashDownloads(photos, "key")).resolves.toBeUndefined();
  });

  test("skips photos with no download endpoint", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    await trackUnsplashDownloads([{ url: "u", photoId: "a", credit: { name: "n", url: "c" } }], "key");
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

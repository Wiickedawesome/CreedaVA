import { describe, it, expect } from "vitest";
import { chooseUnusedPhoto, unsplashPhotoId } from "@/lib/server/unsplash";

describe("unsplashPhotoId", () => {
  it("reads the photo id from a CDN URL", () => {
    expect(
      unsplashPhotoId("https://images.unsplash.com/photo-1498050108023-c5249f4df085?w=1200"),
    ).toBe("photo-1498050108023-c5249f4df085");
  });

  it("ignores photos stored elsewhere", () => {
    expect(
      unsplashPhotoId("https://firebasestorage.googleapis.com/v0/b/x/o/hero.jpg"),
    ).toBeNull();
    expect(unsplashPhotoId("not a url")).toBeNull();
  });
});

describe("chooseUnusedPhoto", () => {
  const results = [{ id: "a" }, { id: "b" }, { id: "c" }];

  it("prefers the first result the blog has not used", () => {
    expect(chooseUnusedPhoto(results, ["a"])?.id).toBe("b");
  });

  it("keeps the best match when nothing is used", () => {
    expect(chooseUnusedPhoto(results, [])?.id).toBe("a");
  });

  it("picks the least-used photo when every result is taken", () => {
    expect(chooseUnusedPhoto(results, ["a", "a", "c"])?.id).toBe("b");
  });

  it("returns null when the search had no results", () => {
    expect(chooseUnusedPhoto([], ["a"])).toBeNull();
  });
});

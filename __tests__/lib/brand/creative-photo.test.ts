// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const findPhoto = vi.fn();

vi.mock("@/lib/server/unsplash", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/server/unsplash")>();
  return { ...actual, findPhoto: (...args: unknown[]) => findPhoto(...args) };
});

import { resolveDesignPhotos } from "@/lib/brand/creative-photo";
import type { CreativeDesign, DesignImage } from "@/lib/brand/creative-design";

const PHOTO = {
  url: "https://images.unsplash.com/photo-123?w=1200&h=800&fit=crop&auto=format&q=80&fm=jpg",
  photoId: "photo-123",
  credit: { name: "A Photographer", url: "https://unsplash.com/@aphoto?utm_source=creedava" },
};

function image(overrides: Partial<DesignImage> = {}): DesignImage {
  return {
    type: "image",
    x: 72,
    y: 560,
    width: 936,
    height: 540,
    query: "office desk",
    radius: 24,
    rotation: 0,
    opacity: 1,
    ...overrides,
  };
}

function design(elements: CreativeDesign["elements"]): CreativeDesign {
  return { background: { type: "solid", color: "#f7f7f2" }, elements };
}

function jpegResponse(bytes = 2000) {
  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: { "content-type": "image/jpeg" },
  });
}

describe("resolveDesignPhotos", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", vi.fn(async () => jpegResponse()));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("searches by query, fetches the photo and keeps the credit on the design", async () => {
    findPhoto.mockResolvedValue(PHOTO);

    const source = design([image()]);
    const { renderDesign, credits } = await resolveDesignPhotos(source);

    expect(findPhoto).toHaveBeenCalledWith(
      "office desk",
      expect.objectContaining({ width: expect.any(Number), height: expect.any(Number) }),
      [],
    );

    const rendered = renderDesign.elements[0];
    expect(rendered.type).toBe("image");
    if (rendered.type !== "image") return;
    expect(rendered.src).toMatch(/^data:image\/jpeg;base64,/);

    const kept = source.elements[0];
    if (kept.type !== "image") throw new Error("expected image");
    expect(kept.src).toBe(PHOTO.url);
    expect(kept.credit).toEqual(PHOTO.credit);
    expect(credits).toEqual([PHOTO.credit]);
  });

  it("drops the photo — not the design — when the search finds nothing", async () => {
    findPhoto.mockResolvedValue(null);

    const source = design([
      image(),
      {
        type: "text",
        x: 72,
        y: 96,
        width: 936,
        text: "Still here",
        fontFamily: "Poppins",
        fontSize: 64,
        bold: true,
        italic: false,
        fill: "#0b2135",
        align: "left",
        lineHeight: 1.1,
        letterSpacing: 0,
        rotation: 0,
        opacity: 1,
      },
    ]);
    const { renderDesign, credits } = await resolveDesignPhotos(source);

    expect(renderDesign.elements).toHaveLength(1);
    expect(renderDesign.elements[0].type).toBe("text");
    expect(credits).toEqual([]);
  });

  it("drops the photo when the image fetch fails", async () => {
    findPhoto.mockResolvedValue(PHOTO);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 500 })));

    const { renderDesign, credits } = await resolveDesignPhotos(design([image()]));
    expect(renderDesign.elements).toHaveLength(0);
    expect(credits).toEqual([]);
  });

  it("reuses the stored Unsplash URL on a refinement without searching again", async () => {
    const source = design([
      image({
        src: "https://images.unsplash.com/photo-777?w=800",
        credit: { name: "Same Photographer", url: "https://unsplash.com/@same?utm_source=creedava" },
      }),
    ]);

    const { renderDesign, credits } = await resolveDesignPhotos(source);
    expect(findPhoto).not.toHaveBeenCalled();
    const rendered = renderDesign.elements[0];
    expect(rendered.type).toBe("image");
    if (rendered.type !== "image") return;
    expect(rendered.src).toMatch(/^data:image\/jpeg;base64,/);
    expect(credits[0].name).toBe("Same Photographer");
  });

  it("passes photos already used in memory so the search skips them", async () => {
    findPhoto.mockResolvedValue(PHOTO);
    const used = ["https://images.unsplash.com/photo-old?w=1200"];
    await resolveDesignPhotos(design([image()]), used);
    expect(findPhoto.mock.calls[0][2]).toEqual(used);
  });
});

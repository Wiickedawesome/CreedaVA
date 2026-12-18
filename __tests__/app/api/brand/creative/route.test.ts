import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

const mockGetAdminUid = vi.fn();
const mockLimit = vi.fn();
const mockBuildCreative = vi.fn();
const mockReadMemory = vi.fn();
const mockRemember = vi.fn();

vi.mock("@/lib/firebase/admin-session", () => ({
  getAdminUidFromSession: () => mockGetAdminUid(),
}));

vi.mock("@/app/api/ai/rate-limit", () => ({
  checkImageGenerationLimit: (uid: string) => mockLimit(uid),
}));

vi.mock("@/lib/brand/creative-pipeline", () => ({
  buildCreative: (...args: unknown[]) => mockBuildCreative(...args),
}));

vi.mock("@/lib/brand/creative-memory", () => ({
  readDesignMemory: (...args: unknown[]) => mockReadMemory(...args),
  rememberDesign: (...args: unknown[]) => mockRemember(...args),
}));

import { POST } from "@/app/api/brand/creative/route";

function post(body: unknown) {
  return new NextRequest("https://creedava.com/api/brand/creative", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const BRIEF =
  "Bilingual 24/7 virtual receptionists for small law firms, answering in under ten seconds.";

const MEMORY = { approved: [], rejected: [], recent: [] };

const PLAN = {
  composition: "left-aligned headline on brand-deep",
  caption: "A caption.",
  hashtags: ["virtualassistant"],
};

const RENDERED = {
  ok: true as const,
  creative: {
    plan: PLAN,
    design: { background: { type: "solid", color: "#06211d" }, elements: [] },
    image: {
      dataUrl: "data:image/png;base64,abc",
      width: 1080,
      height: 1080,
      filename: "creedava-feed-1080x1080-1.png",
    },
  },
};

describe("POST /api/brand/creative", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.GEMINI_API_KEY = "test-key";
    mockGetAdminUid.mockResolvedValue("uid-1");
    mockLimit.mockResolvedValue({ allowed: true, remaining: 9 });
    mockReadMemory.mockResolvedValue(MEMORY);
    mockBuildCreative.mockResolvedValue(RENDERED);
    mockRemember.mockResolvedValue("doc-1");
  });

  afterEach(() => {
    delete process.env.GEMINI_API_KEY;
  });

  it("rejects a request with no session", async () => {
    mockGetAdminUid.mockResolvedValue(null);
    const res = await POST(post({ brief: BRIEF, format: "feed" }));
    expect(res.status).toBe(401);
    expect(mockBuildCreative).not.toHaveBeenCalled();
  });

  it("rejects a request over the hourly image budget", async () => {
    mockLimit.mockResolvedValue({ allowed: false, remaining: 0 });
    const res = await POST(post({ brief: BRIEF, format: "feed" }));
    expect(res.status).toBe(429);
    expect(mockBuildCreative).not.toHaveBeenCalled();
  });

  it("rejects a malformed body", async () => {
    const res = await POST(post("not json"));
    expect(res.status).toBe(400);
  });

  it("rejects a brief that is too short", async () => {
    const res = await POST(post({ brief: "hi", format: "feed" }));
    expect(res.status).toBe(400);
  });

  it("rejects a brief past the limit", async () => {
    const res = await POST(post({ brief: "x".repeat(5000), format: "feed" }));
    expect(res.status).toBe(400);
  });

  it("rejects an unknown format", async () => {
    const res = await POST(post({ brief: BRIEF, format: "square" }));
    expect(res.status).toBe(400);
  });

  it("reports a missing API key rather than calling the model", async () => {
    delete process.env.GEMINI_API_KEY;
    const res = await POST(post({ brief: BRIEF, format: "feed" }));
    expect(res.status).toBe(503);
    expect(mockBuildCreative).not.toHaveBeenCalled();
  });

  it("passes the brief, size and memory to the pipeline", async () => {
    await POST(post({ brief: `   ${BRIEF}   `, format: "story" }));
    expect(mockReadMemory).toHaveBeenCalledWith("story");
    expect(mockBuildCreative).toHaveBeenCalledWith(
      expect.anything(),
      BRIEF,
      "story",
      MEMORY,
    );
  });

  it("remembers the design and returns its id with the plan and image", async () => {
    const res = await POST(post({ brief: BRIEF, format: "feed" }));
    expect(res.status).toBe(200);
    expect(mockRemember).toHaveBeenCalledWith({
      format: "feed",
      brief: BRIEF,
      plan: PLAN,
      design: RENDERED.creative.design,
    });
    const body = (await res.json()) as {
      id: string;
      plan: typeof PLAN;
      image: { dataUrl: string };
    };
    expect(body.id).toBe("doc-1");
    expect(body.plan.composition).toBe(PLAN.composition);
    expect(body.image.dataUrl).toBe("data:image/png;base64,abc");
  });

  it("maps a planning failure to a 502", async () => {
    mockBuildCreative.mockResolvedValue({ ok: false, reason: "planning-failed" });
    const res = await POST(post({ brief: BRIEF, format: "feed" }));
    expect(res.status).toBe(502);
    const body = (await res.json()) as { error: string };
    expect(body.error).toMatch(/design the post/i);
  });

  it("maps a malformed design to a 502", async () => {
    mockBuildCreative.mockResolvedValue({ ok: false, reason: "malformed" });
    const res = await POST(post({ brief: BRIEF, format: "feed" }));
    expect(res.status).toBe(502);
  });

  it("keeps the words when only the render failed", async () => {
    mockBuildCreative.mockResolvedValue({
      ok: false,
      reason: "render-failed",
      plan: PLAN,
    });
    const res = await POST(post({ brief: BRIEF, format: "feed" }));
    expect(res.status).toBe(502);
    const body = (await res.json()) as { plan?: unknown };
    expect(body.plan).toBeDefined();
  });
});

import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const mockGetAdminUid = vi.fn();
const mockSetVerdict = vi.fn();

vi.mock("@/lib/firebase/admin-session", () => ({
  getAdminUidFromSession: () => mockGetAdminUid(),
}));

vi.mock("@/lib/brand/creative-memory", () => ({
  setDesignVerdict: (...args: unknown[]) => mockSetVerdict(...args),
}));

import { POST } from "@/app/api/brand/creative/feedback/route";

function post(body: unknown) {
  return new NextRequest("https://creedava.com/api/brand/creative/feedback", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("POST /api/brand/creative/feedback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAdminUid.mockResolvedValue("uid-1");
    mockSetVerdict.mockResolvedValue(true);
  });

  it("rejects a request with no session", async () => {
    mockGetAdminUid.mockResolvedValue(null);
    const res = await POST(
      post({ format: "feed", id: "doc-1", verdict: "approved" }),
    );
    expect(res.status).toBe(401);
    expect(mockSetVerdict).not.toHaveBeenCalled();
  });

  it("rejects a malformed body", async () => {
    const res = await POST(post("not json"));
    expect(res.status).toBe(400);
  });

  it("rejects an unknown format", async () => {
    const res = await POST(
      post({ format: "square", id: "doc-1", verdict: "approved" }),
    );
    expect(res.status).toBe(400);
  });

  it("rejects an unknown id", async () => {
    const res = await POST(
      post({ format: "feed", id: "a/b", verdict: "approved" }),
    );
    expect(res.status).toBe(400);
  });

  it("rejects a verdict other than approved or rejected", async () => {
    const res = await POST(
      post({ format: "feed", id: "doc-1", verdict: "meh" }),
    );
    expect(res.status).toBe(400);
  });

  it("saves the vote", async () => {
    const res = await POST(
      post({ format: "feed", id: "doc-1", verdict: "rejected" }),
    );
    expect(res.status).toBe(200);
    expect(mockSetVerdict).toHaveBeenCalledWith("feed", "doc-1", "rejected");
  });

  it("reports a failed write", async () => {
    mockSetVerdict.mockResolvedValue(false);
    const res = await POST(
      post({ format: "feed", id: "doc-1", verdict: "approved" }),
    );
    expect(res.status).toBe(500);
  });
});

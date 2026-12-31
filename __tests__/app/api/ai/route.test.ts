import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const mockGetAdminUid = vi.fn();
const mockRateLimit = vi.fn();
const mockGenerateContentStream = vi.fn();

vi.mock("@/lib/firebase/admin-session", () => ({
  getAdminUidFromSession: () => mockGetAdminUid(),
}));

vi.mock("@/app/api/ai/rate-limit", () => ({
  checkRateLimit: () => mockRateLimit(),
  checkGroundedSearchLimit: vi.fn().mockResolvedValue({ allowed: true }),
}));

vi.mock("@/lib/firebase/ai-tools", () => ({
  ALL_TOOLS: { functionDeclarations: [] },
}));

vi.mock("firebase/ai", () => ({
  FunctionCallingMode: { AUTO: "AUTO" },
}));

vi.mock("@/lib/firebase/ai-server", () => ({
  firebaseAIModel: vi.fn(() => ({
    generateContentStream: (...args: unknown[]) =>
      mockGenerateContentStream(...args),
  })),
}));

import { POST } from "@/app/api/ai/route";

function post(body: unknown) {
  return new NextRequest("https://creedava.com/api/ai", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const CHAT_BODY = {
  type: "chat-stream",
  systemInstruction: "You are Creeda AI.",
  contents: [{ role: "user", parts: [{ text: "What do you offer?" }] }],
};

function chunk(parts: unknown[]) {
  return { candidates: [{ content: { parts } }] };
}

function parseNdjson(body: string) {
  return body
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

beforeEach(() => {
  vi.clearAllMocks();
  mockGetAdminUid.mockResolvedValue("uid-1");
  mockRateLimit.mockResolvedValue({ allowed: true, remaining: 42 });
});

describe("POST /api/ai — chat-stream", () => {
  it("streams text chunks and a done event with function parts", async () => {
    const functionPart = {
      functionCall: { name: "get_leads", args: { status: "new" } },
    };
    mockGenerateContentStream.mockResolvedValue({
      stream: (async function* () {
        // The SDK types every text part as { type: "text", text } — the route
        // relies on `part.type` to tell text from function-call parts.
        yield chunk([{ type: "text", text: "Let me check" }]);
        yield chunk([functionPart]);
      })(),
    });

    const response = await POST(post(CHAT_BODY));
    const events = parseNdjson(await response.text());

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toContain("application/x-ndjson");
    expect(events).toEqual([
      { type: "text", text: "Let me check" },
      { type: "done", parts: [functionPart], text: "Let me check" },
    ]);
  });

  it("emits an error event when the stream fails mid-response", async () => {
    mockGenerateContentStream.mockResolvedValue({
      stream: (async function* () {
        yield chunk([{ type: "text", text: "Partial" }]);
        throw new Error("upstream reset");
      })(),
    });

    const response = await POST(post(CHAT_BODY));
    const events = parseNdjson(await response.text());

    expect(events[0]).toEqual({ type: "text", text: "Partial" });
    expect(events[1]).toEqual({ type: "error", error: "upstream reset" });
  });

  it("rejects a request without contents", async () => {
    const response = await POST(
      post({ type: "chat-stream", systemInstruction: "You are Creeda AI." }),
    );
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.error).toContain("requires systemInstruction and contents");
    expect(mockGenerateContentStream).not.toHaveBeenCalled();
  });
});

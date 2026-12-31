import { describe, it, expect, vi, beforeEach } from "vitest";

const mockCreateToken = vi.fn();
const mockInitializeServerApp = vi.fn();
const mockDeleteApp = vi.fn();
const mockGetAI = vi.fn();
const mockGetGenerativeModel = vi.fn();

vi.mock("firebase/app", () => ({
  initializeServerApp: (...args: unknown[]) => mockInitializeServerApp(...args),
  deleteApp: (...args: unknown[]) => mockDeleteApp(...args),
}));

vi.mock("firebase/ai", () => ({
  AgentPlatformBackend: class AgentPlatformBackend {},
  getAI: (...args: unknown[]) => mockGetAI(...args),
  getGenerativeModel: (...args: unknown[]) => mockGetGenerativeModel(...args),
}));

vi.mock("firebase-admin/app-check", () => ({
  getAppCheck: () => ({ createToken: mockCreateToken }),
}));

vi.mock("@/lib/firebase-admin", () => ({
  adminApp: { name: "admin" },
}));

const APP_ID = "1:53722795216:web:18065a250c22647774a2d5";

async function loadHelper() {
  vi.resetModules();
  const mod = await import("@/lib/firebase/ai-server");
  return mod.firebaseAIModel;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockCreateToken.mockResolvedValue({ token: "appcheck-token", ttlMillis: 3_600_000 });
  mockInitializeServerApp.mockReturnValue({ name: "server-app" });
  mockDeleteApp.mockResolvedValue(undefined);
  mockGetAI.mockReturnValue({ name: "ai" });
  mockGetGenerativeModel.mockReturnValue({ name: "model" });
});

describe("lib/firebase/ai-server", () => {
  it("mints an App Check token and builds the model with it", async () => {
    const firebaseAIModel = await loadHelper();

    const model = await firebaseAIModel("gemini-3.8-flash", {
      generationConfig: { temperature: 0.2 },
    });

    expect(model).toEqual({ name: "model" });
    expect(mockCreateToken).toHaveBeenCalledWith(APP_ID);
    expect(mockInitializeServerApp).toHaveBeenCalledWith(
      {
        apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
        projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
        appId: APP_ID,
      },
      { appCheckToken: "appcheck-token" },
    );
    expect(mockGetGenerativeModel).toHaveBeenCalledWith(
      { name: "ai" },
      { generationConfig: { temperature: 0.2 }, model: "gemini-3.8-flash" },
    );
  });

  it("reuses the cached token while it is valid and re-mints after expiry", async () => {
    vi.useFakeTimers();
    try {
      const firebaseAIModel = await loadHelper();

      await firebaseAIModel("gemini-3.8-flash");
      await firebaseAIModel("gemini-3.8-flash");
      expect(mockCreateToken).toHaveBeenCalledTimes(1);
      expect(mockInitializeServerApp).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(3_600_000);
      await firebaseAIModel("gemini-3.8-flash");
      expect(mockCreateToken).toHaveBeenCalledTimes(2);
      expect(mockDeleteApp).toHaveBeenCalledWith({ name: "server-app" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("shares one mint across concurrent callers", async () => {
    const firebaseAIModel = await loadHelper();
    let resolveToken: (value: { token: string; ttlMillis: number }) => void = () => {};
    mockCreateToken.mockReturnValue(
      new Promise((resolve) => {
        resolveToken = resolve;
      }),
    );

    const first = firebaseAIModel("gemini-3.8-flash");
    const second = firebaseAIModel("gemini-3.8-flash");
    resolveToken({ token: "appcheck-token", ttlMillis: 3_600_000 });
    await Promise.all([first, second]);

    expect(mockCreateToken).toHaveBeenCalledTimes(1);
  });
});

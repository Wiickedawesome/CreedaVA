import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * Monitoring is the one subsystem that must never break a page. Every test here
 * asserts a *survival* property: whatever Crashlytics does, the caller gets a
 * usable answer and no exception escapes.
 */

const mockGetCrashlytics = vi.fn();
const mockRecordError = vi.fn();

vi.mock("firebase/crashlytics", () => ({
  getCrashlytics: (...args: unknown[]) => mockGetCrashlytics(...args),
  recordError: (...args: unknown[]) => mockRecordError(...args),
}));

vi.mock("@/lib/firebase/config", () => ({ app: { name: "test-app" } }));

/** Fresh module per test — the instance is cached in module scope by design. */
async function load() {
  vi.resetModules();
  return import("@/lib/firebase/crashlytics");
}

function sentinel() {
  return { id: "crashlytics-instance" };
}

describe("crashlytics client", () => {
  beforeEach(() => {
    mockGetCrashlytics.mockReset();
    mockRecordError.mockReset();
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("creates the instance once and reuses it", async () => {
    mockGetCrashlytics.mockReturnValue(sentinel());
    const { crashlyticsClient } = await load();

    const first = crashlyticsClient();
    const second = crashlyticsClient();

    expect(first).toBe(second);
    expect(mockGetCrashlytics).toHaveBeenCalledTimes(1);
  });

  it("reports the build version so issues can be tied to a release", async () => {
    mockGetCrashlytics.mockReturnValue(sentinel());
    const { crashlyticsClient } = await load();

    crashlyticsClient();

    const [, options] = mockGetCrashlytics.mock.calls[0];
    expect(options).toHaveProperty("appVersion");
    expect(typeof options.appVersion).toBe("string");
    expect(options.appVersion.length).toBeGreaterThan(0);
  });

  it("returns null instead of throwing when the SDK cannot start", async () => {
    mockGetCrashlytics.mockImplementation(() => {
      throw new Error("invalid-api-key");
    });
    const { crashlyticsClient } = await load();

    expect(crashlyticsClient()).toBeNull();
  });

  it("does not retry a permanently broken SDK on every error", async () => {
    mockGetCrashlytics.mockImplementation(() => {
      throw new Error("invalid-api-key");
    });
    const { crashlyticsClient } = await load();

    crashlyticsClient();
    crashlyticsClient();
    crashlyticsClient();

    // One attempt per session: retrying cannot succeed and would multiply work
    // by the number of errors the page throws.
    expect(mockGetCrashlytics).toHaveBeenCalledTimes(1);
  });

  it("swallows a recordError failure rather than surfacing it", async () => {
    mockGetCrashlytics.mockReturnValue(sentinel());
    mockRecordError.mockImplementation(() => {
      throw new Error("telemetry backend down");
    });
    const { reportError } = await load();

    expect(() => reportError(new Error("boom"))).not.toThrow();
  });

  it("passes the error and its attributes through", async () => {
    mockGetCrashlytics.mockReturnValue(sentinel());
    const { reportError } = await load();
    const error = new Error("boom");

    reportError(error, { scope: "marketing", digest: "abc123" });

    expect(mockRecordError).toHaveBeenCalledWith(sentinel(), error, {
      scope: "marketing",
      digest: "abc123",
    });
  });

  it("does nothing on the server", async () => {
    // The SDK is browser-only; instrumentation files can be pulled into a
    // server graph, where touching it would crash the render.
    mockGetCrashlytics.mockReturnValue(sentinel());
    const { crashlyticsClient } = await load();
    const windowSpy = vi.spyOn(globalThis, "window", "get");
    windowSpy.mockReturnValue(undefined as unknown as Window & typeof globalThis);

    expect(crashlyticsClient()).toBeNull();
    expect(mockGetCrashlytics).not.toHaveBeenCalled();

    windowSpy.mockRestore();
  });
});

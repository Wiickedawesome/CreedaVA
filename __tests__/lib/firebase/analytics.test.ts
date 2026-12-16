// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { getGa4ClientId } from "@/lib/firebase/analytics";

/**
 * `getGa4ClientId` is what tells the API routes the browser already sent (or is
 * about to send) its own GA4 hit — without it every booking was counted twice:
 * once from gtag with the real client id, once from the server with a random
 * one (measured 2026-12-16: one booking, `booking_confirmed` = 2).
 */
function stubCookie(cookie: string): void {
  vi.stubGlobal("document", { cookie });
}

describe("getGa4ClientId", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns an empty string when gtag never set a cookie", () => {
    stubCookie("");
    expect(getGa4ClientId()).toBe("");
  });

  it("extracts the GA4 client id from the _ga cookie", () => {
    stubCookie("_ga=GA1.1.987654321.1700000000; other=1");
    expect(getGa4ClientId()).toBe("987654321.1700000000");
  });

  it("does not mistake a stream-specific _ga_* cookie for _ga", () => {
    stubCookie("_ga_5DC2T0DSDW=GS1.1.123.456.0.0.0");
    expect(getGa4ClientId()).toBe("");
  });
});

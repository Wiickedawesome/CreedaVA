import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useHydratedNow } from "@/hooks/useHydratedNow";

afterEach(() => {
  vi.useRealTimers();
});

describe("useHydratedNow", () => {
  it("returns the server time on the first render, matching the HTML", () => {
    const initial = Date.parse("2026-12-16T11:00:00.000Z");
    const { result } = renderHook(() => useHydratedNow(initial));
    expect(result.current).toBe(initial);
  });

  it("switches to the browser clock after mount", async () => {
    vi.useFakeTimers();
    const initial = Date.parse("2026-12-16T11:00:00.000Z");
    vi.setSystemTime(new Date("2026-12-16T12:00:00.000Z"));

    const { result } = renderHook(() => useHydratedNow(initial));
    expect(result.current).toBe(initial);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(result.current).toBe(Date.parse("2026-12-16T12:00:00.000Z"));
  });
});

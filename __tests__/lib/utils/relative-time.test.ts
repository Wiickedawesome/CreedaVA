import { describe, expect, it } from "vitest";
import { timeAgo, toDate } from "@/lib/utils/relative-time";

const labels = {
  justNow: "just now",
  minutesAgo: "m ago",
  hoursAgo: "h ago",
  daysAgo: "d ago",
};

describe("timeAgo", () => {
  const createdAt = new Date("2026-12-16T12:00:00.000Z");

  it("uses the supplied clock instead of Date.now()", () => {
    // Three hours after creation, while the real clock is much later: the
    // result must depend only on nowMs, so SSR and hydration can agree.
    const nowMs = createdAt.getTime() + 3 * 60 * 60 * 1000;
    expect(timeAgo(createdAt, labels, nowMs)).toBe("3h ago");
  });

  it("covers the minute, day, and just-now buckets", () => {
    expect(timeAgo(createdAt, labels, createdAt.getTime() + 30_000)).toBe("just now");
    expect(timeAgo(createdAt, labels, createdAt.getTime() + 5 * 60_000)).toBe("5m ago");
    expect(timeAgo(createdAt, labels, createdAt.getTime() + 2 * 86_400_000)).toBe("2d ago");
  });
});

describe("toDate", () => {
  it("accepts ISO strings and Firestore-like timestamps", () => {
    expect(toDate("2026-12-16T12:00:00.000Z").toISOString()).toBe("2026-12-16T12:00:00.000Z");
    expect(toDate({ toDate: () => new Date("2026-12-16T12:00:00.000Z") }).toISOString()).toBe(
      "2026-12-16T12:00:00.000Z",
    );
  });
});

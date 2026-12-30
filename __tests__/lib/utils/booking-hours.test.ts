import { describe, expect, it } from "vitest";
import { isWithinBookingHours } from "@/lib/utils/booking-hours";

describe("isWithinBookingHours", () => {
  it.each(["09:00", "12:30", "15:59"])("accepts %s", (time) => {
    expect(isWithinBookingHours(time)).toBe(true);
  });

  it.each(["07:00", "08:59", "16:00", "23:59", "9:00", "invalid"])("rejects %s", (time) => {
    expect(isWithinBookingHours(time)).toBe(false);
  });
});

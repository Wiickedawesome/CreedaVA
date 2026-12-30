export const BOOKING_START_TIME = "09:00";
export const BOOKING_END_TIME = "16:00";

export function isWithinBookingHours(time: string): boolean {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!match) return false;

  const minutes = Number(match[1]) * 60 + Number(match[2]);
  const [startHour, startMinute] = BOOKING_START_TIME.split(":").map(Number);
  const [endHour, endMinute] = BOOKING_END_TIME.split(":").map(Number);
  const start = startHour * 60 + startMinute;
  const end = endHour * 60 + endMinute;

  return minutes >= start && minutes < end;
}

import type { Timestamp } from "firebase/firestore";

export interface TimeAgoLabels {
  justNow: string;
  minutesAgo: string;
  hoursAgo: string;
  daysAgo: string;
}

/**
 * Relative time against an explicit `nowMs`.
 *
 * Callers pass the timestamp rather than letting this call `Date.now()`: a
 * server-rendered HTML page and the browser hydrating it run at different
 * moments, and computing "3 minutes ago" twice from two clocks produces a
 * text mismatch (React error #418).
 */
export function timeAgo(date: Date, labels: TimeAgoLabels, nowMs: number): string {
  const diff = nowMs - date.getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return labels.justNow;
  if (mins < 60) return `${mins}${labels.minutesAgo}`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}${labels.hoursAgo}`;
  const days = Math.floor(hrs / 24);
  return `${days}${labels.daysAgo}`;
}

export function toDate(val: unknown): Date {
  if (!val) return new Date();
  if (typeof val === "string") return new Date(val);
  if (typeof val === "object" && val !== null && "toDate" in val) {
    return (val as Timestamp).toDate();
  }
  return new Date();
}

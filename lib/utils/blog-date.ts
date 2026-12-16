/**
 * Format a post's `publishedAt` ISO timestamp for display.
 *
 * Formatted in UTC deliberately: the server renders in UTC while the browser
 * formats in its own timezone, so a timestamp like 2026-11-30T03:33Z would
 * print "November 30" on the server and "November 29" for a US reader —
 * React hydration error #418 (text mismatch). A fixed timezone keeps both
 * sides identical.
 */
export function formatPostDate(iso: string | undefined, locale: string): string {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString(locale === "es" ? "es-ES" : "en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

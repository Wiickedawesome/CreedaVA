/**
 * Small string helpers for Cloud Functions.
 *
 * `finding-id.ts` has a private `slug()`, which is why call sites kept rolling
 * their own. Exported here so a brief id and a finding id use the same rule.
 */

/** Lowercase, hyphenated, safe as a Firestore document id. */
export function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
}

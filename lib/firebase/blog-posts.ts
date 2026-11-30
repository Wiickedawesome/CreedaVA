/**
 * Firestore blog document → `BlogPost`.
 *
 * Shared by the published article route and the admin preview route so both
 * serialise Firestore timestamps identically. Timestamps must become ISO
 * strings: a `Timestamp` is not serialisable across the server/client boundary,
 * and `BlogPostContent` is a client component.
 */

import type { BlogPost } from "@/lib/types/content";

/** Firestore timestamps are not serialisable across the server/client boundary. */
export function toIsoTimestamp(value: unknown): unknown {
  if (!value || typeof value !== "object" || !("toDate" in value)) return value;
  const { toDate } = value as { toDate?: unknown };
  if (typeof toDate !== "function") return value;
  try {
    return (toDate as () => Date).call(value).toISOString();
  } catch {
    return value;
  }
}

type BlogPostDoc = {
  id: string;
  data: () => Record<string, unknown> | undefined;
};

export function toBlogPost(doc: BlogPostDoc): BlogPost & { id: string } {
  const data = doc.data() ?? {};
  return {
    ...data,
    id: doc.id,
    createdAt: toIsoTimestamp(data.createdAt),
    updatedAt: toIsoTimestamp(data.updatedAt),
    publishedAt: toIsoTimestamp(data.publishedAt),
  } as BlogPost & { id: string };
}

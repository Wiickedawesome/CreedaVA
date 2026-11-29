"use client";

import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { logFirestoreEvent } from "@/lib/firebase/analytics";

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

/**
 * Sends exactly one `page_view` per navigation.
 *
 * This component used to send two, and the inline `gtag('config')` in the
 * marketing layout made it three on first load:
 *
 *   1. `trackEvent("page_view")`   → `gtag('event', 'page_view')`
 *   2. `gtag('config', id, {page_path})` → also emits a page_view hit
 *   3. the inline `gtag('config', id)` → another, on first load only
 *
 * Measured on 2026-11-29: 5,062 page views against 334 sessions. Users and
 * sessions deduplicate so they were unaffected, but page views per session,
 * engagement rate and "top pages" were all inflated roughly 2-3x.
 *
 * The layout's inline config now passes `send_page_view: false`, so GA4 relies on
 * this component, and Firestore gets its own copy via `logFirestoreEvent` — which
 * deliberately does NOT touch GA4.
 */
export function GtagPageViews({ gaId }: { gaId: string }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  useEffect(() => {
    if (typeof window === "undefined") return;

    const search = searchParams?.toString();
    const pagePath = search ? `${pathname}?${search}` : pathname;

    // Firestore-backed analytics powers the admin analytics dashboard.
    // Keep this independent from GA script availability.
    void logFirestoreEvent("page_view", pagePath);

    if (!gaId) return;
    if (typeof window.gtag !== "function") return;

    // A real GA4 page_view, not a re-issued config: this carries page_location
    // and page_title, which the reports actually group by.
    window.gtag("event", "page_view", {
      page_path: pagePath,
      page_location: window.location.href,
      page_title: document.title,
    });
  }, [gaId, pathname, searchParams]);

  return null;
}

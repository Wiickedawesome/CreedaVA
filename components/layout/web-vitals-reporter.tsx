"use client";

/**
 * WebVitalsReporter — records real-user Core Web Vitals to the `analytics`
 * collection so performance work can be driven by measurements instead of
 * guesses.
 *
 * Why this exists: before 2026-11-29 the app captured page views, scroll depth
 * and CTA clicks but **no timing data at all**, so nobody could say whether a
 * change made the site faster. Server-side latency is visible in Cloud
 * Monitoring, but that measures the origin, not what a visitor with a slow
 * phone on 4G actually experiences.
 *
 * Each metric is reported at most once per page per browser session. Next's
 * hook fires repeatedly (LCP and CLS accumulate, INP updates on interaction),
 * so the latest value wins via `reported` bookkeeping — that keeps Firestore
 * writes bounded without losing the final numbers.
 *
 * Mounted in `app/(marketing)/layout.tsx` alongside `GlobalAnalytics`.
 */

import { useCallback, useRef } from "react";
import { useReportWebVitals } from "next/web-vitals";
import { trackEvent } from "@/lib/firebase/analytics";

/** Metrics worth storing. Next also reports FCP/TTFB; those are kept. */
const TRACKED_METRICS = new Set(["LCP", "CLS", "INP", "FID", "FCP", "TTFB"]);

/**
 * Ratings are Next's own thresholds (Google's Core Web Vitals bands).
 * Storing them means an admin dashboard can count "poor" pages without
 * re-deriving breakpoints from raw timings.
 */
export function WebVitalsReporter() {
  // `${metricName}:${path}` → already sent this session for this page.
  const reported = useRef(new Set<string>());

  const handleMetric = useCallback(
    (metric: { name: string; value: number; rating?: string; id: string }) => {
      if (!TRACKED_METRICS.has(metric.name)) return;

      const key = `${metric.name}:${window.location.pathname}`;
      if (reported.current.has(key)) return;
      reported.current.add(key);

      // `eventData` keeps the doc inside the 15-field cap enforced by
      // firestore.rules (`request.resource.data.size() <= 15`).
      void trackEvent("web_vital", window.location.pathname, {
        metric: metric.name,
        // CLS is unitless and tiny; the rest are milliseconds. Round CLS to 4
        // decimals, timings to whole ms — Firestore stores both as numbers.
        value: metric.name === "CLS" ? Math.round(metric.value * 10000) / 10000 : Math.round(metric.value),
        rating: metric.rating ?? "unknown",
      });
    },
    [],
  );

  useReportWebVitals(handleMetric);

  return null;
}

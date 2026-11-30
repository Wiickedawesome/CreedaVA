/**
 * Crashlytics client — one lazily-created instance, safe to call from anywhere.
 *
 * Crashlytics for web is a **preview** release (`@firebase/crashlytics@0.2.x`)
 * and its API is explicitly not covered by a deprecation policy, so every entry
 * point here is defensive: monitoring must never be the reason a page fails.
 * The SDK also cannot run on the server, hence the `window` guard rather than a
 * build-time assumption.
 *
 * Two things call this:
 *   - `instrumentation-client.ts` — before hydration, so errors thrown during
 *     hydration are captured. The SDK registers `error` and `unhandledrejection`
 *     listeners when the instance is created.
 *   - the error boundaries — `recordError` for errors React *caught*, which the
 *     automatic listeners never see because the boundary swallows them.
 */

import { getCrashlytics, recordError, type Crashlytics } from "firebase/crashlytics";
import { app } from "@/lib/firebase/config";
import { APP_VERSION } from "@/lib/constants/version";

/** Extra context shown on the Crashlytics issue page. Values must be primitives. */
export type ErrorAttributes = Record<string, string | number | boolean>;

let instance: Crashlytics | null = null;
let failed = false;

/**
 * The shared Crashlytics instance, or `null` when unavailable.
 *
 * Creating the instance also installs the global error listeners, so the first
 * caller determines when capture begins — every later caller just reuses it.
 */
export function crashlyticsClient(): Crashlytics | null {
  if (typeof window === "undefined") return null;
  if (instance) return instance;
  // A failure here is permanent for the session; retrying on every error would
  // spin up a new attempt for each one without ever succeeding.
  if (failed) return null;

  try {
    instance = getCrashlytics(app, { appVersion: APP_VERSION });
    return instance;
  } catch (error) {
    failed = true;
    // console.warn, not error: a misconfigured SDK in development would
    // otherwise look like an application defect.
    console.warn("[crashlytics] unavailable:", error);
    return null;
  }
}

/**
 * Report an error that was caught rather than thrown at the window.
 *
 * React error boundaries stop propagation, so without this a boundary-handled
 * failure is invisible to the automatic listeners — the page shows the fallback
 * UI and nothing is ever recorded.
 */
export function reportError(error: unknown, attributes?: ErrorAttributes): void {
  const crashlytics = crashlyticsClient();
  if (!crashlytics) return;

  try {
    recordError(crashlytics, error, attributes);
  } catch (recordFailure) {
    console.warn("[crashlytics] recordError failed:", recordFailure);
  }
}

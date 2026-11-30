/**
 * Browser instrumentation, executed by Next.js before React hydration.
 *
 * Next 15.3+ runs this file in the browser ahead of the app, which is the only
 * place an error thrown during hydration can still be observed — by the time a
 * client component mounts, that error has already happened.
 *
 * Initialising here installs Crashlytics' global `error` and
 * `unhandledrejection` listeners. Errors that React *catches* are handled
 * separately in the error boundaries via `reportError`.
 *
 * Deliberately not deferred to idle the way `FirebaseInit` defers App Check:
 * later byte delivery is fine, later listener registration is not — anything
 * thrown before the listeners exist is lost. Cost of the difference is ~9 KB
 * gzipped for the SDK.
 */

import { crashlyticsClient } from "@/lib/firebase/crashlytics";

crashlyticsClient();

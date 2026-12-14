// Firebase configuration
// Get values from: Firebase Console → Project Settings → Your apps → Web app

import { initializeApp, getApps, getApp, type FirebaseApp } from "firebase/app";
import { getAuth, type Auth } from "firebase/auth";
import { getFirestore, type Firestore } from "firebase/firestore";
import { getStorage, type FirebaseStorage } from "firebase/storage";

// For production on modern hosting (Vercel/App Hosting), force the use of
// the firebaseapp.com domain for auth to avoid rewrite issues & 404s.
// The custom domain logic only works if hosting rewrites are perfectly configured
// to proxy /__/auth/handler, which is often broken.
const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "",
  // FORCE the native Firebase domain for auth handler to bypass custom domain rewrite issues
  authDomain: "creeda-va.firebaseapp.com",
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "",
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || "",
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || "",
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID || "",
  measurementId: process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID || "",
};

/**
 * The client SDK only works in the browser; server code must use the Admin SDK
 * (lib/firebase-admin). On the server these exports are placeholders that throw
 * a descriptive error on first use, instead of handing out `{}` and failing
 * later with a confusing "x.collection is not a function".
 */
function clientOnly<T extends object>(name: string): T {
  return new Proxy({} as T, {
    get() {
      throw new Error(
        `Firebase ${name} is browser-only. Use the Admin SDK (lib/firebase-admin) in server code.`,
      );
    },
  });
}

const isBrowser = typeof window !== "undefined";

// Initialize Firebase (client-side only)
const app: FirebaseApp = isBrowser
  ? getApps().length === 0
    ? initializeApp(firebaseConfig)
    : getApp()
  : clientOnly<FirebaseApp>("app");

const auth: Auth = isBrowser ? getAuth(app) : clientOnly<Auth>("auth");
const db: Firestore = isBrowser ? getFirestore(app) : clientOnly<Firestore>("db");
const storage: FirebaseStorage = isBrowser
  ? getStorage(app)
  : clientOnly<FirebaseStorage>("storage");

// ─── GA4 Analytics ───────────────────────────────────
// gtag.js is loaded and configured once by app/(marketing)/layout.tsx. Calling
// firebase/analytics getAnalytics() as well shipped a second gtag instance and
// logged "measurement ID does not match" warnings, so events reuse the global.

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
  }
}

interface QueuedGa4Event {
  eventName: string;
  params?: Record<string, unknown>;
}

/** Events fired before gtag.js finishes loading wait here. */
const ga4Queue: QueuedGa4Event[] = [];

/** Bounds memory if gtag never loads (ad blocker, consent tool, /admin routes). */
const GA4_QUEUE_MAX = 20;

/** 250 ms per attempt × 120 attempts ≈ 30 s of patience for the script tag. */
const GA4_RETRY_MS = 250;
const GA4_MAX_FLUSH_ATTEMPTS = 120;

let ga4FlushTimer: ReturnType<typeof setTimeout> | null = null;
let ga4FlushAttempts = 0;
let ga4Warned = false;

function flushGa4Queue(): void {
  const gtag = isBrowser ? window.gtag : undefined;
  if (typeof gtag !== "function") return;

  while (ga4Queue.length > 0) {
    const event = ga4Queue.shift();
    if (!event) break;
    try {
      gtag("event", event.eventName, event.params);
    } catch {
      // A throwing gtag must never break the page.
    }
  }
  ga4FlushAttempts = 0;
}

function scheduleGa4Flush(): void {
  if (!isBrowser || ga4FlushTimer !== null || ga4Queue.length === 0) return;

  ga4FlushTimer = setTimeout(() => {
    ga4FlushTimer = null;
    flushGa4Queue();

    if (ga4Queue.length > 0) {
      if (++ga4FlushAttempts < GA4_MAX_FLUSH_ATTEMPTS) {
        scheduleGa4Flush();
        return;
      }
      // Give up loudly rather than dropping silently — a conversion that never
      // reaches GA4 never reaches Google Ads either, and silence hid that.
      if (!ga4Warned) {
        ga4Warned = true;
        console.warn(
          `[ga4] gtag unavailable after ${GA4_MAX_FLUSH_ATTEMPTS} attempts; ` +
            `dropped ${ga4Queue.length} queued event(s): ` +
            ga4Queue.map((e) => e.eventName).join(", "),
        );
      }
      ga4Queue.length = 0;
    }
  }, GA4_RETRY_MS);
}

/**
 * Send a GA4 event through the gtag instance loaded by the marketing layout.
 *
 * Events fired before gtag.js loads are queued for up to ~30 s instead of being
 * dropped: `booking_confirmed` is the event Google Ads bids on, so losing it
 * quietly means paying for clicks that teach the algorithm nothing. Routes that
 * never load gtag (/admin) are still no-ops — the queue drains at its cap.
 */
async function logGA4Event(
  eventName: string,
  params?: Record<string, unknown>,
): Promise<void> {
  if (!isBrowser) return;

  const gtag = window.gtag;
  if (typeof gtag === "function") {
    gtag("event", eventName, params);
    return;
  }

  if (ga4Queue.length >= GA4_QUEUE_MAX) ga4Queue.shift();
  ga4Queue.push({ eventName, params });
  scheduleGa4Flush();
}

export { app, auth, db, storage, logGA4Event };

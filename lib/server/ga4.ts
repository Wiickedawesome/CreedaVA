/**
 * Server-side GA4 event delivery via the Measurement Protocol.
 *
 * Why this exists: `booking_confirmed` and `form_submission` used to be sent
 * only from the browser through gtag. That path is fragile — an ad blocker, a
 * consent extension, or a flaky connection aborts the hit and the conversion
 * vanishes. Measured 2026-12-14: four real bookings produced four Firestore
 * rows and **zero** GA4 events, so Google Ads had nothing to bid on.
 *
 * These events are now sent from the API route that recorded the booking, where
 * no browser is involved. Same event names as the client, so the existing
 * GA4 key events and the GA4 → Ads import keep working unchanged.
 *
 * **Fallback only (2026-12-16).** Each route checks the `ga4ClientId` the page
 * passes (read from the browser's `_ga` cookie). When it is present gtag loaded
 * and the browser sends the event itself with the real GA4 user id, so the
 * server does NOT send — sending both counted one booking as two conversions
 * (measured 2026-12-16: one booking, `booking_confirmed` = 2 in GA4 realtime).
 * No client id means the browser could not send (ad blocker / consent tool), so
 * this path is the only one left.
 *
 * Config comes from Firestore `integrations/google-analytics` (non-secret
 * fields such as measurementId) plus the GA4_API_SECRET env var, which App
 * Hosting binds to the Secret Manager secret `integration-google-analytics-api-secret`.
 */

import { adminDb } from "@/lib/firebase-admin";

const MP_ENDPOINT = "https://www.google-analytics.com/mp/collect";
const CONFIG_CACHE_MS = 5 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 5_000;

interface Ga4ServerConfig {
  measurementId: string;
  apiSecret: string;
}

let cachedConfig: Ga4ServerConfig | null = null;
let configExpiresAt = 0;

async function getGa4ServerConfig(): Promise<Ga4ServerConfig | null> {
  if (cachedConfig && Date.now() < configExpiresAt) return cachedConfig;

  try {
    const doc = await adminDb.collection("integrations").doc("google-analytics").get();
    const config = doc.data()?.config as Record<string, string> | undefined;

    const measurementId =
      config?.measurementId ||
      process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID ||
      process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID ||
      "";
    const apiSecret = process.env.GA4_API_SECRET || config?.apiSecret || "";

    if (!measurementId || !apiSecret) {
      console.warn(
        "[ga4] server-side events disabled: need a measurementId and GA4_API_SECRET " +
          "(Secret Manager secret integration-google-analytics-api-secret).",
      );
      return null;
    }

    cachedConfig = { measurementId, apiSecret };
    configExpiresAt = Date.now() + CONFIG_CACHE_MS;
    return cachedConfig;
  } catch (err) {
    console.warn("[ga4] could not read integrations/google-analytics:", err);
    return null;
  }
}

/** GA4 needs a `client_id`; any non-empty value groups events into a "user". */
function generateClientId(): string {
  const random = Math.floor(Math.random() * 1_000_000_000);
  return `${Date.now()}.${random}`;
}

/**
 * Send one event to GA4 from the server.
 *
 * Returns `true` when GA4 accepted the hit. Failures are logged, never thrown —
 * analytics must not be able to fail a booking.
 *
 * `engagement_time_msec` and `session_id` are included because GA4 otherwise
 * accepts the hit but attributes it to no session, and such events do not show
 * up in the reports Ads imports from.
 */
export async function sendGa4ServerEvent(
  eventName: string,
  params: Record<string, unknown> = {},
): Promise<boolean> {
  const config = await getGa4ServerConfig();
  if (!config) return false;

  const url =
    `${MP_ENDPOINT}?measurement_id=${encodeURIComponent(config.measurementId)}` +
    `&api_secret=${encodeURIComponent(config.apiSecret)}`;

  const body = {
    client_id: generateClientId(),
    events: [
      {
        name: eventName,
        params: {
          session_id: String(Date.now()),
          engagement_time_msec: 1,
          ...params,
        },
      },
    ],
  };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) {
      console.warn(`[ga4] ${eventName} rejected by Measurement Protocol: HTTP ${res.status}`);
      return false;
    }
    return true;
  } catch (err) {
    console.warn(`[ga4] ${eventName} could not be delivered:`, err);
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

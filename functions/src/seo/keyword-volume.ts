/**
 * Search volume from the Google Ads API.
 *
 * `KeywordPlanIdeaService.generateKeywordIdeas` is the only free-ish source of
 * real average monthly searches available to this project.
 *
 * Developer tokens were SUNSET on 2026-09-09: the API ignores the
 * `developer-token` header, and the access level belongs to the Google Cloud
 * project that owns the OAuth client. A token is therefore optional — sending
 * one is harmless, and omitting it must not disable volume lookups.
 *
 * It is optional by design. Whether the project's access level permits idea
 * generation is unverified, and a missing volume must not fail a discovery run,
 * so every failure path returns `null` and the caller records that the volume
 * was unavailable rather than inventing one.
 *
 * Google Ads "competition" is ad competition. It is NOT organic keyword
 * difficulty and is deliberately not stored as if it were.
 */

import { getIntegrationConfig } from "../admin";

/** One month of data, English, and a US/Canada-leaning audience. */
const LANGUAGE = "languageConstants/1000";
const GEO = "geoTargetConstants/2840"; // United States

/**
 * Google Ads API version.
 *
 * Version is a DATED DEPENDENCY, not a constant. Measured 2026-12-13 with a
 * real access token: **v27 answers 404 "Method not found"** for both
 * `googleAds:searchStream` and `:generateKeywordIdeas`, while **v26 serves
 * them**. An unauthenticated probe is misleading — auth is checked before
 * routing, so v27 returned 401 and looked alive. Probe WITH a token.
 * When v26 is retired, probe upward the same way rather than assuming the
 * credentials are wrong.
 */
const API_VERSION = "v26";

export interface VolumeLookup {
  /** Average monthly searches per keyword, keyed by the exact keyword asked for. */
  volumes: Map<string, number>;
  source: "ads" | "unavailable";
  /** Present when the lookup failed, so the run summary can explain why. */
  error?: string;
}

let cachedFailure: string | null = null;

interface AdsIdeaResponse {
  results?: Array<{
    text?: string;
    keywordIdeaMetrics?: {
      avgMonthlySearches?: string | number;
      competition?: string;
    };
  }>;
}

function toNumber(value: string | number | undefined): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number.parseInt(value, 10);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

/**
 * Ask Ads for volumes for a set of keywords.
 *
 * Returns `{ source: "unavailable" }` on any failure — a missing integration,
 * a token that cannot generate ideas, or a network error. Never throws.
 */
export async function lookupSearchVolume(keywords: string[]): Promise<VolumeLookup> {
  const wanted = [...new Set(keywords.map((keyword) => keyword.trim()).filter(Boolean))];
  if (wanted.length === 0) {
    return { volumes: new Map(), source: "ads" };
  }

  // One failure per process is enough; retrying a rejected token 20 times a run
  // would burn the function's time for the same answer.
  if (cachedFailure) {
    return { volumes: new Map(), source: "unavailable", error: cachedFailure };
  }

  const config = await getIntegrationConfig("google-ads");
  if (!config?.enabled) {
    cachedFailure = "google-ads integration is not enabled";
    return { volumes: new Map(), source: "unavailable", error: cachedFailure };
  }

  const { developerToken, customerId, loginCustomerId, clientId, clientSecret, refreshToken } =
    (config.config ?? {}) as Record<string, string | undefined>;

  // `developerToken` is deliberately NOT required — it was sunset on 2026-09-09.
  if (!customerId || !clientId || !clientSecret || !refreshToken) {
    cachedFailure = "ads credentials are incomplete";
    return { volumes: new Map(), source: "unavailable", error: cachedFailure };
  }

  try {
    const volume = await requestIdeas(
      {
        developerToken,
        customerId,
        loginCustomerId,
        clientId,
        clientSecret,
        refreshToken,
      },
      wanted,
    );
    return { volumes: volume, source: "ads" };
  } catch (err) {
    cachedFailure = err instanceof Error ? err.message : String(err);
    console.warn("[keyword-volume] Ads lookup unavailable:", cachedFailure);
    return { volumes: new Map(), source: "unavailable", error: cachedFailure };
  }
}

interface AdsCredentials {
  /** Sunset 2026-09-09; sent only when present so old configs keep working. */
  developerToken?: string;
  customerId: string;
  loginCustomerId?: string;
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}

async function accessToken(creds: AdsCredentials): Promise<string> {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      refresh_token: creds.refreshToken,
      grant_type: "refresh_token",
    }),
  });
  if (!response.ok) {
    throw new Error(`token refresh failed (${response.status})`);
  }
  const data = (await response.json()) as { access_token?: string };
  if (!data.access_token) throw new Error("token refresh returned no access_token");
  return data.access_token;
}

async function requestIdeas(
  creds: AdsCredentials,
  keywords: string[],
): Promise<Map<string, number>> {
  const token = await accessToken(creds);
  const customer = creds.customerId.replace(/[^0-9]/g, "");

  const response = await fetch(
    `https://googleads.googleapis.com/${API_VERSION}/customers/${customer}:generateKeywordIdeas`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        ...(creds.developerToken ? { "developer-token": creds.developerToken } : {}),
        ...(creds.loginCustomerId
          ? { "login-customer-id": creds.loginCustomerId.replace(/[^0-9]/g, "") }
          : {}),
      },
      body: JSON.stringify({
        language: LANGUAGE,
        geoTargetConstants: [GEO],
        keywordPlanNetwork: "GOOGLE_SEARCH",
        keywordSeed: { keywords: [...new Set(keywords)] },
      }),
    },
  );

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`generateKeywordIdeas ${response.status}: ${body.slice(0, 200)}`);
  }

  const data = (await response.json()) as AdsIdeaResponse;
  const volumes = new Map<string, number>();
  for (const result of data.results ?? []) {
    const text = result.text?.trim().toLowerCase();
    const avg = toNumber(result.keywordIdeaMetrics?.avgMonthlySearches);
    if (text && avg !== null) volumes.set(text, avg);
  }
  return volumes;
}

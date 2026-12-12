#!/usr/bin/env node
/**
 * Probe: can this project's Google Ads token generate keyword ideas?
 *
 * `functions/src/seo/keyword-volume.ts` calls `generateKeywordIdeas` for real
 * monthly search volume. Whether the configured developer token is allowed to
 * do that is unverified — Google gates it by token access level — and a guess
 * is not good enough to build on.
 *
 * This script answers the question once, with a real call, and prints no
 * secrets. It reads the same `integrations/google-ads` document the function
 * reads, using a gcloud access token for Firestore.
 *
 * Usage:
 *   node scripts/probe-keyword-volume.mjs
 *
 * Exit codes: 0 the API answered, 1 the call was rejected, 2 setup problem.
 */
import { execFileSync } from "node:child_process";

const PROJECT = "creeda-va";
const DOC = "google-ads";
const KEYWORDS = ["virtual assistant", "virtual assistants without an accent"];
/**
 * The gcloud default account is not always a Creeda one (`info@guianegocios.net`
 * has no access to this project). Naming the account explicitly avoids that.
 */
const ACCOUNT = "john@creedava.com";

function gcloudToken() {
  const token = execFileSync(
    "gcloud",
    ["auth", "print-access-token", "--account", ACCOUNT],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  ).trim();
  // A failure prints a long error string; a real token starts `ya29.`.
  if (!token.startsWith("ya29.")) {
    throw new Error(
      `gcloud auth print-access-token did not return a token. Run: gcloud auth login`,
    );
  }
  return token;
}

async function readIntegration(token) {
  const response = await fetch(
    `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/integrations/${DOC}`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!response.ok) {
    throw new Error(`Firestore read ${response.status}: ${(await response.text()).slice(0, 200)}`);
  }
  const doc = await response.json();
  const fields = doc.fields ?? {};
  // Credentials live under `config`, not at the top level — `getIntegrationConfig`
  // in functions/src/admin.ts reads `config`, and the document mirrors that.
  const config = fields.config?.mapValue?.fields ?? {};
  const read = (name) => config[name]?.stringValue ?? "";
  const enabled = fields.enabled?.booleanValue ?? false;

  return {
    enabled,
    developerToken: read("developerToken"),
    customerId: read("customerId"),
    loginCustomerId: read("loginCustomerId"),
    clientId: read("clientId"),
    clientSecret: read("clientSecret"),
    refreshToken: read("refreshToken"),
  };
}

async function accessToken(config) {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: config.refreshToken,
      grant_type: "refresh_token",
    }),
  });
  if (!response.ok) {
    throw new Error(`OAuth token refresh ${response.status}: ${(await response.text()).slice(0, 200)}`);
  }
  const data = await response.json();
  if (!data.access_token) throw new Error("OAuth refresh returned no access_token");
  return data.access_token;
}

async function generateIdeas(token, config) {
  const customer = config.customerId.replace(/[^0-9]/g, "");
  const response = await fetch(
    `https://googleads.googleapis.com/v19/customers/${customer}:generateKeywordIdeas`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        "developer-token": config.developerToken,
        ...(config.loginCustomerId
          ? { "login-customer-id": config.loginCustomerId.replace(/[^0-9]/g, "") }
          : {}),
      },
      body: JSON.stringify({
        language: "languageConstants/1000",
        geoTargetConstants: ["geoTargetConstants/2840"],
        keywordPlanNetwork: "GOOGLE_SEARCH",
        keywordSeed: { keywords: KEYWORDS },
      }),
    },
  );

  const body = await response.text();
  return { ok: response.ok, status: response.status, body };
}

async function main() {
  const gcloud = gcloudToken();
  const config = await readIntegration(gcloud);

  const missing = ["developerToken", "customerId", "clientId", "clientSecret", "refreshToken"].filter(
    (key) => !config[key],
  );
  if (missing.length > 0) {
    console.error(`integrations/${DOC} is missing: ${missing.join(", ")}`);
    process.exit(2);
  }
  if (!config.enabled) {
    console.warn(`integrations/${DOC} is disabled — the function would report "unavailable".`);
  }

  const token = await accessToken(config);
  const result = await generateIdeas(token, config);

  if (!result.ok) {
    // The error body names the cause (access level, customer id, permissions).
    console.error(`generateKeywordIdeas rejected: HTTP ${result.status}`);
    console.error(result.body.slice(0, 600));
    process.exit(1);
  }

  const parsed = JSON.parse(result.body);
  const results = parsed.results ?? [];
  console.log(`generateKeywordIdeas OK — ${results.length} ideas`);

  for (const idea of results.slice(0, 5)) {
    const avg = idea.keywordIdeaMetrics?.avgMonthlySearches;
    const competition = idea.keywordIdeaMetrics?.competition;
    console.log(`  ${idea.text} — avg/mo ${avg ?? "—"} (ad competition ${competition ?? "—"})`);
  }

  console.log(
    "\nAd competition is NOT organic difficulty. The function stores volume only.",
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(2);
});

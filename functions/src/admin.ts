/**
 * Shared Firebase Admin + config helpers for Cloud Functions.
 *
 * Integration config resolution order:
 *   1. Firestore `integrations/{provider}` document
 *   2. Environment variables (hardcoded fallback — never loses connection)
 *
 * Set env vars via `firebase functions:secrets:set` or `.env` in `functions/`.
 */

import * as admin from "firebase-admin";
import { HttpsError } from "firebase-functions/v2/https";
import { google, gmail_v1 } from "googleapis";
import * as nodemailer from "nodemailer";

// Initialize Firebase Admin (auto-detects credentials in Cloud Functions)
if (!admin.apps.length) {
  admin.initializeApp({
    projectId: process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || "creeda-va",
  });
}

export const db = admin.firestore();
export const auth = admin.auth();

// ─── Environment Variable Fallback Maps ──────────────
// Maps provider → { configKey: ENV_VAR_NAME }
// If Firestore has no config, these env vars are used instead.

const ENV_FALLBACK: Record<string, Record<string, string>> = {
  email: {
    host: "SMTP_HOST",
    port: "SMTP_PORT",
    user: "SMTP_USER",
    pass: "SMTP_PASS",
    aliases: "SMTP_ALIASES",
    serviceAccountEmail: "GMAIL_SERVICE_ACCOUNT_EMAIL",
    serviceAccountKey: "GMAIL_SERVICE_ACCOUNT_KEY",
  },
  "google-calendar": {
    calendarId: "GCAL_CALENDAR_ID",
    serviceAccountEmail: "GCAL_SERVICE_ACCOUNT_EMAIL",
    serviceAccountKey: "GCAL_SERVICE_ACCOUNT_KEY",
  },
  "google-ads": {
    developerToken: "GADS_DEVELOPER_TOKEN",
    clientId: "GADS_CLIENT_ID",
    clientSecret: "GADS_CLIENT_SECRET",
    refreshToken: "GADS_REFRESH_TOKEN",
    customerId: "GADS_CUSTOMER_ID",
  },
  "search-console": {
    siteUrl: "GSC_SITE_URL",
    serviceAccountEmail: "GSC_SERVICE_ACCOUNT_EMAIL",
    serviceAccountKey: "GSC_SERVICE_ACCOUNT_KEY",
  },
  "google-business": {
    accountId: "GBP_ACCOUNT_ID",
    locationId: "GBP_LOCATION_ID",
    serviceAccountEmail: "GBP_SERVICE_ACCOUNT_EMAIL",
    serviceAccountKey: "GBP_SERVICE_ACCOUNT_KEY",
  },
  "google-analytics": {
    propertyId: "GA4_PROPERTY_ID",
    serviceAccountEmail: "GA4_SERVICE_ACCOUNT_EMAIL",
    serviceAccountKey: "GA4_SERVICE_ACCOUNT_KEY",
  },
  "google-sheets": {
    spreadsheetId: "GSHEETS_SPREADSHEET_ID",
    serviceAccountEmail: "GSHEETS_SERVICE_ACCOUNT_EMAIL",
    serviceAccountKey: "GSHEETS_SERVICE_ACCOUNT_KEY",
  },
  "google-drive": {
    folderId: "GDRIVE_FOLDER_ID",
    serviceAccountEmail: "GDRIVE_SERVICE_ACCOUNT_EMAIL",
    serviceAccountKey: "GDRIVE_SERVICE_ACCOUNT_KEY",
  },
  "web-search": {
    apiKey: "BRAVE_SEARCH_API_KEY",
  },
  webhooks: {
    apiKey: "WEBHOOK_API_KEY",
  },
};

/**
 * Build config from environment variables for a given provider.
 * Returns null if no env vars are set for that provider.
 */
function getEnvFallbackConfig(provider: string): Record<string, string> | null {
  const mapping = ENV_FALLBACK[provider];
  if (!mapping) return null;

  const config: Record<string, string> = {};
  let hasAny = false;

  for (const [configKey, envVar] of Object.entries(mapping)) {
    const value = process.env[envVar];
    if (value) {
      config[configKey] = value;
      hasAny = true;
    }
  }

  return hasAny ? config : null;
}

// ─── Secret Manager overlay ──────────────────────────
// Long-lived credentials live in Secret Manager, never in Firestore. Each
// entry maps a config field to the secret whose latest version supplies it.

const PROVIDER_SECRETS: Record<string, Record<string, string>> = {
  email: { serviceAccountKey: "integration-service-account-key" },
  "google-ads": {
    clientSecret: "integration-google-ads-client-secret",
    refreshToken: "integration-google-ads-refresh-token",
  },
  "google-analytics": {
    apiSecret: "integration-google-analytics-api-secret",
    serviceAccountKey: "integration-service-account-key",
  },
  "google-business": { serviceAccountKey: "integration-service-account-key" },
  "google-calendar": { serviceAccountKey: "integration-service-account-key" },
  "google-drive": { serviceAccountKey: "integration-service-account-key" },
  "google-sheets": { serviceAccountKey: "integration-service-account-key" },
  "search-console": { serviceAccountKey: "integration-service-account-key" },
  "web-search": { apiKey: "integration-web-search-api-key" },
  webhooks: { apiKey: "integration-webhooks-api-key" },
};

const SENSITIVE_CONFIG_FIELDS = new Set([
  "serviceAccountKey",
  "clientSecret",
  "refreshToken",
  "apiSecret",
  "apiKey",
  "pass",
]);

/**
 * Remove credential fields from an integration config before persisting it to
 * Firestore. Secret Manager remains the only home for long-lived credentials.
 */
export function stripSecretFields(
  provider: string,
  config: Record<string, string>,
): Record<string, string> {
  const secretFields = new Set([
    ...SENSITIVE_CONFIG_FIELDS,
    ...Object.keys(PROVIDER_SECRETS[provider] ?? {}),
  ]);
  const safe: Record<string, string> = {};
  for (const [key, value] of Object.entries(config)) {
    if (!secretFields.has(key)) safe[key] = value;
  }
  return safe;
}

const secretValueCache = new Map<string, string>();
let metadataToken: { token: string; expiresAt: number } | null = null;

async function readSecret(name: string): Promise<string | null> {
  const cached = secretValueCache.get(name);
  if (cached !== undefined) return cached;

  try {
    const now = Date.now();
    if (!metadataToken || metadataToken.expiresAt <= now) {
      const res = await fetch(
        "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token",
        { headers: { "Metadata-Flavor": "Google" } },
      );
      if (!res.ok) throw new Error(`metadata token request failed: HTTP ${res.status}`);
      const body = (await res.json()) as { access_token: string; expires_in: number };
      metadataToken = { token: body.access_token, expiresAt: now + (body.expires_in - 60) * 1000 };
    }

    const projectId = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || "creeda-va";
    const res = await fetch(
      `https://secretmanager.googleapis.com/v1/projects/${projectId}/secrets/${name}/versions/latest:access`,
      { headers: { Authorization: `Bearer ${metadataToken.token}` } },
    );
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const payload = (await res.json()) as { payload?: { data?: string } };
    const value = Buffer.from(payload.payload?.data ?? "", "base64").toString("utf8");
    secretValueCache.set(name, value);
    return value;
  } catch (err) {
    // No metadata server (local dev) or a transient failure — keep whatever
    // Firestore/env supplied instead of failing the whole config read.
    console.warn(`[Integration] Secret Manager read failed for ${name}:`, (err as Error).message);
    return null;
  }
}

/** Overlay Secret Manager values on top of a merged config. */
async function applySecretOverlay(provider: string, config: Record<string, string>): Promise<void> {
  const mapping = PROVIDER_SECRETS[provider];
  if (!mapping) return;

  const entries = Object.entries(mapping);
  const values = await Promise.all(entries.map(([, name]) => readSecret(name)));
  entries.forEach(([field], i) => {
    const value = values[i];
    if (value) config[field] = value;
  });
}

/**
 * Fetch an integration config from Firestore "integrations" collection,
 * with automatic fallback to environment variables.
 *
 * Resolution:
 *   1. Firestore doc `integrations/{provider}` (by ID, then by provider field)
 *   2. Environment variables (see ENV_FALLBACK map above)
 *   3. Merged: Firestore config with env vars filling any gaps
 *   4. Secret Manager overlay supplies the credential fields (PROVIDER_SECRETS)
 */
export async function getIntegrationConfig(
  provider: string,
): Promise<{ enabled: boolean; config: Record<string, string>; source: "firestore" | "env" | "merged" } | null> {
  // ── 1. Try Firestore (doc ID first, then legacy query) ──
  let firestoreConfig: Record<string, string> | null = null;
  let firestoreEnabled = false;

  try {
    let doc = await db.collection("integrations").doc(provider).get();
    if (!doc.exists) {
      const query = await db.collection("integrations").where("provider", "==", provider).limit(1).get();
      if (!query.empty) doc = query.docs[0];
    }
    if (doc.exists) {
      const data = doc.data()!;
      firestoreEnabled = data.enabled ?? false;
      firestoreConfig = data.config ?? {};
    }
  } catch (err) {
    console.warn(`[Integration] Firestore read failed for ${provider}:`, err);
  }

  // ── 2. Try environment variables ──
  const envConfig = getEnvFallbackConfig(provider);

  // ── 3. Merge: Firestore wins, env fills gaps ──
  let config: Record<string, string> | null = null;
  let source: "firestore" | "env" | "merged" = "firestore";
  let enabled = firestoreEnabled;

  if (firestoreConfig && envConfig) {
    const merged: Record<string, string> = { ...envConfig };
    for (const [k, v] of Object.entries(firestoreConfig)) {
      if (v) merged[k] = v; // Firestore value takes precedence
    }
    // Firestore enabled flag wins — disabling via the UI must always take effect.
    config = merged;
    source = "merged";
  } else if (firestoreConfig) {
    config = firestoreConfig;
  } else if (envConfig) {
    config = envConfig;
    enabled = true;
    source = "env";
  }

  if (!config) return null;

  // ── 4. Credentials come from Secret Manager, not from the store above ──
  await applySecretOverlay(provider, config);

  return { enabled, config, source };
}

/**
 * Verify the caller is an authenticated, verified @creedava.com user.
 *
 * The domain suffix alone is not enough: self-registered accounts can claim an
 * @creedava.com address without proving ownership. Google sign-in always sets
 * email_verified, so requiring it closes the unverified-address path.
 */
export function verifyAdminToken(
  token: { email?: string; email_verified?: boolean } | undefined,
): void {
  const email = token?.email?.toLowerCase();
  if (!email?.endsWith("@creedava.com") || token?.email_verified !== true) {
    throw new HttpsError(
      "permission-denied",
      "Must be a verified @creedava.com account",
    );
  }
}

const GMAIL_SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send";

interface MailMessage {
  from?: string;
  to?: string;
  cc?: string;
  bcc?: string;
  replyTo?: string;
  subject?: string;
  html?: string;
  text?: string;
}

function encodeHeaderValue(value: string): string {
  const clean = value.replace(/[\r\n]+/g, " ");
  return /^[\x20-\x7E]*$/.test(clean)
    ? clean
    : `=?UTF-8?B?${Buffer.from(clean).toString("base64")}?=`;
}

function wrapBase64(value: string): string {
  return (value.match(/.{1,76}/g) || []).join("\r\n");
}

/** Build an RFC 2822 message ready for Gmail's users.messages.send. */
function buildRawMime(message: MailMessage): string {
  const headers: string[] = [];
  if (message.from) headers.push(`From: ${encodeHeaderValue(message.from)}`);
  if (message.to) headers.push(`To: ${encodeHeaderValue(message.to)}`);
  if (message.cc) headers.push(`Cc: ${encodeHeaderValue(message.cc)}`);
  if (message.bcc) headers.push(`Bcc: ${encodeHeaderValue(message.bcc)}`);
  if (message.replyTo) headers.push(`Reply-To: ${encodeHeaderValue(message.replyTo)}`);
  headers.push(`Subject: ${encodeHeaderValue(message.subject ?? "")}`);
  headers.push("MIME-Version: 1.0");

  const contentType = message.html ? "text/html" : "text/plain";
  const bodySource = message.html ?? message.text ?? "";
  headers.push(`Content-Type: ${contentType}; charset="UTF-8"`);
  headers.push("Content-Transfer-Encoding: base64");

  return (
    headers.join("\r\n") +
    "\r\n\r\n" +
    wrapBase64(Buffer.from(bodySource, "utf8").toString("base64"))
  );
}

/**
 * Adapt the Gmail send API to the slice of the Nodemailer transporter
 * interface our callers use (sendMail + close).
 */
function createGmailTransport(gmail: gmail_v1.Gmail): nodemailer.Transporter {
  const adapter = {
    sendMail: async (message: MailMessage) => {
      const raw = Buffer.from(buildRawMime(message), "utf8")
        .toString("base64")
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "");
      const res = await gmail.users.messages.send({
        userId: "me",
        requestBody: { raw },
      });
      return { messageId: res.data.id ?? "" };
    },
    close: () => undefined,
  };
  return adapter as unknown as nodemailer.Transporter;
}

/**
 * Create an email transport from the email integration config.
 * Returns null if the integration is not configured or not enabled.
 * Callers that require the transport (e.g. onCall functions) should throw
 * after checking for null; background triggers should silently return.
 *
 * Auth preference:
 *   1. Domain-wide delegation → Gmail API with the narrow `gmail.send` scope.
 *      No long-lived password is stored anywhere in Firestore.
 *   2. Legacy SMTP app password — only used when no service-account key exists.
 */
export async function getEmailTransport(): Promise<nodemailer.Transporter | null> {
  const integration = await getIntegrationConfig("email");
  if (!integration?.enabled) return null;

  const { config } = integration;

  if (config.serviceAccountKey) {
    const key = JSON.parse(config.serviceAccountKey);
    const authClient = new google.auth.JWT({
      email: key.client_email,
      key: key.private_key,
      scopes: [GMAIL_SEND_SCOPE],
      subject: config.user,
    });
    return createGmailTransport(google.gmail({ version: "v1", auth: authClient }));
  }

  return nodemailer.createTransport({
    host: config.host || "smtp.gmail.com",
    port: parseInt(config.port || "587"),
    secure: config.port === "465",
    auth: { user: config.user, pass: config.pass },
  });
}

/**
 * Legacy: Verify via raw ID token (for HTTP endpoints only).
 */
export async function verifyAdmin(idToken: string): Promise<admin.auth.DecodedIdToken> {
  const decoded = await auth.verifyIdToken(idToken);
  if (!decoded.email?.toLowerCase().endsWith("@creedava.com") || decoded.email_verified !== true) {
    throw new Error("Unauthorized: must be a verified @creedava.com user");
  }
  return decoded;
}

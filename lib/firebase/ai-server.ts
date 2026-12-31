/**
 * Firebase AI — server-side model factory for Next.js route handlers.
 *
 * Firebase auto-enforced App Check for Firebase AI Logic (Nov 2026): every
 * SDK request must carry a valid `X-Firebase-AppCheck` header. A server has no
 * reCAPTCHA attestation, so it mints a short-lived App Check token with the
 * Admin SDK (`createToken`) and hands it to `initializeServerApp`.
 *
 * Minting signs a JWT with the runtime service account, so that account needs
 * `iam.serviceAccounts.signBlob` — granted by binding
 * `roles/iam.serviceAccountTokenCreator` to the account itself.
 *
 * Backend is Agent Platform (Vertex), not Gemini Developer API: measured
 * 2026-12-31 the Developer API answers `429 Your prepayment credits are
 * depleted` for every model, while Agent Platform bills the Cloud project and
 * answers. `gemini-2.5-flash` does not exist there — use the 3.x ids.
 */

import { deleteApp, initializeServerApp, type FirebaseServerApp } from "firebase/app";
import {
  getAI,
  getGenerativeModel,
  AgentPlatformBackend,
  type AI,
  type GenerativeModel,
  type ModelParams,
} from "firebase/ai";
import { getAppCheck } from "firebase-admin/app-check";
import { adminApp } from "@/lib/firebase-admin";

/** Web app id from apphosting.yaml — an App Check token is bound to it. */
const FIREBASE_APP_ID =
  process.env.NEXT_PUBLIC_FIREBASE_APP_ID || "1:53722795216:web:18065a250c22647774a2d5";

/** Mint a new token this long before the current one expires. */
const TOKEN_REFRESH_MARGIN_MS = 5 * 60 * 1000;

interface CachedServerAI {
  ai: AI;
  serverApp: FirebaseServerApp;
  expiresAt: number;
}

let cached: CachedServerAI | null = null;
let pending: Promise<AI> | null = null;

async function mintServerAI(): Promise<AI> {
  const { token, ttlMillis } = await getAppCheck(adminApp).createToken(FIREBASE_APP_ID);
  const serverApp = initializeServerApp(
    {
      apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
      projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
      appId: FIREBASE_APP_ID,
    },
    { appCheckToken: token },
  );
  const ai = getAI(serverApp, { backend: new AgentPlatformBackend() });

  const previous = cached;
  cached = { ai, serverApp, expiresAt: Date.now() + ttlMillis };
  if (previous) {
    // Best-effort cleanup; the old token's app is never used again.
    void deleteApp(previous.serverApp).catch(() => undefined);
  }
  return ai;
}

async function getServerAI(): Promise<AI> {
  if (cached && cached.expiresAt - TOKEN_REFRESH_MARGIN_MS > Date.now()) {
    return cached.ai;
  }
  if (!pending) {
    pending = mintServerAI().finally(() => {
      pending = null;
    });
  }
  return pending;
}

export async function firebaseAIModel(
  model: string,
  params: Omit<ModelParams, "model"> = {},
): Promise<GenerativeModel> {
  return getGenerativeModel(await getServerAI(), { ...params, model });
}

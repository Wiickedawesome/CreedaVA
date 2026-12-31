/**
 * Firebase AI — server-side model factory for Cloud Functions.
 *
 * Firebase auto-enforced App Check for Firebase AI Logic (Nov 2026): SDK
 * requests must carry a valid `X-Firebase-AppCheck` header. A function has no
 * reCAPTCHA attestation, so it mints an App Check token with the Admin SDK
 * (`createToken`) and hands it to `initializeServerApp`.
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
} from "firebase/ai";
import * as admin from "firebase-admin";

// Public web-app config, mirrored from apphosting.yaml. The Firebase AI SDK
// requires the apiKey, projectId and appId even though the App Check token is
// what authenticates the request.
const FIREBASE_API_KEY =
  process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "AIzaSyBGaDhXUnmMfYsjxK9Jh5Tk3vGn78mum3U";
const FIREBASE_PROJECT_ID =
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || process.env.GCLOUD_PROJECT || "creeda-va";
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
  const adminApp = admin.apps.length > 0 ? admin.app() : admin.initializeApp();
  const { token, ttlMillis } = await admin.appCheck(adminApp).createToken(FIREBASE_APP_ID);
  const serverApp = initializeServerApp(
    { apiKey: FIREBASE_API_KEY, projectId: FIREBASE_PROJECT_ID, appId: FIREBASE_APP_ID },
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

export async function firebaseAIModel(model: string): Promise<GenerativeModel> {
  return getGenerativeModel(await getServerAI(), { model });
}

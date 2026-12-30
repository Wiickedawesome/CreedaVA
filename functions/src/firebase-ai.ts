import { getApp, getApps, initializeApp } from "firebase/app";
import { getAI, getGenerativeModel, GoogleAIBackend } from "firebase/ai";

const app =
  getApps().length > 0
    ? getApp()
    : initializeApp({
        apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
        projectId: process.env.GCLOUD_PROJECT,
      });

const ai = getAI(app, { backend: new GoogleAIBackend() });

export function firebaseAIModel(model: string) {
  return getGenerativeModel(ai, { model });
}

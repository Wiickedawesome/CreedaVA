import { getApp, getApps, initializeApp } from "firebase/app";
import {
  getAI,
  getGenerativeModel,
  GoogleAIBackend,
  type GenerativeModel,
  type ModelParams,
} from "firebase/ai";

let modelInstance: ReturnType<typeof getAI> | null = null;

function getFirebaseAI() {
  if (modelInstance) return modelInstance;

  const app =
    getApps().length > 0
      ? getApp()
      : initializeApp({
          apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
          projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
          appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
        });

  modelInstance = getAI(app, { backend: new GoogleAIBackend() });
  return modelInstance;
}

export function firebaseAIModel(
  model: string,
  params: Omit<ModelParams, "model"> = {},
): GenerativeModel {
  return getGenerativeModel(getFirebaseAI(), { ...params, model });
}

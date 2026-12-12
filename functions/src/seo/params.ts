/**
 * Shared function params.
 *
 * Declared once so every function that can reach the Gemini-backed skills
 * binds the same `SecretParam` instance.
 */

import { defineSecret } from "firebase-functions/params";

export const GEMINI_API_KEY = defineSecret("GEMINI_API_KEY");

/**
 * Unsplash read access, used by the content writer to source a unique cover and
 * body images per post. The Next app already uses this secret through
 * `apphosting.yaml`; functions need their own binding because a function only
 * sees the secrets named in its `secrets: [...]` list.
 */
export const UNSPLASH_ACCESS_KEY = defineSecret("UNSPLASH_ACCESS_KEY");

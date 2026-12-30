/**
 * Unsplash read access, used by the content writer to source a unique cover and
 * body images per post. The Next app already uses this secret through
 * `apphosting.yaml`; functions need their own binding because a function only
 * sees the secrets named in its `secrets: [...]` list.
 */
import { defineSecret } from "firebase-functions/params";

export const UNSPLASH_ACCESS_KEY = defineSecret("UNSPLASH_ACCESS_KEY");

/**
 * Storage-rules check.
 *
 * Runs against the emulators via `npm run smoke:emulator:storage-rules`
 * (wrapped by run-emulator-smoke.mjs, which supplies the host env vars).
 *
 * Why this exists: `storage.rules` was changed to let signed-in non-admins
 * upload forum attachments. "The emulator started, so the rules compile" says
 * nothing about whether it *decides* correctly — and the bug being fixed was
 * silent (the client only logged to the console), so a compile check would have
 * missed it a second time.
 *
 * Every assertion below uploads or downloads real bytes as a real authenticated
 * user, so the rules engine actually evaluates. Plain fetch, no dependencies.
 */

const PROJECT = process.env.GCLOUD_PROJECT || "demo-creeda-va";
const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9098";
const STORAGE_HOST = process.env.FIREBASE_STORAGE_EMULATOR_HOST || "127.0.0.1:9199";
const API_KEY = "fake-api-key";

// Must match FIREBASE_CONFIG.storageBucket in run-emulator-smoke.mjs.
const BUCKET = `${PROJECT}.appspot.com`;
const STORAGE_BASE = `http://${STORAGE_HOST}/v0/b/${BUCKET}/o`;
const AUTH_BASE = `http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1`;

/** Smallest valid PNG: a 1×1 transparent image. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

const results = [];

function record(name, expected, actual) {
  const ok = expected === actual;
  results.push({ name, expected, actual, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}  (expected ${expected}, got ${actual})`);
}

async function signUp(email) {
  const res = await fetch(`${AUTH_BASE}/accounts:signUp?key=${API_KEY}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email,
      password: "test-password-123",
      returnSecureToken: true,
    }),
  });
  if (!res.ok) {
    throw new Error(`signUp ${email} failed: ${res.status} ${await res.text()}`);
  }
  const body = await res.json();
  return { uid: body.localId, token: body.idToken };
}

/**
 * Mark an emulator account as email-verified.
 *
 * `isAdmin()` requires `email_verified == true`, and a fresh emulator user is
 * unverified. `Authorization: Bearer owner` is the Auth emulator's admin
 * bypass — it exists only in the emulator, so this cannot mask a production
 * problem.
 */
async function verifyEmail(uid) {
  const res = await fetch(`${AUTH_BASE}/accounts:update?key=${API_KEY}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer owner" },
    body: JSON.stringify({ localId: uid, emailVerified: true }),
  });
  if (!res.ok) {
    throw new Error(`verifyEmail failed: ${res.status} ${await res.text()}`);
  }
}

async function signIn(email) {
  const res = await fetch(`${AUTH_BASE}/accounts:signInWithPassword?key=${API_KEY}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email,
      password: "test-password-123",
      returnSecureToken: true,
    }),
  });
  if (!res.ok) {
    throw new Error(`signIn ${email} failed: ${res.status} ${await res.text()}`);
  }
  const body = await res.json();
  return body.idToken;
}

/**
 * Upload bytes and return the HTTP status.
 *
 * `token` null means no Authorization header, i.e. an anonymous visitor.
 */
async function upload(path, { token, contentType = "image/png", body = PNG } = {}) {
  const res = await fetch(`${STORAGE_BASE}?name=${encodeURIComponent(path)}`, {
    method: "POST",
    headers: {
      "Content-Type": contentType,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body,
  });
  // Drain so the socket is released; the body itself is not needed.
  await res.text();
  return res.status;
}

async function download(path, { token } = {}) {
  const res = await fetch(`${STORAGE_BASE}/${encodeURIComponent(path)}?alt=media`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  await res.text();
  return res.status;
}

async function run() {
  console.log(`Running storage-rules check against ${STORAGE_BASE}`);

  const poster = await signUp("poster@example.com");
  const other = await signUp("other@example.com");

  const admin = await signUp("admin@creedava.com");
  await verifyEmail(admin.uid);
  // The token minted at sign-up predates the verification claim, so sign in
  // again to get one that carries `email_verified: true`.
  admin.token = await signIn("admin@creedava.com");

  const posterPath = `forum/new/${poster.uid}/1700000000000_photo.png`;

  // ─── The bug being fixed ───────────────────────────

  record(
    "signed-in non-admin can upload a forum attachment",
    200,
    await upload(posterPath, { token: poster.token }),
  );

  record(
    "anonymous visitor cannot upload a forum attachment",
    403,
    await upload(`forum/new/${poster.uid}/1700000000001_anon.png`, {}),
  );

  // ─── Isolation between posters ─────────────────────

  record(
    "a poster cannot upload into another poster's folder",
    403,
    await upload(`forum/new/${other.uid}/1700000000002_other.png`, {
      token: poster.token,
    }),
  );

  record(
    "a poster cannot overwrite another poster's object",
    403,
    await upload(posterPath, { token: other.token }),
  );

  // ─── Validation still holds ────────────────────────

  record(
    "non-image content type is rejected",
    403,
    await upload(`forum/new/${poster.uid}/1700000000003_evil.html`, {
      token: poster.token,
      contentType: "text/html",
      body: Buffer.from("<script>alert(1)</script>"),
    }),
  );

  record(
    "over 10 MB is rejected",
    403,
    await upload(`forum/new/${poster.uid}/1700000000004_big.png`, {
      token: poster.token,
      body: Buffer.alloc(10 * 1024 * 1024 + 1),
    }),
  );

  // ─── Admin-only surfaces stay admin-only ───────────

  record(
    "non-admin cannot upload to blog/",
    403,
    await upload("blog/post-1/hero.png", { token: poster.token }),
  );

  record(
    "non-admin cannot upload into an existing thread folder",
    403,
    await upload("forum/thread-abc/1700000000005_photo.png", { token: poster.token }),
  );

  record(
    "admin can upload to blog/",
    200,
    await upload("blog/post-1/hero.png", { token: admin.token }),
  );

  // The admin forum page still uploads to the flat `forum/new/<file>` path (it
  // has no reason to use the uid-scoped form). That path no longer matches the
  // non-admin rule, so this proves the parent `isAdmin()` grant still covers it.
  record(
    "admin can still upload to the flat forum/new path",
    200,
    await upload("forum/new/1700000000006_admin.png", { token: admin.token }),
  );

  // ─── Reading ───────────────────────────────────────

  record("forum images are publicly readable", 200, await download(posterPath, {}));

  record(
    "blog images are publicly readable",
    200,
    await download("blog/post-1/hero.png", {}),
  );

  const failed = results.filter((r) => !r.ok);
  console.log(
    `\n${results.length - failed.length}/${results.length} assertions passed`,
  );
  if (failed.length > 0) {
    throw new Error(`${failed.length} storage-rules assertion(s) failed`);
  }
}

run().catch((error) => {
  console.error("Storage rules check failed:", error.message);
  process.exit(1);
});

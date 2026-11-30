/**
 * Upload browser source maps so Crashlytics stack traces de-minify.
 *
 * Usage: `npm run crashlytics:sourcemaps`
 *
 * Why this is not part of `npm run build`:
 * App Hosting builds remotely from a git push, with no Firebase CLI credentials
 * and no access to this machine. A `firebase crashlytics:sourcemap:upload` step
 * in `build` would either no-op silently or fail the deploy — so the documented
 * "put it in the build script" recipe cannot work here.
 *
 * Why maps are deleted afterwards:
 * `productionBrowserSourceMaps` writes `.js.map` files into `.next/static/**`,
 * and App Hosting serves that directory publicly. Leaving them would publish the
 * application source. `next.config.mjs` therefore enables the feature only when
 * `CRASHLYTICS_SOURCE_MAPS=true`, which no deployed build sets — and this script
 * deletes the files too, so a local `.next` cannot leak them either.
 *
 * Run it on the commit that is deployed. Next content-hashes its bundles, so the
 * upload keys off those hashes; a map built from different source will not match
 * the frames in a report.
 */

import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";

const PROJECT_ID = "creeda-va";
const APP_ID = "1:53722795216:web:18065a250c22647774a2d5";
const FIREBASE_TOOLS = "firebase-tools@15.35.0";
const NEXT_DIR = ".next";

function readVersion() {
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  if (!pkg.version) throw new Error("package.json has no version field");
  return pkg.version;
}

function run(command, args, env = {}) {
  console.log(`\n$ ${command} ${args.join(" ")}`);
  execFileSync(command, args, {
    stdio: "inherit",
    env: { ...process.env, ...env },
  });
}

/** Recursively collect `.js.map` files under a directory. */
function findSourceMaps(dir, found = []) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return found;
  }
  for (const entry of entries) {
    const path = join(dir, entry);
    const stats = statSync(path);
    if (stats.isDirectory()) findSourceMaps(path, found);
    else if (entry.endsWith(".js.map")) found.push(path);
  }
  return found;
}

const version = readVersion();
console.log(`Uploading source maps for ${PROJECT_ID} at version ${version}`);

run("npm", ["run", "build"], { CRASHLYTICS_SOURCE_MAPS: "true" });

// Only `.next/static` is the browser bundle — that is the directory App Hosting
// serves publicly, and the only place `productionBrowserSourceMaps` writes to.
// Next emits server-side maps regardless (measured: 447 of them in a default
// build), so checking the whole `.next` would pass even if the flag did nothing.
const browserMaps = findSourceMaps(".next/static");
if (browserMaps.length === 0) {
  throw new Error(
    "No browser source maps under .next/static — CRASHLYTICS_SOURCE_MAPS did not take effect.",
  );
}
console.log(`\nBuilt ${browserMaps.length} browser source map file(s).`);

// `--app-version` must equal what the client reports, or Crashlytics cannot
// associate a map with the report. The SDK sends `APP_VERSION` from
// lib/constants/version.ts, which defaults to this same package.json version.
// The CLI's own default is the git commit hash, which would never match.
run("npx", [
  "-y",
  FIREBASE_TOOLS,
  "crashlytics:sourcemap:upload",
  "--project",
  PROJECT_ID,
  "--app",
  APP_ID,
  "--app-version",
  version,
  "--clean",
  NEXT_DIR,
]);

// Belt and braces: `--clean` is documented to remove them, but a silent miss
// here publishes source code, so verify rather than trust.
const remaining = findSourceMaps(NEXT_DIR);
if (remaining.length > 0) {
  console.warn(
    `\n${remaining.length} source map(s) survived --clean; deleting them so they cannot be served.`,
  );
  for (const path of remaining) rmSync(path, { force: true });
}

const finalCheck = findSourceMaps(NEXT_DIR);
if (finalCheck.length > 0) {
  throw new Error(`${finalCheck.length} source map(s) still present in ${NEXT_DIR}`);
}

// The one that matters: nothing shippable may still contain a map.
const stillServable = findSourceMaps(".next/static");
if (stillServable.length > 0) {
  throw new Error(
    `${stillServable.length} source map(s) remain under .next/static and would be served publicly.`,
  );
}

console.log("\nSource maps uploaded and removed from the local build.");

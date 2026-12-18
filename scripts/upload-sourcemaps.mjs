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
 * Why two builds (added 2026-12-18):
 * The 2026-12-16 note recorded a "chunk-name mismatch": maps built with source
 * maps on were named differently from the deployed chunks, so Crashlytics could
 * not match them. Re-measured, the mismatch was NOT caused by source maps —
 * it was the build environment. Three things differ between an App Hosting
 * build and a plain local build, and each one changes client chunk hashes:
 *
 *   1. App Hosting sets the NEXT_PUBLIC_* variables from `apphosting.yaml`
 *      (`.env.local` here has a different NEXT_PUBLIC_ENABLE_APP_CHECK and
 *      NEXT_PUBLIC_RECAPTCHA_ENTERPRISE_SITE_KEY, and an empty VAPID key).
 *   2. App Hosting injects `__FIREBASE_DEFAULTS__` into `@firebase/util`'s
 *      postinstall stub — the live bundle inlines the web app config.
 *   3. App Hosting disables the Next image optimizer unless the config sets
 *      `images.unoptimized` to false (docs: "built-in Next.js image optimization
 *      is disabled on App Hosting unless you explicitly set images.unoptimized
 *      to false"). `CRASHLYTICS_BUILD_MATCH=true` makes next.config.mjs set
 *      `unoptimized: true` for these builds only.
 *
 * With those three replicated, the flag-off local build's chunk names match the
 * live site exactly (measured 2026-12-18: 90/90 home chunks, 27/27 across the
 * marketing pages). Turning source maps on still renames every chunk (the
 * `//# sourceMappingURL=` line is part of the hashed content) and can change
 * which modules a chunk includes, so the script:
 *
 *   build 1 — matching env, maps OFF → the chunk names production serves
 *   build 2 — matching env, maps ON  → the .js.map files
 *   pair the two builds chunk-by-chunk (content match, then an alignment that
 *       tolerates minifier renames and `e.i(47167)` include differences)
 *   translate each map's generated positions into the deployed chunk's columns
 *   stage `<deployed-name>.js` + `<deployed-name>.js.map` and upload that
 *
 * A chunk whose two builds cannot be aligned is skipped and named in the
 * output rather than uploading a map that does not match.
 *
 * Auth: the upload runs the Firebase CLI, which must act as an account with
 * access to creeda-va (the machine's global login is info@guianegocios.net and
 * gets 403). See "Upload source maps" in docs/dev/PRODUCTION_RUNBOOK.md for
 * the `GOOGLE_APPLICATION_CREDENTIALS` + `XDG_CONFIG_HOME` invocation used on
 * 2026-12-18.
 */

import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const PROJECT_ID = "creeda-va";
const APP_ID = "1:53722795216:web:18065a250c22647774a2d5";
const FIREBASE_TOOLS = "firebase-tools@15.35.0";
const NEXT_DIR = ".next";
const CHUNKS_DIR = ".next/static/chunks";

/** `@firebase/util`'s stub that App Hosting rewrites with the web app config. */
const FIREBASE_POSTINSTALL_FILES = [
  "node_modules/@firebase/util/dist/postinstall.mjs",
  "node_modules/@firebase/util/dist/postinstall.js",
];

function readVersion() {
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  if (!pkg.version) throw new Error("package.json has no version field");
  return pkg.version;
}

function run(command, args, { env = {}, cwd } = {}) {
  console.log(`\n$ ${command} ${args.join(" ")}`);
  execFileSync(command, args, {
    stdio: "inherit",
    cwd,
    env: { ...process.env, ...env },
  });
}

function unquote(value) {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

/** The `value:` entries of apphosting.yaml's `env:` block. */
export function readAppHostingEnv(yaml = readFileSync("apphosting.yaml", "utf8")) {
  const env = {};
  let inEnv = false;
  let current = null;

  for (const line of yaml.split("\n")) {
    if (/^\S/.test(line)) {
      inEnv = line.startsWith("env:");
      current = null;
      continue;
    }
    if (!inEnv) continue;

    const variable = line.match(/^\s*-\s*variable:\s*(\S+)/);
    if (variable) {
      current = variable[1];
      continue;
    }
    if (!current) continue;

    const value = line.match(/^\s+value:\s*(.*)$/);
    if (value) {
      env[current] = unquote(value[1]);
      current = null;
      continue;
    }
    if (/^\s+secret:/.test(line)) current = null;
  }

  return env;
}

/**
 * The `__FIREBASE_DEFAULTS__` object App Hosting bakes into `@firebase/util`.
 * Built from the public app config the site already ships (apphosting.yaml);
 * `databaseURL` is the project's default Realtime Database URL, as measured in
 * the deployed bundle.
 */
export function firebaseDefaults(hostingEnv) {
  const projectId = hostingEnv.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? "";
  return {
    config: {
      apiKey: hostingEnv.NEXT_PUBLIC_FIREBASE_API_KEY ?? "",
      appId: hostingEnv.NEXT_PUBLIC_FIREBASE_APP_ID ?? "",
      authDomain: hostingEnv.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ?? "",
      databaseURL: `https://${projectId}-default-rtdb.firebaseio.com`,
      messagingSenderId: hostingEnv.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ?? "",
      projectId,
      storageBucket: hostingEnv.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ?? "",
    },
    emulatorHosts: {},
  };
}

/** Point @firebase/util at the defaults object; returns a restore function. */
function patchFirebasePostinstall(defaults) {
  const literal = `(${JSON.stringify(defaults)})`;
  const [esmFile, cjsFile] = FIREBASE_POSTINSTALL_FILES;
  const replacement = {
    [esmFile]:
      `const getDefaultsFromPostinstall = () => ${literal};\n` +
      `export { getDefaultsFromPostinstall };\n`,
    [cjsFile]:
      `'use strict';\n` +
      `Object.defineProperty(exports, '__esModule', { value: true });\n` +
      `exports.getDefaultsFromPostinstall = () => ${literal};\n`,
  };

  const originals = new Map();
  for (const file of FIREBASE_POSTINSTALL_FILES) {
    originals.set(file, readFileSync(file, "utf8"));
  }
  for (const [file, text] of Object.entries(replacement)) writeFileSync(file, text);

  return () => {
    for (const [file, text] of originals) writeFileSync(file, text);
  };
}

/** Read every `.js` chunk in a directory as stem → contents. */
export function readChunks(dir) {
  const chunks = new Map();
  for (const name of readdirSync(dir)) {
    if (name.endsWith(".js")) {
      chunks.set(name.slice(0, -3), readFileSync(join(dir, name), "utf8"));
    }
  }
  return chunks;
}

/** Drop the `//# sourceMappingURL=` trailer and trailing whitespace. */
export function stripComment(text) {
  return text.replace(/\n+\/\/# sourceMappingURL=[^\n]*$/, "").replace(/\s+$/, "");
}

function sourceMappingUrl(text) {
  const match = text.match(/\/\/# sourceMappingURL=([^\n]+)\s*$/);
  return match ? match[1].trim() : null;
}

// ── Chunk pairing between the two builds ─────────────────────────────────

const STEM_RUN = /[A-Za-z0-9_-]{13}/g;
const IDENTIFIER_RUN = /[A-Za-z_$][\w$]*/g;

/**
 * Key used to pair a map-build chunk with the chunk production serves.
 *
 * Chunk references already paired get distinct markers (so two chunks that
 * differ only in which chunk they import stay distinct); any other 13-char
 * chunk stem becomes a shared placeholder; minified identifiers fold to `_`
 * so a rename does not matter. Chunks that differ by an `e.i(47167)` include do
 * not match here and are left for `pairByAlignment`.
 */
function pairingKey(text, side, pairsList) {
  let out = stripComment(text);
  pairsList.forEach(([onStem, offStem], index) => {
    const stem = side === "on" ? onStem : offStem;
    out = out.split(stem).join(String.fromCharCode(0xe000 + index));
  });
  out = out.replace(STEM_RUN, "\u0002");
  return out.replace(IDENTIFIER_RUN, "_");
}

/**
 * Pair chunks whose content matches (after folding stems and identifiers).
 * Runs in rounds so a chunk that references an already-paired chunk name can
 * use that identity instead of a placeholder.
 */
export function pairByContent(onChunks, offChunks) {
  const pairs = new Map();
  for (let round = 0; round < 20; round += 1) {
    const pairsList = [...pairs];
    const pairedOff = new Set(pairs.values());

    const keyToStem = (chunks, side, skip) => {
      const keys = new Map();
      for (const [stem, text] of chunks) {
        if (skip(stem)) continue;
        const key = pairingKey(text, side, pairsList);
        keys.set(key, keys.has(key) ? null : stem); // null = ambiguous
      }
      return keys;
    };

    const onKeys = keyToStem(onChunks, "on", (stem) => pairs.has(stem));
    const offKeys = keyToStem(offChunks, "off", (stem) => pairedOff.has(stem));

    let added = 0;
    for (const [key, on] of onKeys) {
      if (!on) continue;
      const off = offKeys.get(key);
      if (off) {
        pairs.set(on, off);
        added += 1;
      }
    }
    if (added === 0) break;
  }
  return pairs;
}

/**
 * Walk the map-build chunk (`a`) and the deployed chunk (`b`) side by side.
 * Tolerates the three differences measured between the builds:
 *   - an `e.i(47167),` / `e.i(47167);` include present in only one of them;
 *   - a chunk-name reference (13-char opaque stem) pointing at different names;
 *   - same-length minifier renames (`p` → `g`) inside identifiers.
 * Returns the events needed to translate `a` offsets into `b` offsets, or
 * null when the two do not line up.
 */
export function alignChunks(a, b) {
  const events = [];
  let ai = 0;
  let bi = 0;

  while (ai < a.length && bi < b.length) {
    if (a.startsWith("static/chunks/", ai) && b.startsWith("static/chunks/", bi)) {
      ai += 13 + 13;
      bi += 13 + 13;
      continue;
    }
    if (b.startsWith("e.i(47167),", bi) || b.startsWith("e.i(47167);", bi)) {
      events.push({ ai, delta: 11 });
      bi += 11;
      continue;
    }
    if (a.startsWith("e.i(47167),", ai) || a.startsWith("e.i(47167);", ai)) {
      events.push({ ai: ai + 11, delta: -11 });
      ai += 11;
      continue;
    }
    if (a[ai] === b[bi]) {
      ai += 1;
      bi += 1;
      continue;
    }

    // Same-length minifier rename: both characters are identifier characters,
    // or the streams resync within one or two characters.
    const bothWord = /[A-Za-z0-9_$]/.test(a[ai]) && /[A-Za-z0-9_$]/.test(b[bi]);
    const resyncs =
      a.slice(ai + 1, ai + 13) === b.slice(bi + 1, bi + 13) ||
      a.slice(ai + 2, ai + 14) === b.slice(bi + 2, bi + 14);
    if (bothWord || resyncs) {
      ai += 1;
      bi += 1;
      continue;
    }
    return null;
  }

  if (ai !== a.length || bi !== b.length) return null;
  return events;
}

/**
 * Pair whatever `pairByContent` left over by walking the contents. Returns
 * `(stem → events)` for the pairs it added; `pairs` is extended in place.
 */
export function pairByAlignment(onChunks, offChunks, pairs) {
  const takenOff = new Set(pairs.values());
  const unpairedOn = [...onChunks.keys()].filter((stem) => !pairs.has(stem));
  const unpairedOff = [...offChunks.keys()].filter((stem) => !takenOff.has(stem));
  const eventsByChunk = new Map();

  for (const on of unpairedOn) {
    const a = stripComment(onChunks.get(on));
    const candidates = [];

    for (const off of unpairedOff) {
      if (takenOff.has(off)) continue;
      const b = stripComment(offChunks.get(off));
      if (Math.abs(b.length - a.length) > 400) continue;
      const events = alignChunks(a, b);
      if (!events) continue;
      const moved = events.reduce((sum, event) => sum + event.delta, 0);
      if (a.length + moved !== b.length) continue;
      candidates.push({ off, events });
    }

    if (candidates.length === 1) {
      const { off, events } = candidates[0];
      pairs.set(on, off);
      takenOff.add(off);
      eventsByChunk.set(on, events);
    }
  }
  return eventsByChunk;
}

// ── Source map VLQ decode / encode ───────────────────────────────────────

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const BASE64_INDEX = new Map([...BASE64].map((char, index) => [char, index]));

function decodeVlq(segment) {
  const values = [];
  let value = 0;
  let shift = 0;
  for (const char of segment) {
    const digit = BASE64_INDEX.get(char);
    if (digit === undefined) throw new Error(`Bad VLQ character: ${char}`);
    value += (digit & 31) << shift;
    if (digit & 32) {
      shift += 5;
      continue;
    }
    values.push(value & 1 ? -(value >> 1) : value >> 1);
    value = 0;
    shift = 0;
  }
  return values;
}

function encodeVlq(value) {
  let vlq = value < 0 ? (-value << 1) | 1 : value << 1;
  let out = "";
  do {
    let digit = vlq & 31;
    vlq >>>= 5;
    if (vlq > 0) digit |= 32;
    out += BASE64[digit];
  } while (vlq > 0);
  return out;
}

/** Decode `mappings` into absolute segments. */
export function decodeMappings(mappings) {
  const segments = [];
  let source = 0;
  let originalLine = 0;
  let originalColumn = 0;
  let name = 0;

  const lines = mappings.split(";");
  for (let line = 0; line < lines.length; line += 1) {
    if (!lines[line]) continue;
    let column = 0;
    for (const part of lines[line].split(",")) {
      if (!part) continue;
      const values = decodeVlq(part);
      column += values[0];
      if (values.length === 1) {
        segments.push({ line, column });
        continue;
      }
      source += values[1];
      originalLine += values[2];
      originalColumn += values[3];
      const segment = { line, column, source, originalLine, originalColumn };
      if (values.length >= 5) {
        name += values[4];
        segment.name = name;
      }
      segments.push(segment);
    }
  }
  return segments;
}

/** Re-encode absolute segments (expected in line/column order). */
export function encodeMappings(segments) {
  const lines = [];
  for (const segment of segments) {
    while (lines.length <= segment.line) lines.push([]);
    lines[segment.line].push(segment);
  }
  let source = 0;
  let originalLine = 0;
  let originalColumn = 0;
  let name = 0;

  return lines
    .map((lineSegments) => {
      let column = 0;
      return lineSegments
        .map((segment) => {
          const values = [segment.column - column];
          column = segment.column;
          if (segment.source !== undefined) {
            values.push(
              segment.source - source,
              segment.originalLine - originalLine,
              segment.originalColumn - originalColumn,
            );
            source = segment.source;
            originalLine = segment.originalLine;
            originalColumn = segment.originalColumn;
          }
          if (segment.name !== undefined) {
            values.push(segment.name - name);
            name = segment.name;
          }
          return values.map(encodeVlq).join("");
        })
        .join(",");
    })
    .join(";");
}

function lineStarts(text) {
  const starts = [0];
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === "\n") starts.push(index + 1);
  }
  return starts;
}

function lineAt(starts, offset) {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (starts[mid] <= offset) low = mid;
    else high = mid - 1;
  }
  return low;
}

/** Map an offset in the map-build chunk to the matching offset in the deployed chunk. */
function makeOffsetTranslator(events) {
  return (offset) => {
    let moved = offset;
    for (const event of events) {
      if (event.ai > offset) break;
      moved += event.delta;
    }
    return moved;
  };
}

/**
 * Rewrite a map so its generated positions point into the deployed chunk:
 * `a` is the map-build chunk, `b` the deployed one, `events` what
 * `alignChunks(a, b)` returned.
 */
export function translateMap(map, a, b, events) {
  if (events.length === 0) return map;

  const startsA = lineStarts(a);
  const startsB = lineStarts(b);
  const translate = makeOffsetTranslator(events);

  const segments = decodeMappings(map.mappings).map((segment) => {
    const offsetB = translate(startsA[segment.line] + segment.column);
    const line = lineAt(startsB, offsetB);
    return { ...segment, line, column: offsetB - startsB[line] };
  });

  return { ...map, mappings: encodeMappings(segments) };
}

/** Share of mapped positions that land on the same character in both chunks. */
export function alignmentCoverage(a, b, events, map) {
  const startsA = lineStarts(a);
  const translate = makeOffsetTranslator(events);
  let checked = 0;
  let same = 0;
  for (const segment of decodeMappings(map.mappings)) {
    const offset = startsA[segment.line] + segment.column;
    checked += 1;
    if (a[offset] === b[translate(offset)]) same += 1;
  }
  return checked === 0 ? 1 : same / checked;
}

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

// ── Main ─────────────────────────────────────────────────────────────────

function main() {
  const version = readVersion();
  console.log(`Uploading source maps for ${PROJECT_ID} at version ${version}`);

  const hostingEnv = readAppHostingEnv();
  const buildEnv = {
    ...hostingEnv,
    // next.config.mjs: images.unoptimized = true, as App Hosting builds have.
    CRASHLYTICS_BUILD_MATCH: "true",
  };

  let deployedChunks;
  let mappedChunks;
  let pairs;
  let eventsByChunk;

  const restorePostinstall = patchFirebasePostinstall(firebaseDefaults(hostingEnv));
  try {
    // 1. The build production actually runs: no source maps, same env.
    run("npm", ["run", "build"], { env: { ...buildEnv, CRASHLYTICS_SOURCE_MAPS: "" } });
    deployedChunks = readChunks(CHUNKS_DIR);
    console.log(`\nDeployed-name build: ${deployedChunks.size} chunk(s).`);

    // 2. The same build with source maps on.
    run("npm", ["run", "build"], {
      env: { ...buildEnv, CRASHLYTICS_SOURCE_MAPS: "true" },
    });
    mappedChunks = readChunks(CHUNKS_DIR);
    console.log(`\nMap build: ${mappedChunks.size} chunk(s).`);

    pairs = pairByContent(mappedChunks, deployedChunks);
    eventsByChunk = pairByAlignment(mappedChunks, deployedChunks, pairs);
    console.log(
      `\nPaired ${pairs.size}/${mappedChunks.size} chunk(s) with the deployed names.`,
    );
  } finally {
    restorePostinstall();
  }

  const staging = mkdtempSync(join(tmpdir(), "crashlytics-maps-"));
  const stagedChunks = join(staging, ".next", "static", "chunks");
  mkdirSync(stagedChunks, { recursive: true });

  let staged = 0;
  const skipped = [];

  for (const [onStem, content] of mappedChunks) {
    const mapName = sourceMappingUrl(content);
    if (!mapName) continue;

    const mapPath = join(CHUNKS_DIR, mapName);
    const offStem = pairs.get(onStem);
    if (!existsSync(mapPath) || !offStem) {
      skipped.push(`${onStem} (${offStem ? "map missing" : "no deployed twin"})`);
      continue;
    }

    const a = stripComment(content);
    const b = stripComment(deployedChunks.get(offStem) ?? "");
    const events = eventsByChunk.get(onStem) ?? [];
    if (a.length + events.reduce((sum, e) => sum + e.delta, 0) !== b.length) {
      skipped.push(`${onStem} → ${offStem} (lengths differ)`);
      continue;
    }

    const map = JSON.parse(readFileSync(mapPath, "utf8"));
    // Aligned pairs had positions moved, so check that the translation landed
    // on the deployed text. Content-paired pairs share their byte layout and
    // need no check (renamed identifiers lower this number harmlessly).
    if (events.length > 0) {
      const land = alignmentCoverage(a, b, events, map);
      if (land < 0.9) {
        skipped.push(`${onStem} → ${offStem} (alignment ${(land * 100).toFixed(1)}%)`);
        continue;
      }
    }

    writeFileSync(
      join(stagedChunks, `${offStem}.js`),
      `${b}\n\n//# sourceMappingURL=${offStem}.js.map\n`,
    );
    writeFileSync(
      join(stagedChunks, `${offStem}.js.map`),
      JSON.stringify(translateMap(map, a, b, events)),
    );
    staged += 1;
  }

  console.log(`\nStaged ${staged} map(s) under the deployed chunk names.`);
  if (skipped.length > 0) {
    console.warn(`Skipped ${skipped.length} chunk(s):`);
    for (const name of skipped) console.warn(`  - ${name}`);
  }

  try {
    run(
      "npx",
      [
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
        ".next",
      ],
      { cwd: staging },
    );
  } catch (err) {
    console.error(
      "\nThe upload failed. A 403 means the Firebase CLI login has no access to " +
        `${PROJECT_ID} — see "Upload source maps" in docs/dev/PRODUCTION_RUNBOOK.md ` +
        "for the GOOGLE_APPLICATION_CREDENTIALS + XDG_CONFIG_HOME workaround.",
    );
    throw err;
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }

  // Belt and braces: no map may survive inside .next where App Hosting would
  // serve it.
  for (const path of findSourceMaps(NEXT_DIR)) {
    console.warn(`\nDeleting a leftover source map: ${path}`);
    rmSync(path, { force: true });
  }
  const leftover = findSourceMaps(NEXT_DIR);
  if (leftover.length > 0) {
    throw new Error(`${leftover.length} source map(s) still present in ${NEXT_DIR}`);
  }

  console.log("\nSource maps uploaded and removed from the local build.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}

/**
 * Site quality gate: broken links, AI discovery, and Lighthouse.
 *
 * Expects a production build (`.next/BUILD_ID`) and starts `npm run start`
 * itself, so CI does not need a long-lived server step. Internal links are
 * crawled; external URLs are skipped to keep the check deterministic.
 */

import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { LinkChecker, LinkState } from "linkinator";
import { checkAiDiscovery } from "./check-ai-discovery.mjs";

const PORT = process.env.QUALITY_PORT || "3100";
const BASE_URL = `http://localhost:${PORT}`;
const READY_TIMEOUT_MS = 90_000;
const LHCI_TIMEOUT_MS = 360_000;
const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
const serverOutput = [];
let activeChild = null;

function fail(message) {
  throw new Error(message);
}

function logServerOutput() {
  if (serverOutput.length === 0) return;
  console.error("--- server output ---");
  for (const line of serverOutput.slice(-40)) console.error(line);
}

function killTree(child, signal = "SIGKILL") {
  if (!child.pid) return;
  try {
    if (process.platform === "win32") child.kill(signal);
    else process.kill(-child.pid, signal);
  } catch {
    // Already gone.
  }
}

function runCommand(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: "inherit",
      env: { ...process.env, ...options.env },
      // A process group lets the timeout kill Lighthouse's Chrome children too,
      // instead of leaving them holding the output pipe open.
      detached: process.platform !== "win32",
      ...options.spawn,
    });
    activeChild = child;
    const timer = setTimeout(() => {
      killTree(child);
      reject(new Error(`${command} ${args.join(" ")} timed out`));
    }, options.timeoutMs ?? LHCI_TIMEOUT_MS);

    child.on("error", (error) => {
      clearTimeout(timer);
      activeChild = null;
      reject(error);
    });
    child.on("exit", (code, signal) => {
      clearTimeout(timer);
      activeChild = null;
      if (code === 0) resolve();
      else reject(new Error(`${command} ${args.join(" ")} failed (${signal ?? code})`));
    });
  });
}

async function waitForServer(server) {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) {
      logServerOutput();
      fail(`Server exited before becoming ready (code ${server.exitCode})`);
    }
    try {
      const response = await fetch(BASE_URL, { signal: AbortSignal.timeout(5_000) });
      if (response.ok) return;
    } catch {
      // Not ready yet.
    }
    await delay(1_000);
  }
  logServerOutput();
  fail(`Server did not become ready at ${BASE_URL} within ${READY_TIMEOUT_MS / 1000}s`);
}

function isServerDead(server) {
  return server.exitCode !== null || server.signalCode !== null;
}

async function stopServer(server) {
  if (!server || isServerDead(server)) return;

  // `npm run start` spawns `next start` as a grandchild. Killing only npm
  // leaves next-server holding the output pipes, which keeps this script
  // alive after all checks pass. Kill the whole process group instead.
  if (process.platform === "win32") server.kill("SIGTERM");
  else {
    try {
      process.kill(-server.pid, "SIGTERM");
    } catch {
      server.kill("SIGTERM");
    }
  }

  await Promise.race([once(server, "exit"), delay(5_000)]);

  if (!isServerDead(server)) {
    if (process.platform === "win32") server.kill("SIGKILL");
    else {
      try {
        process.kill(-server.pid, "SIGKILL");
      } catch {
        server.kill("SIGKILL");
      }
    }
  }

  server.stdout?.destroy();
  server.stderr?.destroy();
}

async function checkLinks() {
  const checker = new LinkChecker();
  const base = new URL(BASE_URL);

  checker.on("link", (result) => {
    if (result.state === LinkState.BROKEN) {
      console.error(`BROKEN ${result.status ?? "?"} ${result.url}`);
      if (result.parent) console.error(`  linked from ${result.parent}`);
    }
  });

  const result = await checker.check({
    path: BASE_URL,
    recurse: true,
    concurrency: 20,
    timeout: 15_000,
    retry: true,
    retryErrors: true,
    retryErrorsCount: 1,
    checkFragments: false,
    requireHttps: "off",
    linksToSkip: async (link) => {
      let url;
      try {
        url = new URL(link, BASE_URL);
      } catch {
        return true;
      }
      if (url.origin !== base.origin) return true;
      return /^\/(admin|login|api|share|satisfaction)(\/|$)/.test(url.pathname);
    },
  });

  const broken = result.links.filter((link) => link.state === LinkState.BROKEN);
  if (broken.length > 0) {
    fail(`Broken links: ${broken.length}`);
  }
  console.log(`Link check passed (${result.links.length} links)`);
}

async function main() {
  if (!existsSync(".next/BUILD_ID")) {
    fail("No production build found. Run `npm run build` before this check.");
  }

  const server = spawn(npmCommand, ["run", "start"], {
    stdio: ["ignore", "pipe", "pipe"],
    // Own process group so stopServer can take next-server down with npm.
    detached: process.platform !== "win32",
    env: { ...process.env, PORT, NEXT_TELEMETRY_DISABLED: "1" },
  });

  server.stdout.on("data", (chunk) => {
    for (const line of chunk.toString().split("\n")) {
      if (line.trim()) serverOutput.push(line.trim());
    }
  });
  server.stderr.on("data", (chunk) => {
    for (const line of chunk.toString().split("\n")) {
      if (line.trim()) serverOutput.push(line.trim());
    }
  });

  const shutdown = () => {
    if (activeChild) killTree(activeChild);
    void stopServer(server);
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);

  try {
    await waitForServer(server);
    await checkAiDiscovery(BASE_URL);
    await checkLinks();
    await runCommand(npmCommand, [
      "exec",
      "--",
      "lhci",
      "autorun",
      "--config=.lighthouserc.cjs",
    ], { env: { SITE_URL: BASE_URL } });
    console.log("Site quality checks passed");
  } finally {
    await stopServer(server);
  }
}

main().catch((error) => {
  console.error("Site quality checks failed:", error.message);
  process.exit(1);
});

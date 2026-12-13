/**
 * Kill a child process and everything it spawned.
 *
 * A single signal to the process group is not enough. `lhci` launches Chrome
 * through chrome-launcher, which can place the browser in its own group, so a
 * group-only kill leaves Lighthouse alive and holding the output pipes — the
 * gate then outlives its own timeout. Measured 2026-12-13: `lhci collect` was
 * still running 31s past a 360s budget and had to be killed by hand.
 *
 * This walks the real parent/child tree from the OS, signals leaves first, and
 * reports whether anything survived.
 */
import { execFileSync } from "node:child_process";

const isWindows = process.platform === "win32";

/** Direct children of every pid, from `ps`. Empty when `ps` is unavailable. */
function childrenByParent() {
  const map = new Map();
  let output;
  try {
    output = execFileSync("ps", ["-eo", "pid=,ppid="], { encoding: "utf8" });
  } catch {
    return map;
  }
  for (const line of output.split("\n")) {
    const [pid, ppid] = line.trim().split(/\s+/).map(Number);
    if (!pid || Number.isNaN(ppid)) continue;
    if (!map.has(ppid)) map.set(ppid, []);
    map.get(ppid).push(pid);
  }
  return map;
}

/** Every descendant of `pid`, deepest last. */
export function descendantsOf(pid) {
  const byParent = childrenByParent();
  const found = [];
  const queue = [pid];
  while (queue.length > 0) {
    for (const child of byParent.get(queue.shift()) ?? []) {
      found.push(child);
      queue.push(child);
    }
  }
  return found;
}

function signalPid(pid, signal) {
  try {
    process.kill(pid, signal);
    return true;
  } catch {
    // Already gone or not ours.
    return false;
  }
}

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Signal `child` and all of its descendants.
 *
 * The process group is signalled first because it is the cheapest way to reach
 * a whole tree; the per-pid pass then catches anything that left the group.
 */
export function signalTree(child, signal) {
  if (!child?.pid) return;
  if (isWindows) {
    child.kill(signal);
    return;
  }
  try {
    process.kill(-child.pid, signal);
  } catch {
    // Not a group leader, or already gone — the per-pid pass covers it.
  }
  // Deepest first so a parent cannot respawn a child mid-kill.
  for (const pid of descendantsOf(child.pid).reverse()) signalPid(pid, signal);
  signalPid(child.pid, signal);
}

/** True when every pid in `pids` has exited. */
function allDead(pids) {
  return pids.every((pid) => !isAlive(pid));
}

/**
 * Terminate `child` and its descendants, escalating to SIGKILL.
 *
 * The tree is snapshotted BEFORE the first signal: once the parent dies its
 * children are reparented to init, so walking the tree afterwards reports an
 * empty set even though the grandchildren are still running. That is the exact
 * failure this module exists to prevent, so it is not repeated here.
 *
 * Resolves once the tree is gone or the budget expires. Returns whether the
 * tree actually died, so callers can report a leak instead of assuming success.
 */
export async function killTree(child, { graceMs = 3_000, totalMs = 10_000 } = {}) {
  if (!child?.pid) return true;

  const tree = [child.pid, ...descendantsOf(child.pid)];
  signalTree(child, "SIGTERM");
  const startedAt = Date.now();

  while (Date.now() - startedAt < totalMs) {
    await new Promise((resolve) => setTimeout(resolve, 150));
    if (allDead(tree)) return true;
    if (Date.now() - startedAt >= graceMs) {
      signalTree(child, "SIGKILL");
      for (const pid of [...tree].reverse()) signalPid(pid, "SIGKILL");
    }
  }

  return allDead(tree);
}

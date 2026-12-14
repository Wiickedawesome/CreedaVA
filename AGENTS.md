<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Terminal rules — non-negotiable

A blocking terminal call hangs the entire session with no output. That has already cost hours here. These rules are not advisory.

**Never run these in blocking mode** (use an async/background call instead): `npm run dev`, `next dev`, `npm run test:watch`, `npm run test:ui`, `npm run test:e2e:ui`, `npm run smoke:emulator:*`, `firebase emulators:start`.

**Bound every blocking call.** Wrap it so it cannot outlive the turn:

```bash
source scripts/agent-terminal-log.sh
agent_run <command> [args...]
```

`agent_run` enforces a `timeout` (default 120s, override with `AGENT_CMD_TIMEOUT`) and appends one line — timestamp, duration, exit code, command — to `.agent-terminal-log` (gitignored). **Exit code `124` means the command hung**; read that file to identify exactly which command, instead of guessing.

**Pagers block forever.** Use `git --no-pager …`, and export `GIT_PAGER=cat` / `GH_PAGER=cat`.

**Never** run `git commit` without `-m`, never run `firebase deploy` / `firebase login` without a non-interactive flag, and never pipe an interactive command through `head` / `grep` / `tail`.

**Never** run `npx … @latest` in a blocking call — pin the version.

## Screenshots — OCR them, never claim to have "seen" them

A pasted image lands at `~/.config/Code/User/workspaceStorage/vscode-chat-images/*.png`.
An agent that cannot perceive image pixels must not say "reading it now" and then
describe what it assumes is there. Run the OCR helper and quote the real text:

```bash
scripts/ocr-screenshot.sh              # newest pasted screenshot
scripts/ocr-screenshot.sh --list       # all of them, newest first
scripts/ocr-screenshot.sh path/to.png  # a specific file
```

Requires `tesseract` (installed, 5.5.0). The output is the evidence; if the OCR text
does not answer the question, say so instead of guessing.

## A turn with no tool call does nothing

The agent loop ends the moment a response contains text and no tool call — the UI
then reports `Finished`, even if the text was "Reading your page now". Status labels
are not work. Call the tool first, then write prose about what it returned.

## CONDUCT — HARD RULES

These are the rules the user has had to repeat. They are not suggestions.

1. **ANSWER FIRST.** The literal answer to the user's question is the FIRST sentence.
   No preamble, no status report, no tool calls before it. Verify *after* stating the
   answer, not before. Leading with commands and trailing with the answer is a
   violation (failure #21, 2026-12-14).
2. **NEVER PRINT A SECRET VALUE.** Config / credential dumps print key NAMES and
   LENGTHS only — never a value: no password, key, token, or JSON blob. If a value
   reaches the screen, say so immediately and name the credential (failure #20,
   2026-12-14 — it cost the user a 3rd app-password rotation).
3. **TOOL CALL FIRST when the turn is an action.** Never end a turn on "I'll…",
   "reading now", a status label, or a promise. A turn with text and no tool call
   does nothing.
4. **FACTS FROM THIS TURN ONLY.** Every claim must be verified by a file read or a
   command result from this turn. "Not verified" beats a guess. Never invent a cause
   to make a diagnosis look complete (#18).
5. **FINISH THE JOB.** No dangling "open items". Close every item with evidence or
   say exactly what cannot be verified and why. A "completed job" means everything
   asked for is done, verified, committed, pushed (where applicable).
6. **REPORT PROBLEMS UNPROMPTED, with a severity label** (`blocker` / `should-fix` /
   `nice-to-have` / `cosmetic`). Never silently fix — propose and wait.
7. **TOTAL OWNERSHIP.** No delegation, no subagents without permission, no "someone
   should". If it needs doing, it is mine.

Full case history: `/memories/agent-conduct-failures.md` (21 documented failures).

### Standing user directives (CreedaVA)
- **Business Reviews / Google reviews: DO NOT MENTION again** — ignored for 6 months
  (until ~2027-06-14). Treat `Business Reviews: error` in sync logs as accepted noise.
- **Google Ads campaign `24623143338` stays PAUSED** (budget $1.50/day). Do not
  unpause without an unambiguous order from the user.
- Never handle credentials / passwords in chat. Never create billable resources
  without explicit permission.

#!/usr/bin/env bash
# Turn a pasted screenshot into text an agent can actually read.
#
# Why this exists: pasted images arrive as files under the VS Code chat image
# store. An agent that cannot perceive image pixels still needs the content, and
# claiming "I read your screenshot" without OCR is how silent failures happen.
# OCR gives verifiable text in one step.
#
# Usage:
#   scripts/ocr-screenshot.sh              # newest pasted image
#   scripts/ocr-screenshot.sh <file.png>   # a specific file
#   scripts/ocr-screenshot.sh --list       # list pasted images, newest first

set -euo pipefail

IMAGE_DIR="${VSCODE_CHAT_IMAGE_DIR:-$HOME/.config/Code/User/workspaceStorage/vscode-chat-images}"

if [[ "${1:-}" == "--list" ]]; then
  ls -1t "$IMAGE_DIR"/*.png 2>/dev/null || { echo "no pasted images in $IMAGE_DIR" >&2; exit 1; }
  exit 0
fi

target="${1:-}"
if [[ -z "$target" ]]; then
  target="$(ls -1t "$IMAGE_DIR"/*.png 2>/dev/null | head -1 || true)"
  if [[ -z "$target" ]]; then
    echo "no pasted images in $IMAGE_DIR" >&2
    exit 1
  fi
fi

if [[ ! -f "$target" ]]; then
  echo "no such file: $target" >&2
  exit 1
fi

if ! command -v tesseract >/dev/null 2>&1; then
  echo "tesseract is not installed: sudo apt install tesseract-ocr" >&2
  exit 1
fi

echo "=== $target ($(stat -c%s "$target") bytes) ==="
# --psm 6 assumes a uniform block of text, which suits UI screenshots better
# than the default page-segmentation mode.
tesseract "$target" - --psm 6 2>/dev/null

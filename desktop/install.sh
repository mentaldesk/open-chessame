#!/bin/bash
# Installs the latest Open Chessame into /Applications and opens it.
# Files curl downloads aren't quarantined, so macOS opens the app without asking.
set -euo pipefail

zip=https://github.com/mentaldesk/open-chessame/releases/latest/download/Open-Chessame-mac-arm64.zip
app="/Applications/Open Chessame.app"

[[ $(uname -m) == arm64 ]] || { echo "Open Chessame needs a Mac with Apple Silicon." >&2; exit 1; }
pgrep -xq "Open Chessame" && { echo "Quit Open Chessame, then run this again." >&2; exit 1; }

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

echo "Downloading Open Chessame..."
curl -fL --progress-bar -o "$tmp/app.zip" "$zip"
ditto -xk "$tmp/app.zip" "$tmp"
rm -rf "$app"
mv "$tmp/Open Chessame.app" "$app"
echo "Installed in /Applications."
open "$app"

#!/bin/bash
# Stops the app and the nightly backup and removes them from login.
# Your data (data/7929.db) and your backups are left alone.
set -euo pipefail
UID_NUM="$(id -u)"
for label in com.7929.app com.7929.backup; do
  launchctl bootout "gui/$UID_NUM/$label" 2>/dev/null || true
  rm -f "$HOME/Library/LaunchAgents/$label.plist"
done
TS="$(command -v tailscale || echo /Applications/Tailscale.app/Contents/MacOS/Tailscale)"
[[ -x "$TS" ]] && "$TS" serve reset 2>/dev/null || true
echo "Stopped. Your database is still in $(cd "$(dirname "$0")/../.." && pwd)/data/."

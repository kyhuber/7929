#!/bin/bash
# Sets up 7929 to run on this Mac, start at login, restart if it crashes, and
# back up nightly. Safe to run again: rerun it after pulling new code to
# rebuild and restart.
#
#   ./scripts/mac/install.sh
#
# What it installs (both in ~/Library/LaunchAgents, removed by uninstall.sh):
#   com.7929.app     the web app, on http://127.0.0.1:3000 (this Mac only;
#                    Tailscale makes it reachable from your phone)
#   com.7929.backup  a copy of the database every night at 3:15
set -euo pipefail

REPO="$(cd "$(dirname "$0")/../.." && pwd)"
AGENTS="$HOME/Library/LaunchAgents"
LOGS="$HOME/Library/Logs/7929"
ICLOUD="$HOME/Library/Mobile Documents/com~apple~CloudDocs"
UID_NUM="$(id -u)"

say()  { printf '\n\033[1m%s\033[0m\n' "$*"; }
fail() { printf '\n\033[31m%s\033[0m\n' "$*" >&2; exit 1; }

# ---------------------------------------------------------------- checks

[[ "$(uname)" == "Darwin" ]] || fail "This script is for macOS."

case "$REPO" in
  "$HOME/Documents"*|"$HOME/Desktop"*|"$HOME/Downloads"*)
    fail "The project is in $REPO.
macOS blocks background apps from Documents, Desktop and Downloads, so the app
would fail to start at login. Move the folder to your home folder, e.g.:
  mv \"$REPO\" ~/7929 && cd ~/7929 && ./scripts/mac/install.sh" ;;
esac

NODE="$(command -v node || true)"
[[ -n "$NODE" ]] || fail "Node.js isn't installed. Install the LTS version from https://nodejs.org, then run this again."
NODE_MAJOR="$("$NODE" -p 'process.versions.node.split(".")[0]')"
NODE_MINOR="$("$NODE" -p 'process.versions.node.split(".")[1]')"
if (( NODE_MAJOR < 22 || (NODE_MAJOR == 22 && NODE_MINOR < 13) )); then
  fail "Node $("$NODE" -v) is too old (needs 22.13 or newer). Install the LTS version from https://nodejs.org."
fi

# ---------------------------------------------------------------- build

say "Installing dependencies…"
cd "$REPO"
npm ci --no-audit --no-fund

say "Building the app…"
npm run build

mkdir -p "$REPO/data" "$LOGS" "$AGENTS"

# ---------------------------------------------------------------- backups

if [[ -d "$ICLOUD" ]]; then
  BACKUP_DIR="$ICLOUD/7929 Backups"
else
  BACKUP_DIR="$REPO/data/backups"
fi
mkdir -p "$BACKUP_DIR"

# ---------------------------------------------------------------- launch agents

# Values are XML-escaped in case a path contains & or <.
xml() { printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g'; }

write_agent() { # label, program args (one per line), extra plist keys
  local label="$1" args="$2" extra="$3" argxml=""
  while IFS= read -r a; do argxml+="    <string>$(xml "$a")</string>"$'\n'; done <<< "$args"
  cat > "$AGENTS/$label.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>$label</string>
  <key>ProgramArguments</key>
  <array>
$argxml  </array>
  <key>WorkingDirectory</key>
  <string>$(xml "$REPO")</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>NODE_ENV</key>
    <string>production</string>
    <key>PATH</key>
    <string>$(xml "$(dirname "$NODE")"):/usr/bin:/bin</string>
    <key>BACKUP_DIR</key>
    <string>$(xml "$BACKUP_DIR")</string>
  </dict>
$extra
</dict>
</plist>
PLIST
}

write_agent com.7929.app \
"$NODE
--disable-warning=ExperimentalWarning
$REPO/node_modules/next/dist/bin/next
start
--hostname
127.0.0.1
--port
3000" \
"  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ThrottleInterval</key>
  <integer>10</integer>
  <key>StandardOutPath</key>
  <string>$(xml "$LOGS/app.log")</string>
  <key>StandardErrorPath</key>
  <string>$(xml "$LOGS/app.log")</string>"

write_agent com.7929.backup \
"$NODE
--disable-warning=ExperimentalWarning
--import
tsx
$REPO/scripts/backup.ts" \
"  <key>StartCalendarInterval</key>
  <dict>
    <key>Hour</key>
    <integer>3</integer>
    <key>Minute</key>
    <integer>15</integer>
  </dict>
  <key>StandardOutPath</key>
  <string>$(xml "$LOGS/backup.log")</string>
  <key>StandardErrorPath</key>
  <string>$(xml "$LOGS/backup.log")</string>"

say "Starting the app…"
for label in com.7929.app com.7929.backup; do
  launchctl bootout "gui/$UID_NUM/$label" 2>/dev/null || true
  launchctl bootstrap "gui/$UID_NUM" "$AGENTS/$label.plist"
done

# Wait for the app to answer.
for _ in $(seq 1 30); do
  curl -fsS -o /dev/null http://127.0.0.1:3000/api/tasks && break
  sleep 1
done
curl -fsS -o /dev/null http://127.0.0.1:3000/api/tasks \
  || fail "The app didn't start. The last lines of $LOGS/app.log:
$(tail -n 20 "$LOGS/app.log" 2>/dev/null)"

COUNT="$(curl -fsS http://127.0.0.1:3000/api/tasks | "$NODE" -p 'JSON.parse(require("fs").readFileSync(0)).length')"
echo "Running on this Mac at http://localhost:3000 — $COUNT tasks in the database."

say "Taking a first backup…"
BACKUP_DIR="$BACKUP_DIR" "$NODE" --disable-warning=ExperimentalWarning --import tsx scripts/backup.ts

# ---------------------------------------------------------------- tailscale

TS=""
if command -v tailscale >/dev/null; then TS="tailscale"
elif [[ -x /Applications/Tailscale.app/Contents/MacOS/Tailscale ]]; then
  TS="/Applications/Tailscale.app/Contents/MacOS/Tailscale"
fi

if [[ -z "$TS" ]]; then
  say "Next: install Tailscale"
  echo "Tailscale isn't installed yet. Follow step 4 in SELF-HOSTING.md, then run this script again."
  exit 0
fi

say "Sharing the app with your Tailscale devices…"
if "$TS" serve --bg 3000; then
  NAME="$("$TS" status --json | "$NODE" -p 'JSON.parse(require("fs").readFileSync(0)).Self.DNSName.replace(/\.$/, "")')"
  say "Done. On your iPhone (with Tailscale on), open:"
  echo "  https://$NAME"
  echo "then Share → Add to Home Screen."
else
  echo "Tailscale couldn't share the app yet — usually because HTTPS isn't turned on"
  echo "for your network. See step 5 in SELF-HOSTING.md, then run this script again."
fi

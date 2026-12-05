#!/usr/bin/env bash
# Generate a macOS launchd plist for unattended MacroView Next sync (06:40 & 10:40 daily).
# Does NOT auto-load into launchctl without explicit user action.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PLIST_DIR="${HOME}/Library/LaunchAgents"
PLIST_PATH="${PLIST_DIR}/com.macroview.sync.plist"
RUNNER="${ROOT_DIR}/scripts/run_unattended_sync.sh"

mkdir -p "${PLIST_DIR}"
cat > "${PLIST_PATH}" << EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.macroview.sync</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>${RUNNER}</string>
  </array>
  <key>WorkingDirectory</key>
  <string>${ROOT_DIR}</string>
  <key>StartCalendarInterval</key>
  <array>
    <dict>
      <key>Hour</key><integer>6</integer>
      <key>Minute</key><integer>40</integer>
    </dict>
    <dict>
      <key>Hour</key><integer>10</integer>
      <key>Minute</key><integer>40</integer>
    </dict>
  </array>
  <key>StandardOutPath</key>
  <string>${ROOT_DIR}/logs/launchd.out.log</string>
  <key>StandardErrorPath</key>
  <string>${ROOT_DIR}/logs/launchd.err.log</string>
</dict>
</plist>
EOF

echo "Generated launchd plist at: ${PLIST_PATH}"
echo ""
echo "To enable daily unattended sync (06:40 & 10:40 local time):"
echo "  launchctl bootstrap gui/\$(id -u) \"${PLIST_PATH}\""
echo ""
echo "To run once immediately:"
echo "  launchctl kickstart -k gui/\$(id -u)/com.macroview.sync"
echo ""
echo "To disable / uninstall:"
echo "  launchctl bootout gui/\$(id -u) \"${PLIST_PATH}\" && rm -f \"${PLIST_PATH}\""

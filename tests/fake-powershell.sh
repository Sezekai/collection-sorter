#!/bin/bash
# Stands in for Windows PowerShell in tests of app/app-updater.js on Linux (APP_UPDATER_POWERSHELL):
# "Expand-Archive -LiteralPath 'zip' -DestinationPath 'dir'" unzips; "-File script ..." is only written down.
args="$*"
if [[ "$args" == *Expand-Archive* ]]; then
  zip=$(sed -E "s/.*-LiteralPath '([^']*)'.*/\1/" <<<"$args"); dest=$(sed -E "s/.*-DestinationPath '([^']*)'.*/\1/" <<<"$args")
  mkdir -p "$dest" && unzip -q -o "$zip" -d "$dest"; exit $?
fi
[ -n "$FAKE_PS_LOG" ] && printf '%s\n' "$@" > "$FAKE_PS_LOG"
exit 0

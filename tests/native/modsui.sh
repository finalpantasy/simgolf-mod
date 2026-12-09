#!/usr/bin/env bash
# tests/native/modsui.sh (card task-22): the Mods screen on the hidden desktop, muted: tests/native/modsui.mjs
# from the start menu and over a running game. --evidence adds a 4K run and copies the screenshots to
# evidence/task-22/. One game on the machine at a time: it refuses to start while another golf.exe runs.
# Exit 0 pass, 1 fail, 3 cannot run.
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
command -v node >/dev/null 2>&1 || { echo "modsui test: node missing"; exit 3; }
[ -d tools/mcp/simgolf/node_modules ] || (cd tools/mcp/simgolf && npm ci --no-audit --no-fund >/dev/null 2>&1) || { echo "modsui test: npm ci failed"; exit 3; }
if [ -z "${GAMELOCK_SLOT:-}" ] && tasklist //FI "IMAGENAME eq golf.exe" 2>/dev/null | grep -qi "golf.exe"; then
  echo "modsui test: another golf.exe is running; one game at a time on this machine"
  exit 3
fi
evidence=${1:-}
rm -rf build/shots/modsui
mkdir -p build/logs build/shots/modsui
rc=0
run() {   # run <label> <mode> <SIMGOLF_DISPLAY>
  node tests/native/modsui.mjs "$1" "$2" "$3" "build/shots/modsui/$1" | tee "build/logs/modsui-$1.txt"
  local r=${PIPESTATUS[0]}
  [ "$r" = 3 ] && exit 3
  [ "$r" = 0 ] || rc=1
}
run title-1080 title "display=windowed;window=1920x1080"
if [ -f "game/Saved Games/Showcase Resort.sve" ]; then
  run game-1080 game "display=windowed;window=1920x1080"
else
  echo "modsui test: game run skipped (game/Saved Games/Showcase Resort.sve missing)"
fi
if [ "$evidence" = "--evidence" ]; then
  run title-4k title "display=windowed;window=1920x1080;render=3840x2160"
  mkdir -p evidence/task-22
  for l in title-1080 title-4k game-1080; do
    for f in build/shots/modsui/$l/*.png; do [ -f "$f" ] && cp "$f" "evidence/task-22/modsui-$l-$(basename "$f")"; done
  done
fi
exit $rc

#!/usr/bin/env bash
# tests/native/options.sh (cards task-24 and task-71): the Options page on the hidden desktop, muted: runs of
# tests/native/options.mjs (title: the Graphics tab from the start menu, options.ini, a restart; game: the F11
# key and the page over a running course). --evidence copies the screenshots to evidence/task-71/.
# Exit 0 pass, 1 fail, 3 cannot run.
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
command -v node >/dev/null 2>&1 || { echo "options test: node missing"; exit 3; }
[ -d tools/mcp/simgolf/node_modules ] || (cd tools/mcp/simgolf && npm ci --no-audit --no-fund >/dev/null 2>&1) || { echo "options test: npm ci failed"; exit 3; }
evidence=${1:-}
rm -rf build/shots/options
mkdir -p build/logs build/shots/options
rc=0
run() {   # run <label> <mode> <SIMGOLF_DISPLAY>
  SIMGOLF_MUTE=1 node tests/native/options.mjs "$1" "$2" "$3" "build/shots/options/$1" | tee "build/logs/options-$1.txt"
  local r=${PIPESTATUS[0]}
  [ "$r" = 3 ] && exit 3
  [ "$r" = 0 ] || rc=1
}
run title-1080 title "display=windowed;window=1920x1080"
run audio-1080 audio "display=windowed;window=1920x1080"
if [ -f "game/Saved Games/Showcase Resort.sve" ]; then
  run game-1080 game "display=windowed;window=1920x1080"
else
  echo "options test: game run skipped (game/Saved Games/Showcase Resort.sve missing)"
fi
if [ -f "game/Saved Games/Showcase Resort.sve" ]; then
  SIMGOLF_MUTE=1 node tests/native/controls.mjs controls-1080 "display=windowed;window=1920x1080" build/shots/options/controls-1080 | tee build/logs/options-controls-1080.txt
  r=${PIPESTATUS[0]}
  [ "$r" = 3 ] && exit 3
  [ "$r" = 0 ] || rc=1
fi
if [ "$evidence" = "--evidence" ]; then
  run title-4k title "display=windowed;window=1920x1080;render=3840x2160"
  mkdir -p evidence/task-71
  for l in title-1080 title-4k audio-1080 game-1080 controls-1080; do
    for f in build/shots/options/$l/*.png; do [ -f "$f" ] && cp "$f" "evidence/task-71/options-$l-$(basename "$f")"; done
  done
fi
exit $rc

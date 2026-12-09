#!/usr/bin/env bash
# tests/native/frontend.sh (card task-32): the Frosted Mint front end (start menu, difficulty, property
# screen, load game, championship, themes), hidden desktop, muted, runs of tests/native/frontend.mjs:
#   new-1080       1920x1080 window: themes, difficulty and back, new game (Easy), the property screen,
#                  Build here -> a running course with the money taken
#   new-4k         the same rendered at 3840x2160 (window 1920x1080)
#   load-1080      Continue: the saved games list (scroll, details), Load game -> the course runs
#   champ-1080     Championship: difficulty, the course list, back
#   original       mods.ini [ui] frontend=original: the original screens (no native layer)
# --evidence copies the screenshots of the first runs to evidence/ui-kit/game-frontend_*.png.
# Exit 0 pass, 1 fail, 3 cannot run (no game/, no save, no node).
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
command -v node >/dev/null 2>&1 || { echo "frontend test: node missing"; exit 3; }
[ -d tools/mcp/simgolf/node_modules ] || (cd tools/mcp/simgolf && npm ci --no-audit --no-fund >/dev/null 2>&1) || { echo "frontend test: npm ci failed"; exit 3; }
evidence=${1:-}
rm -rf build/shots/frontend
mkdir -p build/logs build/shots/frontend
rc=0
run() {   # run <label> <mode> <SIMGOLF_DISPLAY>
  SIMGOLF_MUTE=1 node tests/native/frontend.mjs "$1" "$2" "$3" "build/shots/frontend/$1" | tee "build/logs/frontend-$1.txt"
  local r=${PIPESTATUS[0]}
  [ "$r" = 3 ] && exit 3
  [ "$r" = 0 ] || rc=1
}
run new-1080 new "display=windowed;window=1920x1080"
run new-4k new "display=windowed;window=1920x1080;render=3840x2160"
if [ -f "game/Saved Games/Showcase Resort.sve" ]; then
  run load-1080 load "display=windowed;window=1920x1080"
else
  echo "frontend test: load run skipped (game/Saved Games/Showcase Resort.sve missing)"
fi
run champ-1080 champ "display=windowed;window=1920x1080"
run original original "display=windowed;window=1920x1080"
if [ "$evidence" = "--evidence" ]; then
  mkdir -p evidence/ui-kit
  rev=$(git rev-parse --short HEAD)
  for l in new-1080 new-4k load-1080 champ-1080; do
    for f in build/shots/frontend/$l/*.png; do
      [ -f "$f" ] && cp "$f" "evidence/ui-kit/game-frontend_$(basename "$f" .png)-$l.png"
    done
  done
  [ -f build/shots/frontend/original/title_original.png ] && cp build/shots/frontend/original/title_original.png evidence/ui-kit/game-frontend_title-original.png
  cat build/logs/frontend-*.txt > "evidence/frontend-$rev.txt"
fi
[ $rc = 0 ] && echo "frontend test: all runs passed" || echo "frontend test: FAILED"
exit $rc

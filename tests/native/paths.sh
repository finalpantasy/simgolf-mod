#!/usr/bin/env bash
# tests/native/paths.sh (card task-53): cart path help in game, hidden desktop, muted, through the game bridge,
# on "Ocean's Edge 12 June 2001" at Moderate (tests/native/paths.mjs):
#   1920x1080 and 3840x2160 (same window pixels): a snack bar placed away from every path is unjoined in golf's own
#     flags and marked; the path view turns itself on while a building is placed and the Y key toggles it; one path tile
#     joins it (golf's flood sets the flag) and the marker goes; golf's monthly warning is a message about the building
#     and "Show the building" moves the camera there; hover card shot
#   original: ui.paths=original has no layer, note or key
# The state A/B (tests/native/paths_ab.mjs) is its own long stage. --evidence copies the shots to evidence/task-53/.
# Exit 0 pass, 1 fail, 3 cannot run.
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
command -v node >/dev/null 2>&1 || { echo "paths test: node missing"; exit 3; }
[ -f "game/Saved Games/Ocean's Edge 12 June 2001.sve" ] || { echo "paths test: Ocean's Edge 12 June 2001 save missing"; exit 3; }
[ -d tools/mcp/simgolf/node_modules ] || (cd tools/mcp/simgolf && npm ci --no-audit --no-fund >/dev/null 2>&1) || { echo "paths test: npm ci failed"; exit 3; }
evidence=${1:-}
rm -rf build/shots/paths
mkdir -p build/logs build/shots/paths
rc=0
run() {   # run <label> <render> [original]
  SIMGOLF_MUTE=1 node tests/native/paths.mjs "$1" 1920x1080 "$2" "build/shots/paths/$1" ${3:-} | tee "build/logs/paths-$1.txt"
  local r=${PIPESTATUS[0]}
  [ "$r" = 3 ] && exit 3
  [ "$r" = 0 ] || rc=1
}
run 1080p - 
run 4k 3840x2160
run original - original
if [ "$evidence" = "--evidence" ]; then
  mkdir -p evidence/task-53
  cp -r build/shots/paths/1080p evidence/task-53/1080p
  cp -r build/shots/paths/4k evidence/task-53/4k
fi
exit $rc

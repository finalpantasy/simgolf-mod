#!/usr/bin/env bash
# tests/native/snackbar_dup.sh (card task-48): with a snack bar already built, the dock click
# only picks the build tool and a click on a standing snack bar places no overlapping
# duplicate; free ground still takes one. Hidden desktop, muted, three runs of
# tests/native/snackbar_dup.mjs on the Showcase Resort save:
#   jwe       the default Frosted Mint HUD (real window clicks), [fixes] building_overlap=1
#   original  ui.hud=original (the original wheel and tray), building_overlap=1
#   fix-off   the jwe HUD with building_overlap=0: the original game's rule (the duplicate lands)
# Exit 0 pass, 1 fail, 3 cannot run (no game/, no save, no node).
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
command -v node >/dev/null 2>&1 || { echo "snackbar test: node missing"; exit 3; }
[ -f "game/Saved Games/Showcase Resort.sve" ] || { echo "snackbar test: game/Saved Games/Showcase Resort.sve missing"; exit 3; }
[ -d tools/mcp/simgolf/node_modules ] || (cd tools/mcp/simgolf && npm ci --no-audit --no-fund >/dev/null 2>&1) || { echo "snackbar test: npm ci failed"; exit 3; }
rm -rf build/shots/snackbar
mkdir -p build/logs build/shots/snackbar
rc=0
run() {   # run <label> <mode> <fix 1|0>
  SIMGOLF_MUTE=1 node tests/native/snackbar_dup.mjs "$1" "$2" "$3" "display=windowed;window=1920x1080" "build/shots/snackbar/$1" | tee "build/logs/snackbar-$1.txt"
  local r=${PIPESTATUS[0]}
  [ "$r" = 3 ] && exit 3
  [ "$r" = 0 ] || rc=1
}
run jwe jwe 1
run original original 1
run fix-off jwe 0
exit $rc

#!/usr/bin/env bash
# tests/native/golfers.sh (card task-31): the Frosted Mint golfers in the world
# (name tags, thought bubbles, golfer card), hidden desktop, muted, four runs of
# tests/native/golfers.mjs on the Showcase Resort save:
#   frosted-1080  1920x1080 window: tags, bubbles, the card as a popover; its
#                 buttons run the original card's controls
#   frosted-4k    the same rendered at 3840x2160 (window 1920x1080)
#   original      mods.ini [ui] golfers=original: the original names, strips and card
#   nolayers      the presenter without separate course and UI layers (layers=0): the
#                 original ones stay, there is nothing to draw the native ones over
# --evidence copies the screenshots of the first two runs to evidence/ui-kit/game-golfers_*.png.
# Exit 0 pass, 1 fail, 3 cannot run (no game/, no save, no node).
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
command -v node >/dev/null 2>&1 || { echo "golfers test: node missing"; exit 3; }
[ -f "game/Saved Games/Showcase Resort.sve" ] || { echo "golfers test: game/Saved Games/Showcase Resort.sve missing"; exit 3; }
[ -d tools/mcp/simgolf/node_modules ] || (cd tools/mcp/simgolf && npm ci --no-audit --no-fund >/dev/null 2>&1) || { echo "golfers test: npm ci failed"; exit 3; }
evidence=${1:-}
rm -rf build/shots/golfers
mkdir -p build/logs build/shots/golfers
rc=0
run() {   # run <label> <mode> <SIMGOLF_DISPLAY>
  SIMGOLF_MUTE=1 node tests/native/golfers.mjs "$1" "$2" "$3" "build/shots/golfers/$1" | tee "build/logs/golfers-$1.txt"
  local r=${PIPESTATUS[0]}
  [ "$r" = 3 ] && exit 3
  [ "$r" = 0 ] || rc=1
}
run frosted-1080 frosted "display=windowed;window=1920x1080"
run frosted-4k frosted "display=windowed;window=1920x1080;render=3840x2160"
run original original "display=windowed;window=1920x1080"
run nolayers nolayers "display=windowed;window=1920x1080;layers=0"
if [ "$evidence" = "--evidence" ]; then
  mkdir -p evidence/ui-kit
  rev=$(git rev-parse --short HEAD)
  for l in frosted-1080 frosted-4k; do
    for n in golfers_world golfers_card golfers_story; do
      [ -f "build/shots/golfers/$l/$n.png" ] && cp "build/shots/golfers/$l/$n.png" "evidence/ui-kit/game-$n-$l.png"
    done
  done
  [ -f build/shots/golfers/original/golfers_card.png ] && cp build/shots/golfers/original/golfers_card.png evidence/ui-kit/game-golfers_card-original.png
  cat build/logs/golfers-frosted-1080.txt build/logs/golfers-frosted-4k.txt build/logs/golfers-original.txt build/logs/golfers-nolayers.txt > "evidence/golfers-$rev.txt"
fi
[ $rc = 0 ] && echo "golfers test: all runs passed" || echo "golfers test: FAILED"
exit $rc

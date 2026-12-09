#!/usr/bin/env bash
# tests/native/reports.sh (card task-28): the Frosted Mint reports panel on the Showcase Resort save,
# hidden desktop, muted, runs of tests/native/reports.mjs:
#   native-1080   1920x1080: every report by its key (course, comments, histograph, finances, SGA,
#                 shortcuts, roster) shows golf's text in the panel and Esc closes it; the tabs open
#                 each report; the close button and a click beside the panel close it
#   original      mods.ini [ui] reports=original: the original screens, same keys
# Both runs check golf's clock stands still (paused) and money, date and fun are unchanged by the
# reports. --evidence adds a 4K run (window 1920x1080, rendered 3840x2160) and copies the shots to
# evidence/task-28/. Exit 0 pass, 1 fail, 3 cannot run.
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
command -v node >/dev/null 2>&1 || { echo "reports test: node missing"; exit 3; }
[ -f "game/Saved Games/Showcase Resort.sve" ] || { echo "reports test: game/Saved Games/Showcase Resort.sve missing"; exit 3; }
[ -d tools/mcp/simgolf/node_modules ] || (cd tools/mcp/simgolf && npm ci --no-audit --no-fund >/dev/null 2>&1) || { echo "reports test: npm ci failed"; exit 3; }
evidence=${1:-}
rm -rf build/shots/reports-test
mkdir -p build/logs build/shots/reports-test
rc=0
run() {   # run <label> <native|original> <SIMGOLF_DISPLAY>
  SIMGOLF_MUTE=1 node tests/native/reports.mjs "$1" "$2" "$3" "build/shots/reports-test/$1" | tee "build/logs/reports-$1.txt"
  local r=${PIPESTATUS[0]}
  [ "$r" = 3 ] && exit 3
  [ "$r" = 0 ] || rc=1
}
run native-1080 native "display=windowed;window=1920x1080"
run original original "display=windowed;window=1920x1080"
if [ "$evidence" = "--evidence" ]; then
  run native-4k native "display=windowed;window=1920x1080;render=3840x2160"
  run original-4k original "display=windowed;window=1920x1080;render=3840x2160"
  mkdir -p evidence/task-28
  for l in native-1080 original native-4k original-4k; do
    for f in build/shots/reports-test/$l/*.png; do
      [ -f "$f" ] && cp "$f" "evidence/task-28/$(basename "$f" .png)-$l.png"
    done
  done
  cat build/logs/reports-*.txt > evidence/task-28/reports-test.txt
fi
[ $rc = 0 ] && echo "reports test: all runs passed" || echo "reports test: FAILED"
exit $rc

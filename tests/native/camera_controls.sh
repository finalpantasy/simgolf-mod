#!/usr/bin/env bash
# tests/native/camera_controls.sh: the task-15 camera controls on the hidden
# desktop (tools/ghost_run.ps1, always muted), checked from golf.log and the
# screenshots of tests/native/camera_controls.txt:
#   - middle-drag, right-drag, W/A/S/D and the wheel each move or zoom the view
#   - a still right click is still the game's undo (sand trap back to tree)
#   - typing names with W/A/S/D in them never moves the camera
#   - the pointer on the screen edge does not scroll (edge_scroll=0)
#   - task-15c: the controls work in the states the owner plays in (trays and
#     tools open, after a report, paused, rotated) and on a busy 18-hole course
#     (camera_busy.txt, the showcase save; skipped when the save is missing)
# Checks: tests/native/camera_check.py.
# Two runs: hd1 = the 4K presenter in a 1920x1080 window (the frame shows at
# 1440x1080 from x=240; the script's mouse goes in as window pixels), as the owner
# plays it, and hd0 = the original 800x600 window.
# --evidence: also copies the hd1 shots to evidence/camera-*-<rev>.png, a
# contact sheet to evidence/camera-sheet-<rev>.png and both runs' results to
# evidence/camera-<rev>.txt.
# Exit 0 pass, 1 fail, 3 cannot run.
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
PY=${PYTHON:-python}
$PY -c "import PIL" 2>/dev/null || { echo "camera test: python with PIL missing"; exit 3; }
rev=$(git rev-parse --short HEAD)
evidence=${1:-}
mkdir -p build/logs
# The script clicks the original wheel and trays as real window clicks: keep
# the original HUD (the Frosted Mint one hides those controls, task-30).
export SIMGOLF_MODS="$(pwd -W 2>/dev/null || pwd)/tests/native/hud_original.ini"

run() {   # run <label> <SIMGOLF_DISPLAY> <evidence flag or "">
local label=$1 shots=build/shots/camera-$1 log=build/logs/camera-$1.log
rm -rf "$shots"; mkdir -p "$shots"
# task-38: a fixed new-game site (SIMGOLF_SEED). A random site sometimes put
# 380,230 on a slope, where the painted trap sits lower and the same point
# then picks the tile behind it (nothing to undo there), or behind trees.
# Seed 2 is open rough at that point in both runs.
SIMGOLF_SEED=2 SIMGOLF_MUTE=1 SIMGOLF_DISPLAY="$2" powershell -NoProfile -File tools/ghost_run.ps1 \
  -Script tests/native/camera_controls.txt -Shots "$shots" -TimeoutSec 180 -Log "$log" \
  || { echo "FAIL $label: scripted run (see $log)" | tee "build/logs/camera-$label-result.txt"; return 1; }

local ok=0
$PY tests/native/camera_check.py "$log" "$shots" "$rev" "$3" "$label" main || ok=1

# task-15c: the busy showcase course (game/Saved Games/Showcase Resort.sve),
# copied into this run's saves as the first row of the load list
local saves="build/native_run/game/Saved Games" blog=build/logs/camera-$1-busy.log
if [ -f "$saves/Showcase Resort.sve" ]; then
  cp "$saves/Showcase Resort.sve" "$saves/!Camera Busy.sve"
  SIMGOLF_MUTE=1 SIMGOLF_DISPLAY="$2" powershell -NoProfile -File tools/ghost_run.ps1 -KeepGame \
    -Script tests/native/camera_busy.txt -Shots "$shots" -TimeoutSec 180 -Log "$blog" \
    || { echo "FAIL $label-busy: scripted run (see $blog)" | tee "build/logs/camera-$label-busy-result.txt"; ok=1; }
  rm -f "$saves/!Camera Busy.sve"
  [ -f "$blog" ] && grep -q "harness: quit 0" "$blog" && \
    { $PY tests/native/camera_check.py "$blog" "$shots" "$rev" "" "$label-busy" busy || ok=1; }
else
  echo "skip $label-busy: no Showcase Resort save in game/Saved Games" | tee "build/logs/camera-$label-busy-result.txt"
fi
return $ok
}

rc=0
run hd1 "display=windowed;window=1920x1080;ui_scale=fit" "$evidence" || rc=1   # fit: 600 high, the script's 800x600 clicks (task-3 B4)
run hd0 "hd=0" "" || rc=1
if [ "$evidence" = --evidence ]; then
  { echo "camera controls evidence, git $rev"
    cat build/logs/camera-hd1-result.txt build/logs/camera-hd1-busy-result.txt \
        build/logs/camera-hd0-result.txt build/logs/camera-hd0-busy-result.txt
    echo "screenshots (hd1 run) evidence/camera-<name>-$rev.png, contact sheet evidence/camera-sheet-$rev.png"
    [ $rc = 0 ] && echo PASS || echo FAIL; } > "evidence/camera-$rev.txt"
fi
exit $rc

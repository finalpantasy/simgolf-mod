#!/usr/bin/env bash
# tests/native/subtile.sh: the sub-tile camera (task-37) on the hidden desktop
# (tools/ghost_run.ps1, always muted), tests/native/subtile.txt checked by
# tests/native/subtile_check.py:
#   - after middle drags by odd pixel amounts the view rests between tiles,
#     and the pointer picks and the sand trap tool paints the tile under it
#     (golf's own pick at its whole-tile camera is the reference)
#   - W/A/S/D and the wheel leave the view between tiles too
#   - at the map corner of a wide view, no more black than an 800x600 view
#   - smooth=0: whole tiles only, the original
# Runs: hd1 = the 4K presenter in a 1920x1080 window (ui_scale=fit: the
# script's 800x600 points, a 1066x600 canvas), with a frame-step log; hd0 =
# the original 800x600 window; hd1-whole = hd1 with smooth=0.
# --evidence: copies results, the frame-step log and screenshots to
# evidence/task-37-*-<rev>.*.
# Exit 0 pass, 1 fail, 3 cannot run.
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
PY=${PYTHON:-python}
rev=$(git rev-parse --short HEAD)
evidence=${1:-}
mkdir -p build/logs

# The script picks the sand tool on the original wheel and trays as real window
# clicks: keep the original HUD (the Frosted Mint one hides those controls, task-30).
export SIMGOLF_MODS="$(pwd -W 2>/dev/null || pwd)/tests/native/hud_original.ini"
# A fixed new-game site (task-38): a random one is sometimes a forest the sand tool cannot paint.
export SIMGOLF_SEED=${SIMGOLF_SEED:-2}

run() {   # run <label> <SIMGOLF_DISPLAY> <sub|whole> [fpslog]
  local label=$1 shots=build/shots/subtile-$1 log=build/logs/subtile-$1.log
  rm -rf "$shots"; mkdir -p "$shots"
  local display=$2
  [ -n "${4:-}" ] && { rm -f "$4"; display="$display;fpslog=$(pwd -W)/$4"; }
  SIMGOLF_MUTE=1 SIMGOLF_CAMERA_DEBUG=1 SIMGOLF_CAMERA_INI="$(pwd -W)/tests/native/zoom_centre.ini" SIMGOLF_DISPLAY="$display" powershell -NoProfile -File tools/ghost_run.ps1 \
    -Script tests/native/subtile.txt -Shots "$shots" -TimeoutSec 240 -Log "$log" \
    || { echo "FAIL $label: scripted run (see $log)" | tee "build/logs/subtile-$label-result.txt"; return 1; }
  $PY tests/native/subtile_check.py "$log" "$label" "$3" "$shots" ${4:-}
}

rc=0
csv=build/logs/subtile-hd1.csv
run hd1 "display=windowed;window=1920x1080;ui_scale=fit;vsync=0;fps=120" sub "$csv" || rc=1
run hd0 "hd=0" sub || rc=1
run hd1-whole "display=windowed;window=1920x1080;ui_scale=fit;smooth=0" whole || rc=1
if [ "$evidence" = --evidence ]; then
  mkdir -p evidence
  { echo "sub-tile camera (task-37) evidence, git $rev"
    cat build/logs/subtile-hd1-result.txt build/logs/subtile-hd0-result.txt build/logs/subtile-hd1-whole-result.txt
    echo "picks (hd1):"; grep -h "hd_ui: pick" build/logs/subtile-hd1.log
    [ $rc = 0 ] && echo PASS || echo FAIL; } > "evidence/task-37-subtile-$rev.txt"
  # frame-step log: every presented frame of the hd1 run's W/A/S/D pan and rest
  cp "$csv" "evidence/task-37-framestep-$rev.csv"
  for n in off3_rest keys_rest corner; do
    [ -f "build/shots/subtile-hd1/$n.png" ] && cp "build/shots/subtile-hd1/$n.png" "evidence/task-37-$n-$rev.png"
  done
fi
exit $rc

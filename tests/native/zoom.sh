#!/usr/bin/env bash
# tests/native/zoom.sh: smooth zoom (task-56) on the hidden desktop (tools/ghost_run.ps1, always
# muted), checked by tests/native/zoom_check.py:
#   pointer: the wheel zooms toward the pointer (the tile under it stays), glides are monotonic,
#            inside the zoom range, about 200 ms, no frame jumps the view (frame-step csv at 120 fps),
#            fast spins end at zoom 1 and 4
#   centre : [camera] zoom_anchor=centre keeps the view centre
#   off    : display.smooth_zoom=0: instant zoom, no glide
#   glide  : zoom_ms=1500: picks during the glide map from the picture on screen into golf's view
# --evidence: copies logs, the frame-step csv and screenshots to evidence/task-56/.
# Exit 0 pass, 1 fail, 3 cannot run.
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
PY=${PYTHON:-python}
evidence=${1:-}
mkdir -p build/logs
export SIMGOLF_MODS="$(pwd -W 2>/dev/null || pwd)/tests/native/zoom_mods.ini"
export SIMGOLF_SEED=${SIMGOLF_SEED:-2}

run() {   # run <label> <script> <display extras> [camera ini]
  local label=$1 script=$2 shots=build/shots/zoom-$1 log=build/logs/zoom-$1.log csv=build/logs/zoom-$1.csv
  rm -rf "$shots" "$csv"; mkdir -p "$shots"
  local display="display=windowed;window=1920x1080;ui_scale=fit;vsync=0;fps=120;fpslog=$(pwd -W)/$csv${3:+;$3}"
  local cam=""
  [ -n "${4:-}" ] && cam="$(pwd -W)/$4"
  SIMGOLF_MUTE=1 SIMGOLF_CAMERA_DEBUG=1 SIMGOLF_DISPLAY="$display" SIMGOLF_CAMERA_INI="$cam" \
    powershell -NoProfile -File tools/ghost_run.ps1 -Script "$script" -Shots "$shots" -TimeoutSec 240 -Log "$log" \
    || { echo "FAIL $label: scripted run (see $log)"; return 1; }
}

rc=0
printf '[camera]\nzoom_anchor=centre\n' > build/logs/zoom-centre.ini
run pointer tests/native/zoom.txt "" && $PY tests/native/zoom_check.py pointer build/logs/zoom-pointer.log build/logs/zoom-pointer.csv | tee build/logs/zoom-pointer-result.txt || rc=1
run centre tests/native/zoom.txt "" build/logs/zoom-centre.ini && $PY tests/native/zoom_check.py centre build/logs/zoom-centre.log build/logs/zoom-centre.csv | tee build/logs/zoom-centre-result.txt || rc=1
run off tests/native/zoom.txt "smooth_zoom=0" && $PY tests/native/zoom_check.py off build/logs/zoom-off.log build/logs/zoom-off.csv | tee build/logs/zoom-off-result.txt || rc=1
run glide tests/native/zoom_glide.txt "zoom_ms=1500" && $PY tests/native/zoom_check.py glide build/logs/zoom-glide.log | tee build/logs/zoom-glide-result.txt || rc=1

if [ "$evidence" = --evidence ]; then
  mkdir -p evidence/task-56
  for n in pointer centre off glide; do cp build/logs/zoom-$n-result.txt evidence/task-56/ 2>/dev/null; done
  cp build/logs/zoom-pointer.csv evidence/task-56/framestep-pointer.csv 2>/dev/null
  grep -h "zoom:" build/logs/zoom-pointer.log > evidence/task-56/glides.txt
fi
exit $rc

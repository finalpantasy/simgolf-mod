#!/usr/bin/env bash
# tests/native/place_designs.sh (cards task-96, task-97): one hidden, muted run of tests/native/place_designs.txt, placing the clubhouse and a landmark, bench, flower bed, tree and bridge with a chosen design.
# through the default Frosted Mint HUD at 1920x1080.
# Shots go to build/shots/place-designs and, with --evidence, evidence/task-96/. Exit 0 ran, 1 failed, 3 cannot run.
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
[ -f build/native/golf.exe ] || { echo "place designs: build/native/golf.exe missing"; exit 3; }
rm -rf build/shots/place-designs; mkdir -p build/shots/place-designs build/logs
env SIMGOLF_MUTE=1 SIMGOLF_DISPLAY="display=windowed;window=1920x1080" powershell -NoProfile -File tools/ghost_run.ps1 \
  -Script tests/native/place_designs.txt -Shots build/shots/place-designs -TimeoutSec 240 -Log build/logs/place-designs.log \
  || { echo "FAIL place designs: scripted run (build/logs/place-designs.log)"; exit 1; }
if [ "${1:-}" = "--evidence" ]; then
  mkdir -p evidence/task-96
  cp build/shots/place-designs/*.png evidence/task-96/ 2>/dev/null
  grep -E "hud: (state|tray|bar|ui)|step" build/logs/place-designs.log > evidence/task-96/place-designs-log.txt || true
fi
echo "place designs: done"

#!/usr/bin/env bash
# tests/native/reach_audit.sh (card task-93): one hidden, muted run of tests/native/reach_audit.txt, the
# vanilla features the static audit could not prove, tried through the default Frosted Mint HUD at 1920x1080.
# Shots go to build/shots/reach-audit and, with --evidence, evidence/task-93/. Exit 0 ran, 1 failed, 3 cannot run.
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
[ -f build/native/golf.exe ] || { echo "reach audit: build/native/golf.exe missing"; exit 3; }
rm -rf build/shots/reach-audit; mkdir -p build/shots/reach-audit build/logs
env SIMGOLF_MUTE=1 SIMGOLF_DISPLAY="display=windowed;window=1920x1080" powershell -NoProfile -File tools/ghost_run.ps1 \
  -Script tests/native/reach_audit.txt -Shots build/shots/reach-audit -TimeoutSec 240 -Log build/logs/reach-audit.log \
  || { echo "FAIL reach audit: scripted run (build/logs/reach-audit.log)"; exit 1; }
if [ "${1:-}" = "--evidence" ]; then
  mkdir -p evidence/task-93
  cp build/shots/reach-audit/*.png evidence/task-93/ 2>/dev/null
  grep -E "hud: (state|tray|bar|ui)|step" build/logs/reach-audit.log > evidence/task-93/reach-audit-log.txt || true
fi
echo "reach audit: done"

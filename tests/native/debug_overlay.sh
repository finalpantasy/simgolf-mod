#!/usr/bin/env bash
# tests/native/debug_overlay.sh (card task-113): the debug overlay on the hidden desktop, muted, one game
# (tests/native/debug_overlay.mjs): off by default, live switch, hotkey, every tab, watch list, call tracer,
# and a bug report saved to a folder. --evidence copies the shots to evidence/task-113/.
# Needs build/re/symbols.tsv (tools/re/build.sh) and a saved game. Exit 0 pass, 1 fail, 3 cannot run.
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
command -v node >/dev/null 2>&1 || { echo "debug overlay test: node missing"; exit 3; }
[ -d tools/mcp/simgolf/node_modules ] || (cd tools/mcp/simgolf && npm ci --no-audit --no-fund >/dev/null 2>&1) || { echo "debug overlay test: npm ci failed"; exit 3; }
[ -f build/native/golf.exe ] || { echo "debug overlay test: build/native/golf.exe missing"; exit 3; }
# the caller holds a slot of tools/gamelock.sh (source it; gamelock_take task-113; run this; gamelock_free)
evidence=${1:-}
rm -rf build/shots/debug-overlay
mkdir -p build/logs build/shots/debug-overlay
SIMGOLF_MUTE=1 node tests/native/debug_overlay.mjs overlay-1080 "display=windowed;window=1920x1080" build/shots/debug-overlay | tee build/logs/debug-overlay.txt
rc=${PIPESTATUS[0]}
if [ "$evidence" = "--evidence" ] && [ "$rc" != 3 ]; then
  mkdir -p evidence/task-113
  cp build/shots/debug-overlay/* evidence/task-113/ 2>/dev/null
  cp build/logs/debug-overlay.txt evidence/task-113/debug-overlay-run.txt
fi
exit $rc

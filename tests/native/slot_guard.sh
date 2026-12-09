#!/usr/bin/env bash
# tests/native/slot_guard.sh (card task-87): 45 s of the course view with the Landscape panel
# open, no crash and no wild read (FUN_00462020's lost-argument table index, gs_slot).
# Hidden desktop, muted. Exit 0 pass, 1 fail, 3 cannot run.
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
command -v node >/dev/null 2>&1 || { echo "slot_guard: node missing"; exit 3; }
[ -f "game/Saved Games/Showcase Resort.sve" ] || { echo "slot_guard: game/Saved Games/Showcase Resort.sve missing"; exit 3; }
[ -f build/native/golf.exe ] || { echo "slot_guard: build/native/golf.exe missing"; exit 3; }
[ -d tools/mcp/simgolf/node_modules ] || (cd tools/mcp/simgolf && npm ci --no-audit --no-fund >/dev/null 2>&1) || { echo "slot_guard: npm ci failed"; exit 3; }
grep -q "gs_slot" build/gen/golf/golf_03.c || { echo "FAIL: build/gen does not use gs_slot (run tools/translate_gen.sh)"; exit 1; }
mkdir -p build/logs
SIMGOLF_MUTE=1 node tests/native/slot_guard.mjs 45 | tee build/logs/slot_guard.txt
exit "${PIPESTATUS[0]}"

#!/usr/bin/env bash
# tests/native/water.sh: realistic water (card task-78) on hidden desktops, muted:
# display-rate motion, the water pass's GPU cost at 4K, game state A/B over 2400
# frames with display.water=hd and =original. Runs tests/native/water_test.mjs.
#   bash tests/native/water.sh [--evidence] [--only=123]
# Exit 0 pass, 1 fail, 3 cannot run.
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
command -v node >/dev/null 2>&1 || { echo "node missing"; exit 3; }
[ -f build/native/golf.exe ] || { echo "build/native/golf.exe missing"; exit 3; }
if [ ! -d tools/mcp/simgolf/node_modules ]; then
  (cd tools/mcp/simgolf && npm ci --no-audit --no-fund) || exit 3
fi
mkdir -p build/logs
SIMGOLF_MUTE=1 node tests/native/water_test.mjs "$@"

#!/usr/bin/env bash
# tests/native/waterfall.sh: the waterfalls of the Showcase saves (task-40), on
# hidden desktops (the bridge launches every game hidden and muted):
#   Water on a slope was only raised in the renderer near the camera, so three
#   waterfalls (tiles (30,8), (21,9), (24,11)) drew black triangles when the
#   camera was far from where the game had last synced. Load Showcase Resort,
#   camera to (28,10), and compare, at hd=0 and hd=1:
#   the original load alone (control: black triangles), the fixed build (none),
#   and the original load followed by golf's own window sync (the reference the
#   fixed build must match). tests/native/waterfall.mjs takes the pictures,
#   tests/native/waterfall_check.py reads them.
# Needs game/Saved Games/Showcase Resort.sve (saves are not in git).
# Exit 0 pass, 1 fail, 3 cannot run.
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
PY=${PYTHON:-python}
save="game/Saved Games/Showcase Resort.sve"
[ -f "$save" ] || { echo "waterfall: $save missing"; exit 3; }
command -v node >/dev/null 2>&1 || { echo "waterfall: node missing"; exit 3; }
$PY -c "import PIL, numpy" 2>/dev/null || { echo "waterfall: python with PIL and numpy missing"; exit 3; }
[ -d tools/mcp/simgolf/node_modules ] || (cd tools/mcp/simgolf && npm ci --no-audit --no-fund) || { echo "waterfall: npm ci failed"; exit 3; }
out=build/shots/waterfall
rm -rf "$out"; mkdir -p "$out" build/logs
SIMGOLF_MUTE=1 node tests/native/waterfall.mjs "$save" "$out" > build/logs/waterfall.log 2>&1 \
  || { echo "FAIL waterfall: a run failed"; tail -5 build/logs/waterfall.log; exit 1; }
$PY tests/native/waterfall_check.py "$out"

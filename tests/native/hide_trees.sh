#!/usr/bin/env bash
# tests/native/hide_trees.sh: Shift+T hides decoration trees too (card task-44),
# on hidden desktops, muted. tests/native/hide_trees.mjs takes the pictures and
# compares golf's state with the setting on and off ([view] hide_decor_trees);
# hide_trees_check.py checks the pictures where the scenic trees stand.
#   bash tests/native/hide_trees.sh [--evidence]
# Needs game/Saved Games/Showcase Resort.sve (saves are not in git).
# Exit 0 pass, 1 fail, 3 cannot run.
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
PY=${PYTHON:-python}
[ -f "game/Saved Games/Showcase Resort.sve" ] || { echo "hide_trees: game/Saved Games/Showcase Resort.sve missing"; exit 3; }
command -v node >/dev/null 2>&1 || { echo "hide_trees: node missing"; exit 3; }
[ -f build/native/golf.exe ] || { echo "hide_trees: build/native/golf.exe missing"; exit 3; }
$PY -c "import PIL" 2>/dev/null || { echo "hide_trees: python with PIL missing"; exit 3; }
if [ ! -d tools/mcp/simgolf/node_modules ]; then
  (cd tools/mcp/simgolf && npm ci --no-audit --no-fund) || exit 3
fi
mkdir -p build/logs
SIMGOLF_MUTE=1 node tests/native/hide_trees.mjs "$@" | tee build/logs/hide-trees.log
rc=${PIPESTATUS[0]}
[ "$rc" = 3 ] && exit 3
$PY tests/native/hide_trees_check.py || rc=1
exit $rc

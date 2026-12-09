#!/usr/bin/env bash
# tests/native/far_trees.sh: trees at the farthest zoom (card task-90), on
# hidden desktops, muted. tests/native/far_trees.mjs compares the Showcase
# Resort at zoom 1 and 2 with [ui] far_trees on and off: zoom 1 shows the
# terrain trees, zoom 2 is pixel-identical, golf's state is identical.
#   bash tests/native/far_trees.sh [--evidence]   (--evidence adds the 1080p
#   and 4K pictures and the Huge course frame rate, into evidence/task-90/)
# Needs game/Saved Games/Showcase Resort.sve (saves are not in git).
# Exit 0 pass, 1 fail, 3 cannot run.
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
PY=${PYTHON:-python}
[ -f "game/Saved Games/Showcase Resort.sve" ] || { echo "far_trees: game/Saved Games/Showcase Resort.sve missing"; exit 3; }
command -v node >/dev/null 2>&1 || { echo "far_trees: node missing"; exit 3; }
[ -f build/native/golf.exe ] || { echo "far_trees: build/native/golf.exe missing"; exit 3; }
$PY -c "import PIL" 2>/dev/null || { echo "far_trees: python with PIL missing"; exit 3; }
if [ ! -d tools/mcp/simgolf/node_modules ]; then
  (cd tools/mcp/simgolf && npm ci --no-audit --no-fund) || exit 3
fi
mkdir -p build/logs
SIMGOLF_MUTE=1 node tests/native/far_trees.mjs "$@" | tee build/logs/far-trees.log
exit "${PIPESTATUS[0]}"

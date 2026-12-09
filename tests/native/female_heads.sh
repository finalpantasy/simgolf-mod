#!/usr/bin/env bash
# tests/native/female_heads.sh (card task-6): the official v1.03 fix ("a crash when selecting female
# golfer heads", theme packs and imported heads). Hidden desktop, muted, two runs of
# tests/native/female_heads.mjs on the Showcase Resort save:
#   fix      [fixes] female_heads=1 (default): every female head, built in and custom, leaves an in-range skin
#   fix-off  female_heads=0: the v1.02 lookup (custom heads read past the head table)
# Exit 0 pass, 1 fail, 3 cannot run (no game/, no save, no node).
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
command -v node >/dev/null 2>&1 || { echo "female_heads: node missing"; exit 3; }
[ -f "game/Saved Games/Showcase Resort.sve" ] || { echo "female_heads: game/Saved Games/Showcase Resort.sve missing"; exit 3; }
[ -f build/native/golf.exe ] || { echo "female_heads: build/native/golf.exe missing"; exit 3; }
[ -d tools/mcp/simgolf/node_modules ] || (cd tools/mcp/simgolf && npm ci --no-audit --no-fund >/dev/null 2>&1) || { echo "female_heads: npm ci failed"; exit 3; }
grep -q "head_default_skin" build/gen/golf/golf_03.c || { echo "FAIL: build/gen does not use head_default_skin (run tools/translate_gen.sh)"; exit 1; }
rm -rf build/shots/female_heads
mkdir -p build/logs build/shots/female_heads
rc=0
run() {   # run <label> <fix 1|0>
  SIMGOLF_MUTE=1 node tests/native/female_heads.mjs "$1" "$2" "build/shots/female_heads/$1" | tee "build/logs/female-heads-$1.txt"
  local r=${PIPESTATUS[0]}
  [ "$r" = 3 ] && exit 3
  [ "$r" = 0 ] || rc=1
}
run fix 1
run fix-off 0
exit $rc

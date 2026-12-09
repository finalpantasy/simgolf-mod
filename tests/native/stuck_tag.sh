#!/usr/bin/env bash
# tests/native/stuck_tag.sh (card task-59): no text stays on the course (the old trays'
# tooltips under the new HUD), and the name tags only name golfers and staff. Hidden
# desktop, muted. Two runs of tests/native/stuck_tag.mjs on the Showcase Resort save:
# ui.golfers=frosted_mint and ui.golfers=original.
# Exit 0 pass, 1 fail, 3 cannot run (no game/, no save, no node, no build).
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
command -v node >/dev/null 2>&1 || { echo "stuck_tag: node missing"; exit 3; }
[ -f "game/Saved Games/Showcase Resort.sve" ] || { echo "stuck_tag: game/Saved Games/Showcase Resort.sve missing"; exit 3; }
[ -f build/native/golf.exe ] || { echo "stuck_tag: build/native/golf.exe missing"; exit 3; }
[ -d tools/mcp/simgolf/node_modules ] || (cd tools/mcp/simgolf && npm ci --no-audit --no-fund >/dev/null 2>&1) || { echo "stuck_tag: npm ci failed"; exit 3; }
rm -rf build/shots/stuck_tag
mkdir -p build/logs build/shots/stuck_tag
rc=0
for g in frosted_mint original; do
  SIMGOLF_MUTE=1 node tests/native/stuck_tag.mjs "$g" "$g" "build/shots/stuck_tag/$g" | tee "build/logs/stuck_tag-$g.txt"
  r=${PIPESTATUS[0]}
  [ "$r" = 3 ] && exit 3
  [ "$r" = 0 ] || rc=1
done
exit $rc

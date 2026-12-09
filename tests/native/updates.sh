#!/usr/bin/env bash
# tests/native/updates.sh (card task-80): the Updates panel, the "is out" notice and the Check for updates
# switch, hidden desktop, muted (tests/native/updates.mjs): notice (stub feed, panel, Update now stops after
# the hash check) and off ([updates] check=0: no request). Exit 0 pass, 1 fail, 3 cannot run.
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
command -v node >/dev/null 2>&1 || { echo "updates test: node missing"; exit 3; }
[ -d tools/mcp/simgolf/node_modules ] || (cd tools/mcp/simgolf && npm ci --no-audit --no-fund >/dev/null 2>&1) || { echo "updates test: npm ci failed"; exit 3; }
rm -rf build/shots/updates; mkdir -p build/logs build/shots/updates build/tmp
rc=0
for mode in notice off; do
  SIMGOLF_MUTE=1 node tests/native/updates.mjs $mode "display=windowed;window=1920x1080" "build/shots/updates/$mode" | tee "build/logs/updates-$mode.txt"
  r=${PIPESTATUS[0]}; [ "$r" = 3 ] && exit 3; [ "$r" = 0 ] || rc=1
done
[ $rc = 0 ] && echo "updates test: all runs passed" || echo "updates test: FAILED"
exit $rc

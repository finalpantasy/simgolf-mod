#!/usr/bin/env bash
# tests/native/startup_flash.sh (card task-106): not one presented frame of the original front end while the
# Frosted Mint front end is on: the first seconds after launch, Build here, Load game, the championship
# list, 1080p and 4K, HD art on and off. Hidden desktop, muted, one game at a time.
# Exit 0 pass, 1 fail, 3 cannot run.
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
command -v node >/dev/null 2>&1 || { echo "startup flash test: node missing"; exit 3; }
[ -d tools/mcp/simgolf/node_modules ] || (cd tools/mcp/simgolf && npm ci --no-audit --no-fund >/dev/null 2>&1) || { echo "startup flash test: npm ci failed"; exit 3; }
rm -rf build/shots/flash
mkdir -p build/logs build/shots/flash
rc=0
run() {   # run <mode> <label> <art> <SIMGOLF_DISPLAY>
  SIMGOLF_ART_DEFAULT=$3 SIMGOLF_MUTE=1 node tests/native/startup_flash.mjs "$1" "$4" "build/shots/flash/$1-$2" | tee -a build/logs/startup-flash.txt
  local r=${PIPESTATUS[0]}
  [ "$r" = 3 ] && exit 3
  [ "$r" = 0 ] || rc=1
}
: > build/logs/startup-flash.txt
run startup hd-1080 upscaled "display=windowed;window=1920x1080"
run startup sd-1080 original "display=windowed;window=1920x1080"
run startup hd-4k upscaled "display=windowed;window=1920x1080;render=3840x2160"
run new hd-1080 upscaled "display=windowed;window=1920x1080"
run new sd-4k original "display=windowed;window=1920x1080;render=3840x2160"
run load hd-1080 upscaled "display=windowed;window=1920x1080"
run champ hd-1080 upscaled "display=windowed;window=1920x1080"
[ $rc = 0 ] && echo "startup flash test: all runs passed" || echo "startup flash test: FAILED"
exit $rc

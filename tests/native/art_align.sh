#!/usr/bin/env bash
# tests/native/art_align.sh (task-17): the art pack's hi-res sprites stay on
# golf's own sprites while the camera rests between tiles (task-37 sub-tile
# camera): middle drags by odd pixel amounts, then tools/art_align.py registers
# the presented picture against golf's own canvas pixels of the same frame
# (shift in canvas px, 1/3 px steps; 0 expected). Two runs, hidden and muted,
# 4K off screen: the showcase save, and a new game on a 100 x 100 map
# (map_scale 4). Exit 0 pass, 1 fail, 3 cannot run.
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
PY=${PYTHON:-python}
ART=${SIMGOLF_ART_DIR:-F:/dev/simgolf/art_local/upscaled}
SAVE=${ART_SAVE:-F:/dev/simgolf/game/Saved Games/Showcase Resort.sve}
[ -f "$ART/index.tsv" ] || { echo "art align test: no $ART/index.tsv (tools/upscale/make_index.py)"; exit 3; }
[ -f "$SAVE" ] || { echo "art align test: no save $SAVE"; exit 3; }
$PY -c "import PIL, numpy, scipy" 2>/dev/null || { echo "art align test: python with PIL, numpy, scipy missing"; exit 3; }
export SIMGOLF_MUTE=1
out=build/art/align
rm -rf "$out"; mkdir -p "$out"
D="render=3840x2160;ui_scale=auto;vsync=0;fps=60;art_dir=$ART;art=upscaled"
rc=0
node tools/art_align.mjs --out "$out/x1" --save "$SAVE" --display "$D" --pans "0,0 13,7 -21,9 27,-15 -6,-17 70,33" > "$out/x1.txt" 2>&1 \
  || { echo "FAIL x1 capture (see $out/x1.txt)"; rc=1; }
[ -f "$out/x1/pan5_hd.png" ] && { echo "map scale 1 (Showcase Resort):"; $PY -W ignore tools/art_align.py "$out/x1" --json "$out/x1.json" || rc=1; }
node tools/art_align.mjs --out "$out/x4" --new sandbox --env "SIMGOLF_MAP_SCALE=4" --display "$D" --pans "0,0 13,7 -21,9 27,-15 -6,-17" > "$out/x4.txt" 2>&1 \
  || { echo "FAIL x4 capture (see $out/x4.txt)"; rc=1; }
[ -f "$out/x4/pan4_hd.png" ] && { echo "map scale 4 (new game, 100 x 100):"; $PY -W ignore tools/art_align.py "$out/x4" --json "$out/x4.json" || rc=1; }
exit $rc

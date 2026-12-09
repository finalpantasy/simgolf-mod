#!/usr/bin/env bash
# tests/native/blimp_shadow.sh (task-72): the art pack must not draw the blimp's shadow as an opaque
# black box. Hidden, muted, 4K, "Showcase Resort": a probe run reads the tick, then the game freezes
# 40 ticks later with the camera on tile 31,12 and the FXS blimp put there (art_run.mjs --blimp).
# Checks, in HD (art=upscaled) and Pixel HD (art=pixel_hd): the area around the blimp holds no block of
# pure black pixels (the bug was ~700x550 px of them). Exit 0 pass, 1 fail, 3 cannot run.
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
PY=${PYTHON:-python}
ART=${SIMGOLF_ART_DIR:-F:/dev/simgolf/art_local/upscaled}
SAVE=${ART_SAVE:-F:/dev/simgolf/game/Saved Games/Showcase Resort.sve}
[ -f "$ART/index.tsv" ] || { echo "blimp shadow test: no $ART/index.tsv"; exit 3; }
[ -f "$SAVE" ] || { echo "blimp shadow test: no save $SAVE"; exit 3; }
$PY -c "import PIL" 2>/dev/null || { echo "blimp shadow test: python with PIL missing"; exit 3; }
export SIMGOLF_MUTE=1
out=build/art/blimp_shadow
rm -rf "$out"; mkdir -p "$out"
D="render=3840x2160;ui_scale=auto;vsync=0;fps=60;art_dir=$ART"
node tools/art_run.mjs --out "$out/probe" --save "$SAVE" --probe 1 --display "$D;art_pack=0" > "$out/probe.txt" 2>&1
tick=$($PY -c "import json;print(json.load(open('$out/probe/result.json')).get('tick') or 0)")
[ "$tick" -gt 0 ] 2>/dev/null || { echo "FAIL probe run: no game tick"; exit 1; }
for L in upscaled pixel_hd; do
  node tools/art_run.mjs --out "$out/$L" --save "$SAVE" --pausetick $((tick + 40)) --wait 3000 --display "$D;art=$L" --cams "31,12" --blimp "31,12" > "$out/$L.txt" 2>&1
done
$PY -W ignore - "$out" <<'PYEOF'
import sys
from PIL import Image
out = sys.argv[1]
fails = 0
for L in ("upscaled", "pixel_hd"):
    try:
        im = Image.open(f"{out}/{L}/blimp.png").convert("RGB").crop((1500, 400, 2500, 1100))
    except Exception as e:
        print(f"FAIL {L}: no blimp shot ({e})"); fails += 1; continue
    black = sum(1 for p in im.getdata() if p[0] < 6 and p[1] < 6 and p[2] < 6)
    ok = black < 3000
    print(("ok   " if ok else "FAIL ") + f"{L}: {black} pure black pixels around the blimp (limit 3000)")
    fails += 0 if ok else 1
sys.exit(1 if fails else 0)
PYEOF

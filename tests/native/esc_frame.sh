#!/usr/bin/env bash
# tests/native/esc_frame.sh (card task-88): with the Frosted Mint dialogs on, golf's old popup frame (lavender,
# drawn bottom left by the art pack's hi-res copy of the old panel) must not show beside the native Options menu.
# Hidden desktop, muted, 4K render, all art categories upscaled. A control run with ui.dialogs=original shows the
# old frame, so the check proves it can see it. Exit 0 pass, 1 fail, 3 cannot run.
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
PY=${PYTHON:-python}
ART=${SIMGOLF_ART_DIR:-F:/dev/simgolf/art_local/upscaled}
[ -f "$ART/index.tsv" ] || { echo "esc frame test: no $ART/index.tsv"; exit 3; }
$PY -c "import PIL" 2>/dev/null || { echo "esc frame test: python with PIL missing"; exit 3; }
here=$(pwd -W 2>/dev/null || pwd)
out=build/shots/esc_frame; rm -rf "$out"; mkdir -p "$out" build/logs
D="display=windowed;window=1920x1080;render=3840x2160;art_dir=$ART;art=upscaled"
run() {   # run <label> <SIMGOLF_DIALOGS>
  env SIMGOLF_MUTE=1 SIMGOLF_DIALOGS="$2" SIMGOLF_MODS="$here/tests/native/hud_frontend_original.ini" SIMGOLF_DISPLAY="$D" \
    powershell -NoProfile -File tools/ghost_run.ps1 -Script tests/native/esc_frame.txt -Shots "$out/$1" -TimeoutSec 300 -Log "build/logs/esc_frame-$1.log" \
    || { echo "FAIL $1: scripted run (build/logs/esc_frame-$1.log)"; return 1; }
}
run native frosted_mint || exit 1
run original original || exit 1
$PY -W ignore - "$out" <<'PYEOF'
import sys
from PIL import Image
out = sys.argv[1]
fails = []
def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok: fails.append(what)
def lav(n):
    im = Image.open(f"{out}/{n}/esc_menu.png").convert("RGB")
    w, h = im.size
    c = im.crop((0, h // 2, w // 3, h)).load()   # the old popup sits bottom left, away from the native menu
    cw, ch = w // 3, h - h // 2
    return sum(1 for y in range(0, ch, 2) for x in range(0, cw, 2)
               if c[x, y][2] > 150 and c[x, y][2] - c[x, y][0] > 25 and c[x, y][2] - c[x, y][1] > 25)
n, o = lav("native"), lav("original")
print(f"lavender frame pixels (sampled): native menu {n}, original menu {o}")
check(o > 2000, f"the check sees golf's old popup frame when it is shown (dialogs=original: {o})")
check(n <= 50, f"no old popup frame beside the Frosted Mint Options menu ({n}, limit 50)")
sys.exit(1 if fails else 0)
PYEOF

#!/usr/bin/env bash
# tests/native/hud_art_leak.sh (card task-81): with the Frosted Mint HUD on, the art pack's hi-res copies of golf's
# old HUD (portrait wheel, build tray, meters) must not show. Two hidden, muted runs of tools/art_run.mjs on the
# showcase save, frozen at the same tick: everything original, and everything original except the ui category
# upscaled. golf's UI art is the only thing that differs between them, and the old HUD is hidden, so the pictures
# must be identical (a leak shows as pixels that differ). A third run with ui.hud=original proves the check can
# see the old HUD: there the two pictures must differ. The runs wait (up to 90 s) until the HD textures of the frame have loaded (art_run --waitdrawn): a fixed 4 s wait made the control fail on a busy machine. Exit 0 pass, 1 fail, 3 cannot run.
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
PY=${PYTHON:-python}
ART=${SIMGOLF_ART_DIR:-F:/dev/simgolf/art_local/upscaled}
SAVE=${ART_SAVE:-F:/dev/simgolf/game/Saved Games/Showcase Resort.sve}
RES=${HUD_LEAK_RES:-1920x1080}
[ -f "$ART/index.tsv" ] || { echo "hud art leak test: no $ART/index.tsv"; exit 3; }
[ -f "$SAVE" ] || { echo "hud art leak test: no save $SAVE"; exit 3; }
$PY -c "import PIL" 2>/dev/null || { echo "hud art leak test: python with PIL missing"; exit 3; }
export SIMGOLF_MUTE=1
out=${HUD_LEAK_OUT:-build/art/hud_leak}
rm -rf "$out"; mkdir -p "$out"
D="render=$RES;ui_scale=auto;vsync=0;fps=60;art_dir=$ART"
node tools/art_run.mjs --out "$out/probe" --save "$SAVE" --probe 1 --display "$D;art_pack=0" > "$out/probe.txt" 2>&1
tick=$($PY -c "import json;print(json.load(open('$out/probe/result.json')).get('tick') or 0)")
[ "$tick" -gt 0 ] 2>/dev/null || { echo "FAIL probe run: no game tick (see $out/probe.txt)"; exit 1; }
at=$((tick + 40))
orig_hud=$'[ui]\nhud=original\n'
run() {   # run <name> <display extra> [mods] [wait for the HD textures: 1]
  node tools/art_run.mjs --out "$out/$1" --save "$SAVE" --pausetick $at --wait 4000 ${4:+--waitdrawn 90000} --display "$D;$2" ${3:+--mods "$3"} > "$out/$1.txt" 2>&1
}
run base "art=original"
run ui "art=original;art_ui=upscaled" "" 1
run old_base "art=original" "$orig_hud"
run old_ui "art=original;art_ui=upscaled" "$orig_hud" 1
$PY -W ignore - "$out" <<'PYEOF'
import sys
from PIL import Image, ImageChops
out = sys.argv[1]
fails = []
def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok: fails.append(what)
def img(n):
    try: return Image.open(f"{out}/{n}/course.png").convert("RGB")
    except Exception as e: return None
def ndiff(a, b):
    bb = ImageChops.difference(a, b).convert("L").point(lambda v: 255 if v > 8 else 0)
    return sum(1 for v in bb.getdata() if v)
im = {n: img(n) for n in ("base", "ui", "old_base", "old_ui")}
for n, v in im.items(): check(v is not None, f"{n}: course shot taken")
if fails: sys.exit(1)
d_hud = ndiff(im["base"], im["ui"])
d_old = ndiff(im["old_base"], im["old_ui"])
print(f"differing pixels: new HUD {d_hud}, original HUD {d_old}")
check(d_old > 2000, f"the check sees golf's old HUD art when it is shown (ui.hud=original: {d_old} px differ)")
check(d_hud <= 50, f"no old HUD art with the Frosted Mint HUD and HD ui art ({d_hud} px differ, limit 50)")
sys.exit(1 if fails else 0)
PYEOF

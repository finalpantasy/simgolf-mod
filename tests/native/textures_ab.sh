#!/usr/bin/env bash
# tests/native/textures_ab.sh (card task-71): the three Textures looks (HD, Pixel HD, Original) change the picture
# and nothing else. Three hidden, muted runs of tools/art_run.mjs on the showcase save at 1080p, frozen at the
# same game tick with the same random seed: the pictures differ, the game's state (tick, money, date, golfers,
# cash flow numbers read through the bridge) is identical. Exit 0 pass, 1 fail, 3 cannot run.
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
PY=${PYTHON:-python}
ART=${SIMGOLF_ART_DIR:-F:/dev/simgolf/art_local/upscaled}
SAVE=${ART_SAVE:-F:/dev/simgolf/game/Saved Games/Showcase Resort.sve}
[ -f "$ART/index.tsv" ] || { echo "textures test: no $ART/index.tsv"; exit 3; }
[ -f "$SAVE" ] || { echo "textures test: no save $SAVE"; exit 3; }
$PY -c "import PIL" 2>/dev/null || { echo "textures test: python with PIL missing"; exit 3; }
export SIMGOLF_MUTE=1
out=build/art/textures_ab
rm -rf "$out"; mkdir -p "$out"
D="render=1920x1080;ui_scale=auto;vsync=0;fps=60;art_dir=$ART"
node tools/art_run.mjs --out "$out/probe" --save "$SAVE" --probe 1 --display "$D;art_pack=0" > "$out/probe.txt" 2>&1
tick=$($PY -c "import json;print(json.load(open('$out/probe/result.json')).get('tick') or 0)")
[ "$tick" -gt 0 ] 2>/dev/null || { echo "FAIL probe run: no game tick (see $out/probe.txt)"; exit 1; }
at=$((tick + 40))
for look in original hd pixel_hd; do
  node tools/art_run.mjs --out "$out/$look" --save "$SAVE" --pausetick $at --wait 4000 --display "$D;art_textures=$look" > "$out/$look.txt" 2>&1
done
$PY -W ignore - "$out" <<'PYEOF'
import json, sys
from PIL import Image, ImageChops
out = sys.argv[1]
fails = []
def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok: fails.append(what)
def res(n):
    try: return json.load(open(f"{out}/{n}/result.json"))
    except Exception as e: return {"error": f"no result ({e})"}
r = {n: res(n) for n in ("original", "hd", "pixel_hd")}
for n, v in r.items():
    check(not v.get("error") and v.get("paused_tick"), f"{n}: frozen at tick {v.get('paused_tick')} ({(v.get('error') or 'ok')[:120]})")
if fails: sys.exit(1)
st = {n: json.dumps([v.get("paused_tick"), v.get("frozen")], sort_keys=True) for n, v in r.items()}
check(len(set(st.values())) == 1, f"game state identical in all three looks (tick, money, date): {st['original']}")
def img(n): return Image.open(f"{out}/{n}/course.png").convert("RGB")
def log(n): return open(f"{out}/{n}/golf.log", encoding="utf-8", errors="replace").read()
check(ImageChops.difference(img("original"), img("hd")).getbbox() is not None, "HD differs from Original")
check(ImageChops.difference(img("hd"), img("pixel_hd")).getbbox() is not None, "Pixel HD differs from HD")
check(ImageChops.difference(img("original"), img("pixel_hd")).getbbox() is not None, "Pixel HD differs from Original")
check("looks: people=upscaled buildings=upscaled trees=upscaled terrain=upscaled animals=upscaled ui=upscaled effects=upscaled" in log("hd"), "HD: every category upscaled")
check("looks: people=locked buildings=locked trees=locked terrain=locked animals=locked ui=locked effects=locked" in log("pixel_hd"), "Pixel HD: every category locked (game colours)")
check("looks: people=original buildings=original trees=original terrain=original animals=original ui=original effects=original" in log("original"), "Original: every category original")
sys.exit(1 if fails else 0)
PYEOF

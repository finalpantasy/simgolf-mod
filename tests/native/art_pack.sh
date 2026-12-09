#!/usr/bin/env bash
# tests/native/art_pack.sh (task-17): the art pack on the hidden desktop,
# muted, at 4K off screen, on the showcase save "Showcase Resort" (or
# ART_SAVE). Four runs of tools/art_run.mjs through the bridge:
#   probe     reads the save's game tick
#   off       art_pack=0 (the pack never starts: the build as before)
#   original  art=original (the pack runs, every category original)
#   mix       art=upscaled with people=locked, art_selftest=300; then the
#             mods store switches everything to original while playing
# off, original and mix freeze at the same tick with the same random seed.
# Checks: off and original are pixel-identical (title and course); mix
# differs on both; the tagging self-test matches the original frames; every
# texture loads; hi-res sprites draw on the course and in golf's UI; the live
# switch is seen. Load time, memory and frame time go to the log.
# Exit 0 pass, 1 fail, 3 cannot run (no art_local/upscaled/index.tsv).
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
PY=${PYTHON:-python}
ART=${SIMGOLF_ART_DIR:-F:/dev/simgolf/art_local/upscaled}
SAVE=${ART_SAVE:-F:/dev/simgolf/game/Saved Games/Showcase Resort.sve}
[ -f "$ART/index.tsv" ] || { echo "art pack test: no $ART/index.tsv (tools/upscale/make_index.py)"; exit 3; }
[ -f "$SAVE" ] || { echo "art pack test: no save $SAVE"; exit 3; }
$PY -c "import PIL" 2>/dev/null || { echo "art pack test: python with PIL missing"; exit 3; }
export SIMGOLF_MUTE=1
out=build/art/test
rm -rf "$out"; mkdir -p "$out"
D="render=3840x2160;ui_scale=auto;vsync=0;fps=60;art_dir=$ART"
node tools/art_run.mjs --out "$out/probe" --save "$SAVE" --probe 1 --display "$D;art_pack=0" > "$out/probe.txt" 2>&1
tick=$($PY -c "import json;print(json.load(open('$out/probe/result.json')).get('tick') or 0)")
[ "$tick" -gt 0 ] 2>/dev/null || { echo "FAIL probe run: no game tick (see $out/probe.txt)"; exit 1; }
at=$((tick + 40))
node tools/art_run.mjs --out "$out/off" --save "$SAVE" --pausetick $at --wait 5000 --display "$D;art_pack=0" > "$out/off.txt" 2>&1
node tools/art_run.mjs --out "$out/original" --save "$SAVE" --pausetick $at --wait 5000 --display "$D;art=original" > "$out/original.txt" 2>&1
# the mix comes from mods.ini [art] (SIMGOLF_DISPLAY would hold it against the live switch)
node tools/art_run.mjs --out "$out/mix" --save "$SAVE" --pausetick $at --wait 8000 --resume 1 --hold 12000 --live "art.look=original" \
  --mods $'[art]\nlook=upscaled\npeople=locked\n' --display "$D;art_selftest=300;art_log=2" > "$out/mix.txt" 2>&1

$PY -W ignore - "$out" <<'EOF'
import json, re, sys
from PIL import Image, ImageChops
out = sys.argv[1]
fails = []
def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok: fails.append(what)
def res(n):
    try: return json.load(open(f"{out}/{n}/result.json"))
    except Exception as e: return {"error": f"no result ({e})"}
def img(n, s): return Image.open(f"{out}/{n}/{s}.png").convert("RGB")
def log(n): return open(f"{out}/{n}/golf.log", encoding="utf-8", errors="replace").read()
r = {n: res(n) for n in ("off", "original", "mix")}
for n, v in r.items():
    check(not v.get("error"), f"{n} run finished frozen at tick {v.get('paused_tick')} ({(v.get('error') or 'ok')[:160]})")
if fails: sys.exit(1)
for s in ("title", "course"):
    check(ImageChops.difference(img("off", s), img("original", s)).getbbox() is None,
          f"{s}: art=original is pixel-identical to the art pack off (3840x2160)")
    box = ImageChops.difference(img("off", s), img("mix", s)).getbbox()
    check(box is not None, f"{s}: upscaled art changes the picture (box {box})")
L = log("mix")
m = re.search(r"art: (\d+) files indexed from .* in ([\d.]+) ms", L)
check(bool(m), f"index loaded: {m.group(1) if m else '?'} files in {m.group(2) if m else '?'} ms")
check("art: pack off (art_pack=0)" in log("off"), "art_pack=0: the pack never starts")
sel = re.findall(r"art: selftest (\d+) frames checked, mean match ([\d.]+), best f-1/f/f\+1 (\d+)/(\d+)/(\d+)", L)
if sel:
    n, mean, a, b, c = sel[-1]
    check(int(n) >= 100 and float(mean) >= 0.98 and int(b) >= 10 * (int(a) + int(c) + 1),
          f"frame tagging self-test: {n} frames, mean pixel match {mean}, best frame f-1/f/f+1 {a}/{b}/{c}")
else:
    check(False, "frame tagging self-test ran")
loads = re.findall(r"loads (\d+) ok (\d+) failed, ([\d.]+) ms avg", L)
check(bool(loads) and int(loads[-1][0]) > 200 and int(loads[-1][1]) == 0,
      f"textures load: {loads[-1][0] if loads else 0} ok, {loads[-1][1] if loads else '?'} failed, {loads[-1][2] if loads else '?'} ms each")
lists = re.findall(r"last lists (\d+) course \+ (\d+) on top", L)
check(any(int(a) > 50 and int(b) > 5 for a, b in lists), f"hi-res sprites on the course and in golf's UI (lists {lists[-3:] if lists else []})")
cats = re.findall(r"recorded by category: people (\d+) buildings (\d+) trees (\d+) terrain (\d+) animals (\d+) ui (\d+) effects (\d+)", L)
check(bool(cats) and all(int(x) > 0 for x in (cats[-1][0], cats[-1][1], cats[-1][2], cats[-1][5])),
      f"people, buildings, trees and UI recorded (last 5 s: {cats[-1] if cats else '?'})")
check(bool(re.search(r"art: terrain \d+ textures upscaled", L)), "terrain textures upscaled")
check(bool(re.search(r"art: [0-9]+ files indexed .*looks: people=locked buildings=upscaled trees=upscaled terrain=upscaled animals=upscaled ui=upscaled effects=upscaled", L)),
      "mods.ini [art] mix: people locked, the rest upscaled")
check(bool(re.search(r"art: looks now people=locked buildings=original trees=original terrain=original animals=original ui=original effects=original", L)),
      "the mods store switches looks while playing (art.look=original; people stays locked by its own key)")
rend = re.findall(r"art: render \d+ frames, ([\d.]+) entries/frame, ([\d.]+) drawn/frame, ([\d.]+) ms/frame drawing; (\d+) textures ([\d.]+) MB", L)
hd = re.findall(r"hd: ([\d.]+) fps, frame ms avg ([\d.]+) min [\d.]+ p99 ([\d.]+)", L)
mix = r["mix"]
mem = [p.get("working_set_mb") for p in mix.get("perf", [])]
print(f"info load {mix.get('load_ms')} ms (off {r['off'].get('load_ms')} ms); working set {mem} MB (off {[p.get('working_set_mb') for p in r['off'].get('perf', [])]} MB)")
if rend: print(f"info render: {rend[-1][0]} entries, {rend[-1][1]} drawn per frame, {rend[-1][2]} ms drawing; {rend[-1][3]} textures {rend[-1][4]} MB")
if hd: print(f"info presented {hd[-1][0]} fps (capped 60), frame ms avg {hd[-1][1]} p99 {hd[-1][2]}")
sys.exit(1 if fails else 0)
EOF

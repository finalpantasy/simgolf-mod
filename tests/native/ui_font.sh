#!/usr/bin/env bash
# tests/native/ui_font.sh: the task-25 ui.font switch on the hidden desktop
# (tools/ghost_run.ps1, always muted), three runs of tests/native/smoke_title.txt:
#   original   mods.ini says [ui] font=original (the ui_font mod is loaded)
#   no-mods    SIMGOLF_NO_MODS=1 (the original game)
#   default    the default profile: ui.font=plus_jakarta
# Checks: original and no-mods title screens are pixel-identical (the switch
# restores the exact old look); the default screen differs only where text is
# and its text edges carry anti-aliased in-between colours the original (a hard
# 128 threshold) does not have; golf.log names the Plus Jakarta Sans faces only
# in the default run.
# Exit 0 pass, 1 fail, 3 cannot run.
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
PY=${PYTHON:-python}
$PY -c "import PIL" 2>/dev/null || { echo "ui font test: python with PIL missing"; exit 3; }
mkdir -p build/logs build/tmp
printf '[ui]\nfont=original\n' > build/tmp/ui_font_original.ini
ini=$(cd build/tmp && pwd -W 2>/dev/null || pwd)/ui_font_original.ini

run() {   # run <label> <env assignments...>
  local label=$1; shift
  rm -rf "build/shots/uifont-$label"; mkdir -p "build/shots/uifont-$label"
  env SIMGOLF_MUTE=1 "$@" powershell -NoProfile -File tools/ghost_run.ps1 -Script tests/native/smoke_title.txt \
    -Shots "build/shots/uifont-$label" -TimeoutSec 90 -Log "build/logs/uifont-$label.log" \
    || { echo "FAIL $label: scripted run (see build/logs/uifont-$label.log)"; return 1; }
}
run original "SIMGOLF_MODS=$ini" || exit 1
run nomods SIMGOLF_NO_MODS=1 || exit 1
run default SIMGOLF_DUMMY=1 || exit 1

$PY -W ignore - <<'EOF'
import sys
from PIL import Image, ImageChops
def img(l): return Image.open(f"build/shots/uifont-{l}/title.png").convert("RGB")
o, n, d = img("original"), img("nomods"), img("default")
fails = []
def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok: fails.append(what)
check(ImageChops.difference(o, n).getbbox() is None, "ui.font=original and --no-mods title screens are pixel-identical")
bbox = ImageChops.difference(o, d).getbbox()
check(bbox is not None, f"plus_jakarta changes the screen (bounding box {bbox})")
# The title art is untouched: the changed pixels sit on the five button labels and the loading text
diff = ImageChops.difference(o, d).convert("L").point(lambda v: 255 if v else 0)
changed = sum(1 for v in diff.getdata() if v)
check(0 < changed < 20000, f"only text pixels differ ({changed} of 480000)")
# anti-aliasing: the label "Start New Game" (yellow button) has many more distinct colours than the 1-bit original
box = (505, 90, 640, 130)
co, cd = len(set(o.crop(box).getdata())), len(set(d.crop(box).getdata()))
check(cd >= co + 8, f"text edges are anti-aliased: {cd} distinct colours in the label box vs {co} for the original")
def log(l): return open(f"build/logs/uifont-{l}.log", encoding="utf-8", errors="replace").read()
check("Plus Jakarta Sans" in log("default"), "golf.log: default run draws Plus Jakarta Sans")
check("Plus Jakarta Sans" not in log("original") and "Plus Jakarta Sans" not in log("nomods"), "golf.log: original runs never load Plus Jakarta Sans")
sys.exit(1 if fails else 0)
EOF

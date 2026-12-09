#!/usr/bin/env bash
# tests/native/hd_tall.sh (task-3 B4/B5), hidden desktop, muted:
#   1. tall canvas: 1920x1080 with ui_scale=auto gives a 1280x720 canvas; the
#      wheel (now 120 px lower) opens the build panel, the sand trap tool is
#      picked from it and painted on the course (tests/native/hd_tall_build.txt);
#      sand appears where the drags went.
#   2. smooth scrolling: W/A/S/D pans while every presented frame is logged
#      (tests/native/hd_smooth.txt); the course layer must pass through
#      in-between positions (not only whole tiles) between game frames.
# Exit 0 pass, 1 fail, 3 cannot run.
set -uo pipefail
cd "$(dirname "$0")/../.."
PY=${PYTHON:-python}
$PY -c "import PIL" 2>/dev/null || { echo "hd_tall: python with PIL missing"; exit 3; }
mkdir -p build/logs
rm -rf build/shots/tallb build/shots/smooth
SIMGOLF_MUTE=1 SIMGOLF_DISPLAY="render=1920x1080;ui_scale=auto;vsync=0;fps=60" powershell -NoProfile -File tools/ghost_run.ps1 \
  -Script tests/native/hd_tall_build.txt -Shots build/shots/tallb -TimeoutSec 150 -Log build/logs/hd-tall-build.log \
  || { echo "FAIL tall canvas: scripted run (build/logs/hd-tall-build.log)"; exit 1; }
csv="$(pwd -W)/build/logs/hd-smooth.csv"
SIMGOLF_MUTE=1 SIMGOLF_DISPLAY="render=1920x1080;ui_scale=auto;vsync=0;fps=120;fpslog=$csv" powershell -NoProfile -File tools/ghost_run.ps1 \
  -Script tests/native/hd_smooth.txt -Shots build/shots/smooth -TimeoutSec 150 -Log build/logs/hd-smooth.log \
  || { echo "FAIL smooth scrolling: scripted run (build/logs/hd-smooth.log)"; exit 1; }
$PY - <<'PY'
import csv, re, sys, warnings
warnings.simplefilter("ignore", DeprecationWarning)
from PIL import Image
fails = []
def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok: fails.append(what)
log = open("build/logs/hd-tall-build.log", encoding="utf-8", errors="replace").read()
check("game canvas 1280x720 (canvas=auto, ui scale 1.5)" in log, "1920x1080, ui_scale=auto: canvas 1280x720 at 1.5x")
box = (0, 80, 1280, 470)   # the course above the build panel, around the three drags (canvas pixels)
def sandy(n):
    im = Image.open(f"build/shots/tallb/{n}.png").convert("RGB").crop(box)
    return [r > 175 and g > 165 and b > 130 and r - b < 80 for r, g, b in im.getdata()]
new = sum(a and not b for a, b in zip(sandy("b1_frame"), sandy("b0_frame")))
check(new >= 300, f"wheel -> build panel -> sand trap -> drags on the course: {new} new sand pixels")
rows = [r for r in csv.DictReader(open("build/logs/hd-smooth.csv")) if r.get("cam_y")]
moving = [abs(float(r["course_dx"])) + abs(float(r["course_dy"])) for r in rows]
mid = [m for m in moving if 0.5 < m]
steps = len({(r["cam_x"], r["cam_y"]) for r in rows})
check(len(mid) >= 60 and steps >= 5,
      f"smooth scrolling: {len(mid)} presented frames between camera positions over {steps} camera steps")
sys.exit(1 if fails else 0)
PY

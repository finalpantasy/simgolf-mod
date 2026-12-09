#!/usr/bin/env bash
# tests/native/hud.sh (cards task-26/task-30/task-26c): the Frosted Mint HUD in
# game, hidden desktop, muted.
#   0. the default layout (jwe, the owner's pick R5: stats cluster top right,
#      toolbar bottom left, camera pill bottom right) clicked through at
#      1920x1080 and at 3840x2160 (tests/native/hud_click_jwe.txt): every
#      toolbar button, tray tab and tool runs the original control, the tray
#      stays open while a tool places on the course and folds away on Esc, the toolbar button brings it
#      back, the stats cluster text keeps 7:1 contrast, the HUD stays put when
#      the (sub-tile) camera moves the course, and the toolbar still works after.
#   1. the regular layout (hud_regular.ini) click-through at 1920x1080 (tests/native/hud_click.txt): every dock
#      button, a tray tab, a terrain tool painted on the course, an amenity, a
#      building lot, an elevation tool, the camera buttons, play/pause, the
#      Reports and Menu popups; golf.log's "hud: state" lines must show the
#      original game state each click asks for (the original handlers ran).
#   2. ui.hud=original (mods.ini [ui] hud=original): the original HUD, no new
#      HUD lines in golf.log, the old wheel back in the frame's bottom left.
#   --evidence: also 3. the same click-through rendered at 3840x2160, and
#      copies of the 1080p and 4K shots to evidence/ui-kit/game-*.png, the
#      results to evidence/ui-hud-<rev>.txt.
# Exit 0 pass, 1 fail, 3 cannot run.
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
PY=${PYTHON:-python}
$PY -c "import PIL" 2>/dev/null || { echo "hud test: python with PIL missing"; exit 3; }
evidence=${1:-}
mkdir -p build/logs build/tmp

run() {   # run <label> <SIMGOLF_DISPLAY> <script> [env...]
  local label=$1 disp=$2 script=$3; shift 3
  rm -rf "build/shots/hud-$label"; mkdir -p "build/shots/hud-$label"
  env SIMGOLF_MUTE=1 SIMGOLF_DISPLAY="$disp" "$@" powershell -NoProfile -File tools/ghost_run.ps1 -Script "$script" \
    -Shots "build/shots/hud-$label" -TimeoutSec 240 -Log "build/logs/hud-$label.log" \
    || { echo "FAIL $label: scripted run (build/logs/hud-$label.log)"; return 1; }
}

here=$(pwd -W 2>/dev/null || pwd)
run jwe "display=windowed;window=1920x1080" tests/native/hud_click_jwe.txt || exit 1
run jwe4k "display=windowed;window=1920x1080;render=3840x2160" tests/native/hud_click_jwe.txt || exit 1
run click "display=windowed;window=1920x1080" tests/native/hud_click.txt "SIMGOLF_MODS=$here/tests/native/hud_regular.ini" || exit 1
ini=$here/tests/native/hud_original.ini
run original "display=windowed;window=1920x1080" tests/native/hd_course.txt "SIMGOLF_MODS=$ini" || exit 1
if [ "$evidence" = "--evidence" ]; then
  run click4k "display=windowed;window=1920x1080;render=3840x2160" tests/native/hud_click.txt "SIMGOLF_MODS=$here/tests/native/hud_regular.ini" || exit 1
fi

rev=$(git rev-parse --short HEAD)
$PY - "$evidence" "$rev" <<'PY'
import re, shutil, sys, os, warnings
warnings.simplefilter("ignore", DeprecationWarning)
from PIL import Image
evidence, rev = sys.argv[1], sys.argv[2]
out, fails = [], []
def check(ok, what):
    out.append(("ok   " if ok else "FAIL ") + what)
    if not ok: fails.append(what)

def steps(log):
    """state after each '... step NAME' line: the last 'hud: state' before the next step
    (plus 'tray': 1 while the tray is tucked away, from the 'hud: tray' lines)"""
    st, cur, name, tray, bar, ui = {}, None, None, 0, 0, 0
    for line in open(log, encoding="utf-8", errors="replace"):
        m = re.search(r"step (\w+)$", line.strip())
        if m:
            if name: st[name] = dict(cur or {}, tray=tray, bar=bar, ui=ui)
            name = m.group(1)
            continue
        m = re.match(r"hud: bar (open|collapsed)", line.strip())
        if m: bar = 1 if m.group(1) == "open" else 0
        m = re.match(r"hud: ui (hidden|shown)", line.strip())
        if m: ui = 1 if m.group(1) == "hidden" else 0
        m = re.match(r"hud: state (.*)", line.strip())
        if m:
            v = m.group(1).split()
            cur = dict(zip(v[0::2], map(int, v[1::2])))
        m = re.match(r"hud: tray (tucked|shown)", line.strip())
        if m:
            tray = 1 if m.group(1) == "tucked" else 0
    if name: st[name] = dict(cur or {}, tray=tray, bar=bar, ui=ui)
    return st

def verify(label, log):
    s = steps(log)
    want = [  # step, what it should leave the game in
        ("course", "dock 0", lambda d: d["dock"] == 0),
        ("sand", "Course tray, sand trap tool (id 7)", lambda d: d["dock"] == 0 and d["terrain"] == 7),
        ("extras", "amenities tray open", lambda d: d["dock"] == 0 and d["amenities"] == 1),
        ("path", "pathway armed (build tool 0)", lambda d: d["amenities"] == 1 and d["build"] == 0),
        ("buildings", "buildings tray (dock 1)", lambda d: d["dock"] == 1 and d["elevation"] == 0),
        ("lot", "first lot armed (Putting Green, build tool 6)", lambda d: d["build"] == 6),
        ("landscape", "elevation tray, elevation editing on", lambda d: d["dock"] == 1 and d["elevation"] == 1 and d["elev_edit"] == 1),
        ("square", "square elevation tool", lambda d: d["elev_tool"] == 1),
        ("people", "people tray (dock 2)", lambda d: 2 <= d["dock"] <= 4),
        ("close", "dock closed (5)", lambda d: d["dock"] == 5),
        ("zoomout", "zoomed out (2)", lambda d: d["zoom"] == 2),
        ("zoomin", "zoomed in (4)", lambda d: d["zoom"] == 4),
        ("rotl", "rotated left (6)", lambda d: d["rot"] == 6),
        ("rotr", "rotated back (0)", lambda d: d["rot"] == 0),
        ("pause", "paused", lambda d: d["paused"] == 1),
        ("play", "running", lambda d: d["paused"] == 0),
    ]
    for step, what, ok in want:
        d = s.get(step)
        check(d is not None and ok(d), f"{label}: {step}: {what}" + ("" if d else " (no state line)"))
    txt = open(log, encoding="utf-8", errors="replace").read()
    check("hud: click (72,549)" in txt, f"{label}: Reports opens the original Information menu (wheel i)")
    check("hud: click (130,579)" in txt, f"{label}: Menu opens the original System Functions menu (wheel wrench)")
    check("exit 0" in txt or "quit" in txt, f"{label}: the run ended normally")

def verify_jwe(label, log):
    s = steps(log)
    want = [  # step, what it should leave the game and the HUD in
        ("collapsed", "the build bar starts collapsed to one button, tray closed", lambda d: d["bar"] == 0 and d["ui"] == 0),
        ("baropen", "the button opens the bar (no category is open yet)", lambda d: d["bar"] == 1 and d["dock"] == 5),
        ("course", "Course tray (dock 0) opened by the category", lambda d: d["dock"] == 0 and not d["tray"] and d["bar"] == 1),
        ("sand", "sand trap tool (terrain 7)", lambda d: d["dock"] == 0 and d["terrain"] == 7),
        ("paint", "a click on the course while the Sand tool places keeps the bar and tray open (task-112), the tool stays armed", lambda d: d["tray"] == 0 and d["bar"] == 1 and d["dock"] == 0 and d["terrain"] == 7),
        ("untuck", "and they are still there a moment later (dock still 0)", lambda d: d["tray"] == 0 and d["bar"] == 1 and d["dock"] == 0),
        ("esc", "Esc folds the bar and tray away", lambda d: d["tray"] == 1 and d["bar"] == 0 and d["dock"] == 0),
        ("back", "the button and Course bring it back", lambda d: d["tray"] == 0 and d["bar"] == 1 and d["dock"] == 0),
        ("hide", "the hide key (U) hides the whole HUD", lambda d: d["ui"] == 1),
        ("hidekey", "hidden: the game still takes keys (p arms the pathway)", lambda d: d["ui"] == 1 and d["amenities"] == 1 and d["build"] == 0),
        ("hidekeyback", "hidden: Enter clears the tool again", lambda d: d["ui"] == 1 and d["build"] == -1),
        ("show", "the hide key shows it again, the bar as it was", lambda d: d["ui"] == 0 and d["bar"] == 1),
        ("extras", "amenities tray open", lambda d: d["dock"] == 0 and d["amenities"] == 1),
        ("path", "pathway armed (build tool 0)", lambda d: d["amenities"] == 1 and d["build"] == 0),
        ("buildings", "buildings tray (dock 1)", lambda d: d["dock"] == 1 and d["elevation"] == 0),
        ("lot", "rotatable Snack Bar armed (build tool 7)", lambda d: d["build"] == 7),
        ("landscape", "elevation tray, elevation editing on", lambda d: d["dock"] == 1 and d["elevation"] == 1 and d["elev_edit"] == 1),
        ("square", "square elevation tool", lambda d: d["elev_tool"] == 1),
        ("people", "people tray (dock 2)", lambda d: 2 <= d["dock"] <= 4),
        ("staff", "Staff tab (employee overlay)", lambda d: d["staff"] == 1),
        ("golfers", "Golfers tab (overlay off)", lambda d: d["staff"] == 0),
        ("close", "dock closed (5)", lambda d: d["dock"] == 5),
        ("zoomout", "zoomed out (2)", lambda d: d["zoom"] == 2),
        ("zoomin", "zoomed in (4)", lambda d: d["zoom"] == 4),
        ("rotl", "rotated left (6)", lambda d: d["rot"] == 6),
        ("rotr", "rotated back (0)", lambda d: d["rot"] == 0),
        ("pause", "paused", lambda d: d["paused"] == 1),
        ("play", "running", lambda d: d["paused"] == 0),
        ("panland", "the toolbar still works after the camera moved (Landscape, dock 1)", lambda d: d["dock"] == 1 and d["elevation"] == 1),
    ]
    for step, what, ok in want:
        d = s.get(step)
        check(d is not None and ok(d), f"{label}: {step}: {what}" + ("" if d else " (no state line)"))
    # rotating what is placed: the Tab key reaches the game (shape counter +1), the tray's Rotate button does the same
    check((s.get('lot') or {}).get('build') == 7, f"{label}: rotation fixture selects the Snack Bar (rotatable building tool 7)")
    def shape(step): return (s.get(step) or {}).get("shape", -99)
    check(shape("tabkey") == shape("lot") + 1, f"{label}: the Tab key reaches the game with the HUD on (shape {shape('lot')} -> {shape('tabkey')})")
    check(shape("rotate") == shape("tabkey") + 1, f"{label}: the Buildings tray's Rotate (Tab) button rotates the lot (shape {shape('tabkey')} -> {shape('rotate')})")
    check((s.get("trees") or {}).get("terrain") == 13, f"{label}: trees: a tree armed (terrain 13)")
    check(shape("treerot") == shape("trees") + 1, f"{label}: the Course tray's Rotate (Tab) button rotates the tree (shape {shape('trees')} -> {shape('treerot')})")
    txt = open(log, encoding="utf-8", errors="replace").read()
    check("hud: click (72,549)" in txt, f"{label}: Reports opens the original Information menu (wheel i)")
    check("hud: click (130,579)" in txt, f"{label}: Menu opens the original System Functions menu (wheel wrench)")
    check("exit 0" in txt or "quit" in txt, f"{label}: the run ended normally")

def lum(c):
    def f(v):
        v /= 255.0
        return v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2])

def cluster_box(im):
    """the stats cluster's inner area (money to the date), scaled from 1080p"""
    k = im.size[1] / 1080.0
    return (int(1430 * k), int(22 * k), int(1795 * k), int(52 * k))

def verify_jwe_shots(label, shots):
    # 7:1 text contrast in the stats cluster: the darkest pixels (the text) against the panel
    im = Image.open(f"{shots}/hud_closed.png").convert("RGB")
    px = sorted(im.crop(cluster_box(im)).getdata(), key=lum)
    bg = px[len(px) // 2]
    ink = px[: max(8, len(px) // 400)]
    ink_l = sum(lum(c) for c in ink) / len(ink)
    ratio = (lum(bg) + 0.05) / (ink_l + 0.05)
    check(ratio >= 7.0, f"{label}: stats cluster text contrast {ratio:.1f}:1 (need 7:1)")
    # the hide key: the stats cluster is gone from the hidden shot, back in the shown one
    hi = Image.open(f"{shots}/hud_hidden.png").convert("RGB")
    sh = Image.open(f"{shots}/hud_shown.png").convert("RGB")
    bx = cluster_box(hi)
    ch, cs = hi.crop(bx), sh.crop(bx)
    diff = sum(1 for p, q in zip(ch.getdata(), cs.getdata()) if sum(abs(x - y) for x, y in zip(p, q)) > 60)
    check(diff > 0.2 * ch.size[0] * ch.size[1], f"{label}: hide key: the stats cluster is gone while hidden, back when shown ({diff} changed pixels)")
    # the HUD does not move with the course: the cluster's text pixels are the same before and after a pan
    a = Image.open(f"{shots}/hud_cam_a.png").convert("RGB")
    b = Image.open(f"{shots}/hud_cam_c.png").convert("RGB")
    def dark(img):
        c = img.crop(cluster_box(img))
        w, h = c.size
        d = c.load()
        return {(x, y) for y in range(h) for x in range(w) if lum(d[x, y]) < 0.06}
    da, db = dark(a), dark(b)
    same = len(da & db) / max(1, len(da | db))
    check(len(da) > 40 and same > 0.97, f"{label}: the stats cluster does not move when the camera does ({len(da)} text pixels, {same:.0%} identical)")
    # ... while the course did move
    w, h = a.size
    box = (w // 4, h // 4, 3 * w // 4, h // 2)
    a2 = Image.open(f"{shots}/hud_cam_b.png").convert("RGB")
    ca, cb = a.crop(box), a2.crop(box)
    diff = sum(1 for p, q in zip(ca.getdata(), cb.getdata()) if sum(abs(x - y) for x, y in zip(p, q)) > 60)
    check(diff > 0.05 * ca.size[0] * ca.size[1], f"{label}: the camera really moved the course in this run ({diff} changed pixels)")

verify("1920x1080 regular", "build/logs/hud-click.log")
if evidence == "--evidence":
    verify("3840x2160 regular", "build/logs/hud-click4k.log")
verify_jwe("1920x1080 jwe", "build/logs/hud-jwe.log")
verify_jwe("3840x2160 jwe", "build/logs/hud-jwe4k.log")
verify_jwe_shots("1920x1080 jwe", "build/shots/hud-jwe")
verify_jwe_shots("3840x2160 jwe", "build/shots/hud-jwe4k")

# the new HUD hides the old wheel: lavender wheel pixels in the frame's bottom left
def lavender(png):
    im = Image.open(png).convert("RGB")
    w, h = im.size
    box = im.crop((0, h - 150, 200, h))
    return sum(1 for r, g, b in box.getdata() if b > 150 and r > 110 and g > 110 and b - g > 25 and abs(r - g) < 40)
orig_log = open("build/logs/hud-original.log", encoding="utf-8", errors="replace").read()
check("hud: state" not in orig_log, "ui.hud=original: the new HUD never runs")
lo = lavender("build/shots/hud-original/course.png")
check(lo > 1500, f"ui.hud=original: the original wheel is drawn ({lo} wheel pixels)")
lf = lavender("build/shots/hud-click/hud_closed.png")
check(lf < lo / 10, f"ui.hud=frosted_mint (regular): the original wheel is gone ({lf} wheel pixels)")
lj = lavender("build/shots/hud-jwe/hud_closed.png")
check(lj < lo / 10, f"ui.hud=frosted_mint (jwe, the default): the original wheel is gone ({lj} wheel pixels)")

if evidence == "--evidence":
    os.makedirs("evidence/ui-kit", exist_ok=True)
    for label, size, tag in (("click", "1920x1080", "regular-"), ("click4k", "3840x2160", "regular-"),
                             ("jwe", "1920x1080", ""), ("jwe4k", "3840x2160", "")):
        if not os.path.isdir(f"build/shots/hud-{label}"): continue
        for f in sorted(os.listdir(f"build/shots/hud-{label}")):
            if f.startswith("hud_") and f.endswith(".png"):
                shutil.copy(f"build/shots/hud-{label}/{f}", f"evidence/ui-kit/game-{tag}{f[4:-4]}-{size}.png")
    open(f"evidence/ui-hud-{rev}.txt", "w").write("\n".join(out) + "\n")
print("\n".join(out))
sys.exit(1 if fails else 0)
PY

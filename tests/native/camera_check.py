# tests/native/camera_check.py: checks one camera_controls.sh run from its golf.log
# and screenshots. Args: log shots rev evidence-flag label [main|busy].
import os, re, shutil, sys
from PIL import Image, ImageChops, ImageDraw, ImageStat
log, shots, rev, mode, label = sys.argv[1:6]
kind = sys.argv[6] if len(sys.argv) > 6 else "main"   # busy: camera_busy.txt, state checks only
out = []
fails = []
def check(ok, what):
    out.append(("ok   " if ok else "FAIL ") + label + ": " + what)
    if not ok: fails.append(what)

# golf.log: camera lines grouped by the "log step <name>" markers
step, cams, steps = "boot", {}, []
for line in open(log, encoding="utf-8", errors="replace"):
    m = re.search(r"harness: [\d.]+ s: step (\S+)", line)
    if m: step = m.group(1); steps.append(step); continue
    m = re.match(r"camera: [\d.]+ s: (\d+),(\d+) zoom (\d+) rot (\d+) \((\S+)\)", line)
    if m: cams.setdefault(step, []).append((int(m[1]), int(m[2]), int(m[3]), m[5]))
def moved(s, cause): return [c for c in cams.get(s, []) if c[3] == cause]
# task-15c: in every state-* step the controls moved the camera
for s in (s for s in steps if s.startswith("state-")):
    by = {}
    for c in cams.get(s, []):
        if c[3] != "game": by[c[3]] = by.get(c[3], 0) + 1
    check(sum(by.values()) > 0, f"{s}: camera moved (" + (", ".join(f"{k} {v}" for k, v in sorted(by.items())) or "no moves") + ")")
if kind == "busy":
    open(f"build/logs/camera-{label}-result.txt", "w").write("\n".join(out) + "\n")
    print("\n".join(out))
    sys.exit(1 if fails else 0)
check(not cams.get("right-drag"), "right-drag: camera did not move (drag_button=middle)")
for s, cause in (("middle-drag", "middle-drag"), ("keys", "keys")):
    m = moved(s, cause)
    check(len(m) > 0, f"{s}: camera moved ({len(m)} steps, now {m[-1][0]},{m[-1][1]})" if m else f"{s}: camera moved")
zo, zi = moved("wheel-out", "wheel"), moved("wheel-in", "wheel")
check(len(zo) == 1 and len(zi) == 1 and zi[0][2] > zo[0][2],
      f"wheel: zoom out to {zo[0][2] if zo else '?'}, back in to {zi[0][2] if zi else '?'}")
check(not cams.get("right-click"), "still right clicks: camera did not move")
check(not cams.get("edge"), "pointer on the screen edge: no edge scrolling (edge_scroll=0)")
check(not cams.get("typing"), "typing 'Wasd Dash Swords' and 'Sand Wedge Dash': camera did not move")

# screenshots
def img(n): return Image.open(os.path.join(shots, n + ".png")).convert("RGB")
def diff(a, b, box=None):
    a, b = img(a), img(b)
    if box: a, b = a.crop(box), b.crop(box)
    return sum(ImageStat.Stat(ImageChops.difference(a, b)).mean) / 3
for a, b in (("cam1_before", "cam1_middle"), ("cam2_right", "cam3_keys"),
             ("cam3_keys", "cam4_wheel_out"), ("cam4_wheel_out", "cam5_wheel_in")):
    d = diff(a, b, (0, 0, 800, 440))   # the course, above the dock
    check(d > 8, f"view changed {a} -> {b} (mean pixel difference {d:.1f})")
# Sand-coloured pixels (pale, far brighter than grass, trees or water) around
# the painted point 380,230 that were not there at the start: many after the
# paint, (almost) none after the two right clicks. The undo regrows trees of
# other shapes, so a plain picture difference would not settle it.
# Sand is yellowish (blue well below green); the pink blossom trees that the
# undo may regrow over the spot are as pale but bluer than green (task-38).
box = (320, 180, 480, 290)
def sandy(n):
    return [r > 175 and g > 165 and b > 130 and r - b < 80 and b < g - 8
            for r, g, b in img(n).crop(box).getdata()]
def undone(before, painted, removed, what):
    trap = [s and not s0 for s, s0 in zip(sandy(painted), sandy(before))]
    placed = sum(trap)
    # only where the trap was: white birds (cranes) wander about elsewhere
    still = sum(t and s for t, s in zip(trap, sandy(removed)))
    check(placed >= 100 and still <= 0.1 * placed,
          f"{what}: sand trap painted ({placed} sand pixels), two still right clicks remove it ({still} left)")
undone("cam0_start", "undo1_sand", "undo3_removed", "right click undo")
# task-38: the same with 50 ms clicks (a quick player), painted again on the spot
undone("undo3_removed", "quick1_sand", "quick3_removed", "quick right click undo (50 ms)")

if mode == "--evidence":
    os.makedirs("evidence", exist_ok=True)
    names = ["cam1_before", "cam1_middle", "cam2_right", "cam3_keys", "cam4_wheel_out", "cam5_wheel_in",
             "undo1_sand", "undo2_preview", "undo3_removed", "type1_name", "type2_course"]
    labels = ["before", "middle-drag", "right drag: no pan", "W/A/S/D", "wheel: zoom out", "wheel: zoom in",
              "sand trap painted", "right click: preview", "right click: tree back", "typing a save name",
              "typing a course name"]
    sheet = Image.new("RGB", (3 * 400, 4 * 316), (24, 24, 24))
    dr = ImageDraw.Draw(sheet)
    for i, (n, lab) in enumerate(zip(names, labels)):
        im = img(n)
        shutil.copy(os.path.join(shots, n + ".png"), f"evidence/camera-{n}-{rev}.png")
        x, y = (i % 3) * 400, (i // 3) * 316
        sheet.paste(im.resize((400, 300)), (x, y + 16))
        dr.text((x + 4, y + 2), f"{i + 1}. {lab}", fill=(255, 255, 255))
    dr.text((3 * 400 - 260, 4 * 316 - 14), f"task-15 git {rev}, 4K presenter", fill=(255, 220, 0))
    sheet.save(f"evidence/camera-sheet-{rev}.png")
open(f"build/logs/camera-{label}-result.txt", "w").write("\n".join(out) + "\n")
print("\n".join(out))
sys.exit(1 if fails else 0)

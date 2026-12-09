# tests/native/subtile_check.py: checks one tests/native/subtile.txt run from
# its golf.log and shots (task-37). Args: log label mode shots [fpslog.csv]
#   mode sub:   the sub-tile camera is on (smooth=1, hd=1 or hd=0)
#   mode whole: smooth=0, the original whole-tile camera
# Writes build/logs/subtile-<label>-result.txt. Exit 0 pass, 1 fail.
import csv, re, sys

log, label, mode, shots = sys.argv[1:5]
fpslog = sys.argv[5] if len(sys.argv) > 5 else ""
out, fails = [], []

def check(ok, what):
    out.append(("ok   " if ok else "FAIL ") + label + ": " + what)
    if not ok:
        fails.append(what)

PICK = re.compile(r"hd_ui: pick (\d+),(\d+) -> tile (-?\d+),(-?\d+) \(camera (\d+),(\d+) ([+-]\d+),([+-]\d+) px "
                  r"zoom (\d+) rot (\d+)\) types (\S+)")
step, picks, views, cams = "boot", {}, 0, {}
canvas = (800, 600)
for line in open(log, encoding="utf-8", errors="replace"):
    m = re.search(r"harness: [\d.]+ s: step (\S+)", line)
    if m:
        step = m.group(1)
        continue
    m = re.search(r"hd: game canvas (\d+)x(\d+)", line)
    if m:
        canvas = (int(m[1]), int(m[2]))
    m = PICK.search(line)
    if m:
        v = [int(m[i]) for i in range(1, 11)]
        picks.setdefault(step, []).append({"at": (v[0], v[1]), "tile": (v[2], v[3]), "cam": (v[4], v[5]),
                                           "off": (v[6], v[7]), "zoom": v[8], "rot": v[9],
                                           "types": [int(t) for t in m[11].split(",")]})
    if "hd_ui: view " in line:
        views += 1
    m = re.match(r"camera: [\d.]+ s: (\d+),(\d+) zoom (\d+) rot (\d+) \((\S+)\)", line)
    if m:
        cams.setdefault(step, []).append((int(m[1]), int(m[2]), m[5]))

def off(p):
    return "%+d,%+d px" % p["off"]

# 1. clicks at pixel offsets land on the tile under the pointer
conclusive = 0
for k in range(1, 6):
    s = f"off{k}"
    p = picks.get(s, [])
    if len(p) != 21:
        check(False, f"{s}: 21 picks logged (got {len(p)})")
        continue
    # P, a grid of nine points, (drag) P+D, the grid + D, (paint, drag back) P
    p0, g0, p1, g1, p2 = p[0], p[1:10], p[10], p[11:20], p[20]
    if mode == "whole":
        check(p1["off"] == (0, 0), f"{s}: smooth=0 keeps whole tiles after the drag ({off(p1)})")
        continue
    check(p1["off"] != (0, 0), f"{s}: the view rests at {off(p1)} on camera {p1['cam']}")
    check(p1["tile"] == p0["tile"],
          f"{s}: pointer at {p1['at']} picks tile {p1['tile']}, the ground that was under {p0['at']} at "
          f"offset 0 ({p0['tile']})")
    same = sum(a["tile"] == b["tile"] for a, b in zip(g0, g1))
    check(same == 9, f"{s}: a grid of nine points moved with the view picks the same tiles ({same} of 9)")
    check(p2["off"] == (0, 0) and p2["tile"] == p0["tile"], f"{s}: dragged back to offset 0 ({off(p2)}, tile {p2['tile']})")
    changed = [i for i, (a, b) in enumerate(zip(p0["types"], p2["types"])) if a != b]
    if not changed:
        out.append(f"note {label}: {s}: inconclusive, tile {p0['tile']} kept type {p0['types'][12]} (not paintable or sand already)")
    else:
        conclusive += changed == [12]
        check(changed == [12], f"{s}: the sand trap tool painted tile {p0['tile']} (type {p0['types'][12]} -> "
                               f"{p2['types'][12]}); 5x5 cells changed: {changed} (12 = the tile itself)")
if mode == "sub":
    check(conclusive >= 3, f"painted the tile under the pointer at {conclusive} of 5 offsets (at least 3 needed)")
    check(views > 0, f"the course frames drew {views} sub-tile offsets")
else:
    check(views == 0, "smooth=0: no sub-tile offset was ever drawn")
    md = [c for k in range(1, 6) for c in cams.get(f"off{k}", []) if c[2] == "middle-drag"]
    check(len(md) > 0, f"smooth=0: middle drags still move the camera in whole tiles ({len(md)} moves)")

# 1b. the picture: terrain and objects moved together, by exactly the drag
# (the best match of the course before and after, searched around the drag)
if mode == "sub":
    import warnings
    warnings.simplefilter("ignore", DeprecationWarning)
    from PIL import Image, ImageChops, ImageStat
    for s, d in (("off1", (13, 7)), ("off5", (70, 33))):
        try:
            A = Image.open(f"{shots}/{s}_a.png").convert("L")
            B = Image.open(f"{shots}/{s}_b.png").convert("L")
        except FileNotFoundError as e:
            check(False, f"{s}: shots before and after the drag ({e})")
            continue
        box = (150, 90, 560, 400)
        a = A.crop(box)
        best = min((ImageStat.Stat(ImageChops.difference(a, B.crop((box[0] + d[0] + i, box[1] + d[1] + j,
                    box[2] + d[0] + i, box[3] + d[1] + j)))).mean[0], d[0] + i, d[1] + j)
                   for i in range(-4, 5) for j in range(-4, 5))
        check(best[1:] == d and best[0] < 6, f"{s}: the whole course, terrain and objects, moved by {best[1]},{best[2]} px "
                                            f"(drag {d[0]},{d[1]}; mean difference left {best[0]:.1f})")

# 2. rest positions after W/A/S/D and the wheel
k = picks.get("keys", [])
wo, wi = picks.get("wheel-out", []), picks.get("wheel-in", [])
if mode == "sub":
    check(len(k) == 1 and k[0]["off"] != (0, 0), f"W/A/S/D: the view rests at {off(k[0]) if k else '?'}")
    if k and wo and wi:
        o, h, i = k[0]["off"], wo[0]["off"], wi[0]["off"]
        r = wo[0]["zoom"] / k[0]["zoom"]   # the offset scales with the zoom: the same ground stays at the centre
        check(r < 1 and all(abs(h[n] - o[n] * r) <= 1 for n in (0, 1)),
              f"wheel out: zoom {wo[0]['zoom']}, the same ground at the centre ({off(wo[0])}, scaled from {off(k[0])})")
        check(wi[0]["zoom"] == k[0]["zoom"] and i == o and wi[0]["cam"] == k[0]["cam"],
              f"wheel back in: zoom {wi[0]['zoom']}, back to {off(wi[0])} on camera {wi[0]['cam']}")
    else:
        check(False, "W/A/S/D and wheel picks logged")
else:
    allp = [p for v in picks.values() for p in v]
    check(all(p["off"] == (0, 0) for p in allp), f"smooth=0: all {len(allp)} picks at offset 0 (keys, wheel, corner)")

# 3. the map corner: the view centre stays where an 800x600 view could be
c = picks.get("corner", [])
if c:
    p = c[0]
    z, rot = p["zoom"], p["rot"]
    sx, sy = 8.0 * z, 5.0 * z
    ax, ay, bx, by = {2: (sx, sy, -sx, sy), 4: (sx, -sy, sx, sy), 6: (-sx, -sy, sx, -sy)}.get(rot, (-sx, sy, -sx, -sy))
    W, H, n = canvas[0], canvas[1], 50
    ix, iy = p["cam"]
    px = -(ix * ax + iy * bx) - p["off"][0]
    py = -(ix * ay + iy * by) - p["off"][1]
    qx = [-(i * ax + j * bx) for i, j in ((0, 0), (n - 1, 0), (0, n - 1), (n - 1, n - 1))]
    qy = [-(i * ay + j * by) for i, j in ((0, 0), (n - 1, 0), (0, n - 1), (n - 1, n - 1))]
    mx, my = max(0, (W - 800) / 2), max(0, (H - 600) / 2)
    lo_x, hi_x, lo_y, hi_y = min(qx) + mx, max(qx) - mx, min(qy) + my, max(qy) - my
    inside = lo_x - 1 <= px <= hi_x + 1 and lo_y - 1 <= py <= hi_y + 1 and 0 <= ix < n and 0 <= iy < n
    # the sub-tile camera reaches the edge to the pixel; whole tiles stop within a tile of it
    reach = 1 if mode == "sub" else 64
    at_edge = min(abs(px - lo_x), abs(px - hi_x), abs(py - lo_y), abs(py - hi_y)) <= reach or ix in (0, n - 1) or iy in (0, n - 1)
    check(inside and at_edge, f"map corner on a {W}x{H} view: camera {p['cam']} {off(p)}, view centre ({px:.0f},{py:.0f}) "
                              f"within x {lo_x:.0f}..{hi_x:.0f}, y {lo_y:.0f}..{hi_y:.0f} and at its edge")
else:
    check(False, "corner pick logged")

# 4. frame-step log (hd=1): presented frames while W/A/S/D pans and at rest
if fpslog:
    rows = [r for r in csv.DictReader(open(fpslog)) if r.get("cam_oy") not in (None, "")]
    rests = {}
    for r in rows:
        key = (r["cam_x"], r["cam_y"], r["cam_ox"], r["cam_oy"])
        rests[key] = rests.get(key, 0) + 1
    odd = [k for k in rests if (k[2], k[3]) != ("0", "0")]
    if mode == "sub":
        check(len(odd) >= 20, f"frame-step log: {len(rows)} presented frames, {len(rests)} view positions, {len(odd)} of them between tiles")
        # game speed while the keys pan: game frames per second over the pan
        moving = [r for r in rows if r["cam_ox"] != "0" or r["cam_oy"] != "0"]
        if len(moving) > 2:
            t0, t1 = float(moving[0]["t_ms"]), float(moving[-1]["t_ms"])
            g0, g1 = int(moving[0]["game_frames"]), int(moving[-1]["game_frames"])
            out.append(f"note {label}: game ran {(g1 - g0) * 1000 / max(t1 - t0, 1):.1f} frames/s over the sub-tile part of the run")
    else:
        check(not odd, "frame-step log: smooth=0 never presents a sub-tile offset")

open(f"build/logs/subtile-{label}-result.txt", "w").write("\n".join(out) + "\n")
print("\n".join(out))
sys.exit(1 if fails else 0)

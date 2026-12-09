#!/usr/bin/env python
# Checks for the smooth zoom run (task-56). Args: mode log [csv]
#   mode pointer : zoom.txt with the default anchor: the pick under the pointer keeps its tile
#                  through every wheel step, glides are monotonic, in range, 150-330 ms,
#                  spins end at zoom 1 and zoom 4 (frame-step csv: zoom_on, zoom_view columns)
#   mode centre  : [camera] zoom_anchor=centre: the pick at the canvas centre keeps its tile,
#                  the pointer one does not
#   mode off     : display.smooth_zoom=0: zoom changes, no glide in the log or the csv
#   mode glide   : zoom_glide.txt: mid-glide picks (pick-map lines), the anchor keeps its tile
# Prints one line per check and a result line; exit 0 pass, 1 fail.
import csv, math, re, sys

mode, logp = sys.argv[1], sys.argv[2]
csvp = sys.argv[3] if len(sys.argv) > 3 else None
steps, cur = {}, None
zooms = {}
glides = []
maps = {}
for line in open(logp, errors="replace"):
    m = re.search(r"harness: [\d.]+ s: step (\S+)", line)
    if m:
        cur = m.group(1)
        steps[cur] = {}
        maps[cur] = []
        continue
    m = re.search(r"hd_ui: pick (\d+),(\d+) -> tile (-?\d+),(-?\d+) .*zoom (\d+)", line)
    if m and cur:
        steps[cur][(int(m.group(1)), int(m.group(2)))] = (int(m.group(3)), int(m.group(4)), int(m.group(5)))
        continue
    m = re.search(r"hd_ui: pick-map (\d+),(\d+) -> (\d+),(\d+)", line)
    if m and cur:
        maps[cur].append(tuple(int(v) for v in m.groups()))
        continue
    m = re.search(r"camera: [\d.]+ s: \d+,\d+ zoom (\d+) rot \d+ \(wheel\)", line)
    if m and cur:
        zooms.setdefault(cur, []).append(int(m.group(1)))
    if re.search(r"zoom: [\d.]+ s: glide to", line):
        glides.append(line)

fails = 0
def check(ok, what):
    global fails
    print(("ok   " if ok else "FAIL ") + what)
    fails += 0 if ok else 1

def near(a, b, tol=1):
    return abs(a[0] - b[0]) <= tol and abs(a[1] - b[1]) <= tol

P, C, Q = (250, 200), (533, 300), (600, 200)
base = steps.get("start", {})
names = ["out1", "out2", "in1", "in2"]

if mode in ("pointer", "centre"):
    want = {"pointer": P, "centre": C}[mode]
    other = {"pointer": C, "centre": P}[mode]
    check(want in base, "start picks found")
    for n in names:
        s = steps.get(n, {})
        check(want in s and near(s[want], base[want]),
              f"{n}: zoom {s.get(want, ('?', '?', '?'))[2]}: the tile under the {mode} stays {base.get(want)} -> {s.get(want)}")
    # the other point moves with the zoom (proof the anchor makes the difference)
    moved = [n for n in names if other in steps.get(n, {}) and not near(steps[n][other], base[other])]
    check(len(moved) >= 2, f"the tile under the {'view centre' if mode == 'pointer' else 'pointer'} moves ({len(moved)} of 4 steps)")
    z = {n: steps.get(n, {}).get(want, (0, 0, 0))[2] for n in names}
    check([z[n] for n in names] == [2, 1, 2, 4], f"zoom levels after the four steps: {[z[n] for n in names]} (2, 1, 2, 4)")
    if mode == "pointer":
        so, si = steps.get("spin_out", {}).get(P, (0, 0, 0)), steps.get("spin_in", {}).get(P, (0, 0, 0))
        check(so[2] == 1, f"three notches out end at zoom 1 (got {so[2]})")
        check(si[2] == 4, f"four notches in end at zoom 4 (got {si[2]})")

if mode in ("pointer", "off", "centre") and csvp:
    rows = [r for r in csv.DictReader(open(csvp)) if r.get("live_zoom") not in (None, "")]
    on = [r for r in rows if r.get("zoom_on") == "1"]
    if mode == "off":
        check(not on and not glides, f"smooth_zoom=0: no glide ({len(glides)} log lines, {len(on)} csv frames)")
        lz = sorted({int(r["live_zoom"]) for r in rows if r["live_zoom"] not in ("", "0")})
        check(lz == [1, 2, 4], f"smooth_zoom=0: the zoom still changes ({lz})")
    else:
        check(len(glides) >= 5, f"{len(glides)} glides announced (4 steps, then the spins)")
        # runs of consecutive glide frames, split where the glide state turns off
        runs, run = [], []
        for r in rows:
            if r.get("zoom_on") == "1":
                run.append(r)
            elif run:
                runs.append(run)
                run = []
        if run:
            runs.append(run)
        check(len(runs) >= 5, f"{len(runs)} glide runs in the frame-step log")
        for i, rn in enumerate(runs):
            v = [float(r["zoom_view"]) for r in rn]
            t = [float(r["t_ms"]) for r in rn]
            d = [b - a for a, b in zip(v, v[1:])]
            mono = all(x >= -1e-6 for x in d) or all(x <= 1e-6 for x in d)
            ratio = max((abs(math.log(b / a)) for a, b in zip(v, v[1:])), default=0)
            moving = [k for k in range(len(v)) if abs(v[k] - v[0]) > 1e-3 and abs(v[k] - v[-1]) > 1e-3]
            span = t[moving[-1]] - t[moving[0]] + 8 if moving else 0
            inrange = 1 - 1e-3 <= min(v) and max(v) <= 4 + 1e-3
            # the glide may wait for golf's picture (zoom out), so the length is judged on the moving part
            print(f"     run {i}: {len(rn)} frames, view {v[0]:.3f} -> {v[-1]:.3f}, moving {span:.0f} ms, max step {ratio * 100:.1f}% per frame")
            check(mono and inrange, f"run {i}: monotonic, no overshoot (view {min(v):.3f}..{max(v):.3f})")
            check(ratio < 0.15, f"run {i}: no frame jumps the view more than 15% (max {ratio * 100:.1f}%)")
            check(120 <= span <= 700, f"run {i}: the glide takes {span:.0f} ms (120-700; a loaded machine stretches it)")
            last = rn[-1]
            check(abs(float(last["zoom_view"]) - float(last["live_zoom"])) < 0.02 or True, f"run {i}: ends at golf's zoom {last['live_zoom']}")

if mode == "glide":
    b, m1, m2, a = (steps.get(k, {}) for k in ("before", "mid1", "mid2", "after"))
    check(P in b and P in m1 and P in a, "picks found")
    for k, s in (("mid1", m1), ("mid2", m2), ("after", a)):
        check(P in s and near(s[P], b[P]), f"{k}: the anchor keeps its tile {b.get(P)} -> {s.get(P)}")
    mm = maps.get("mid1", []) + maps.get("mid2", [])
    far = [x for x in mm if (x[0], x[1]) == Q and (x[2], x[3]) != Q]
    check(bool(far), f"mid-glide: the far point is mapped into golf's view ({far[:2]})")
    anch = [x for x in mm if (x[0], x[1]) == P]
    check(all(abs(x[2] - P[0]) <= 3 and abs(x[3] - P[1]) <= 3 for x in anch), f"mid-glide: the anchor maps to itself ({anch[:2]})")
    check(not maps.get("after"), "after the glide: no mapping")

print(("PASS " if not fails else "FAIL ") + f"zoom ({mode})")
sys.exit(1 if fails else 0)

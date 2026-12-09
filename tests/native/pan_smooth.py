# tests/native/pan_smooth.py (task-68): pan smoothness from a frame-step log
# (hd_native.c display fpslog=<csv>, one line per presented frame; speeds use
# its t_draw column, the time the frame's positions are computed for).
#   python tests/native/pan_smooth.py <fps.csv> [--json <file>]
# The course picture's position on screen per presented frame comes from the
# camera of the frame shown (whole tiles, rotation 0: a tile step moves the
# course by 8 x zoom px across and 5 x zoom px down), the sub-tile offset and
# the smooth scroll's slide. Over the pan (first to last frame that moved):
# presented fps, frame interval p50/p99/max, the share of intervals over
# 25 ms, and the course speed per frame (px per ms): its spread (p90/p10 of
# the moving frames' speed relative to the median of the 15 frames around it)
# and hitches (a frame that moved less than half or more than twice the local
# median speed while the view was moving).
import csv
import json
import statistics
import sys


def pct(v, p):
    v = sorted(v)
    if not v:
        return 0.0
    k = (len(v) - 1) * p / 100
    f = int(k)
    return v[f] + (v[min(f + 1, len(v) - 1)] - v[f]) * (k - f)


def main():
    path = sys.argv[1]
    js = sys.argv[sys.argv.index("--json") + 1] if "--json" in sys.argv else None
    rows = list(csv.DictReader(open(path)))
    pts = []
    for r in rows:
        if any(r.get(k) in (None, "") for k in ("t_ms", "frame_ms", "cam_x", "cam_y", "cam_ox", "cam_oy", "course_dx", "course_dy")):
            continue   # a line cut short when the game stopped
        z = int(float(r["zoom_view"] or 0)) if r.get("zoom_view") else 0
        cx, cy = int(r["cam_x"]), int(r["cam_y"])
        if z <= 0 or (cx == 0 and cy == 0) or r.get("zoom_on") == "1":
            pts.append(None)
            continue
        x = -8 * z * (cx + cy) + int(r["cam_ox"]) + float(r["course_dx"])
        y = 5 * z * (cx - cy) + int(r["cam_oy"]) + float(r["course_dy"])
        # positions are for t_draw (when the log has it), intervals between presents
        pts.append((float(r.get("t_draw") or r["t_ms"]), float(r["frame_ms"]), x, y))
    moved = [i for i in range(1, len(pts)) if pts[i] and pts[i - 1] and
             (abs(pts[i][2] - pts[i - 1][2]) > 0.01 or abs(pts[i][3] - pts[i - 1][3]) > 0.01)]
    if not moved:
        print(json.dumps({"error": "no pan in the log"}))
        sys.exit(1)
    a, b = moved[0], moved[-1]
    win = [pts[i] for i in range(a, b + 1) if pts[i]]
    iv = [p[1] for p in win]
    dur = win[-1][0] - win[0][0]
    speed = []
    for i in range(a, b + 1):
        if pts[i] and pts[i - 1]:
            dt = pts[i][0] - pts[i - 1][0]
            d = ((pts[i][2] - pts[i - 1][2]) ** 2 + (pts[i][3] - pts[i - 1][3]) ** 2) ** 0.5
            speed.append(d / dt if dt > 0 else 0)
    rel, hitch = [], 0
    for i, s in enumerate(speed):
        around = speed[max(0, i - 7): i + 8]
        m = statistics.median(around)
        if m <= 0.02:   # the view is at rest around here (between key holds)
            continue
        rel.append(s / m)
        if s < 0.5 * m or s > 2 * m:
            hitch += 1
    out = {"frames": len(win), "pan_ms": round(dur), "presented_fps": round(1000 * (len(win) - 1) / dur, 1) if dur else 0,
           "interval_p50_ms": round(pct(iv, 50), 2), "interval_p99_ms": round(pct(iv, 99), 2), "interval_max_ms": round(max(iv), 2),
           "over_25ms_share": round(sum(1 for v in iv if v > 25) / len(iv), 4),
           "speed_spread_p90_p10": round(pct(rel, 90) / max(1e-6, pct(rel, 10)), 3), "moving_frames": len(rel), "hitches": hitch}
    print(json.dumps(out))
    if js:
        with open(js, "w") as f:
            json.dump(out, f)


if __name__ == "__main__":
    main()

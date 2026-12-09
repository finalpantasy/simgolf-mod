# tests/native/pan_edges.py (task-68): edge popping in a dumped pan.
#   python tests/native/pan_edges.py <dump.raw> [--png <dir>] [--json <file>]
# The dump (hd_native.c "hddump") holds the course part of every presented
# frame, small (w x h RGB24, sizes on the first line of <dump>.csv). For each
# pair of consecutive frames the content shift is found (phase correlation on
# the middle of the picture), the earlier frame is moved by it, and a pixel
# of the later frame counts as changed when it lies outside the range of the
# earlier frame's 3x3 neighbourhood there by more than T: that ignores the
# sub-pixel resampling of a moving picture but not a thing that appears or
# vanishes. Pixels that come into view (no earlier pixel under them) are not
# compared. Changed pixels in the band along each edge (EDGE px) are edge
# pops; the middle (the same band rule, away from the edges) is the control
# for things that really move there (golfers, water).
# A frame pair "pops" when an edge band has a changed blob of at least BLOB
# pixels; the summary gives the count, per edge, and the share of moving pairs.
import json
import sys

import numpy as np
from scipy import ndimage

T = 48          # colour step (0..255, max over channels) that counts as a change
EDGE = 24       # edge band, dump pixels (640 wide dump of a 1280 canvas: 48 canvas px)
BLOB = 12       # a pop: a connected changed area of at least this many pixels in a band


def frames(path):
    with open(path + ".csv") as f:
        head = f.readline().strip()
        cols = f.readline().strip().split(",")
        rows = [dict(zip(cols, l.strip().split(","))) for l in f if l.strip()]
    w, h = (int(v.split("=")[1]) for v in head.split(","))
    data = np.memmap(path, dtype=np.uint8, mode="r")
    n = min(len(rows), data.size // (w * h * 3))
    return data[: n * w * h * 3].reshape(n, h, w, 3), rows[:n], w, h


def shift_of(a, b):
    """(dy, dx) so that b[y, x] ~ a[y - dy, x - dx], from the middle of the frames."""
    h, w = a.shape
    m = (slice(h // 6, h - h // 6), slice(w // 6, w - w // 6))
    fa = np.fft.fft2(a[m] - a[m].mean())
    fb = np.fft.fft2(b[m] - b[m].mean())
    r = fb * np.conj(fa)
    r /= np.abs(r) + 1e-9
    c = np.abs(np.fft.ifft2(r))
    dy, dx = np.unravel_index(np.argmax(c), c.shape)
    hh, ww = c.shape
    if dy > hh // 2: dy -= hh
    if dx > ww // 2: dx -= ww
    return int(dy), int(dx)


def moved(img, dy, dx, fill):
    out = np.full_like(img, fill)
    h, w = img.shape[:2]
    ys, yd = (slice(0, h - dy), slice(dy, h)) if dy >= 0 else (slice(-dy, h), slice(0, h + dy))
    xs, xd = (slice(0, w - dx), slice(dx, w)) if dx >= 0 else (slice(-dx, w), slice(0, w + dx))
    out[yd, xd] = img[ys, xs]
    return out


def changed(a, b, dy, dx):
    """bool map of b's pixels not explained by a moved by (dy, dx), and the compared area."""
    a = a.astype(np.int16)
    b = b.astype(np.int16)
    am = moved(a, dy, dx, -1)
    valid = moved(np.ones(a.shape[:2], np.uint8), dy, dx, 0).astype(bool)
    valid = ndimage.binary_erosion(valid, iterations=2)
    lo = ndimage.minimum_filter(np.where(am < 0, 999, am), size=(3, 3, 1))
    hi = ndimage.maximum_filter(am, size=(3, 3, 1))
    d = np.maximum(lo - b, b - hi).max(axis=2)
    return (d > T) & valid, valid


def bands(h, w):
    e = EDGE
    m = np.zeros((h, w), np.uint8)
    m[:e, :] = 1          # top
    m[h - e:, :] = 2      # bottom
    m[:, :e] = 3          # left
    m[:, w - e:] = 4      # right
    mid = np.zeros((h, w), bool)
    mid[3 * e: h - 3 * e, 3 * e: w - 3 * e] = True
    return m, mid


def main():
    path = sys.argv[1]
    png = sys.argv[sys.argv.index("--png") + 1] if "--png" in sys.argv else None
    js = sys.argv[sys.argv.index("--json") + 1] if "--json" in sys.argv else None
    fr, rows, w, h = frames(path)
    band, mid = bands(h, w)
    names = {1: "top", 2: "bottom", 3: "left", 4: "right"}
    gray = lambda f: f.astype(np.float32).mean(axis=2)
    per = []
    worst = None
    for i in range(1, len(fr)):
        a, b = fr[i - 1], fr[i]
        if np.array_equal(a, b):
            continue
        dy, dx = shift_of(gray(a), gray(b))
        if dy == 0 and dx == 0:
            continue   # the view did not move: not a panning pair
        ch, valid = changed(a, b, dy, dx)
        lab, nl = ndimage.label(ch)
        pops = {}
        if nl:
            sizes = ndimage.sum(np.ones_like(lab), lab, index=range(1, nl + 1))
            for k, s in enumerate(sizes, 1):
                if s < BLOB:
                    continue
                where = band[lab == k]
                edge = np.bincount(where, minlength=5)[1:]
                if edge.sum() * 2 >= s:   # mostly in a band: an edge pop
                    e = names[int(np.argmax(edge)) + 1]
                    pops[e] = pops.get(e, 0) + int(s)
        midpx = int((ch & mid).sum())
        midarea = int((valid & mid).sum())
        rec = {"n": int(rows[i]["n"]), "dy": dy, "dx": dx, "pops": pops, "mid_px": midpx, "mid_area": midarea,
               "edge_px": int((ch & (band > 0)).sum()), "edge_area": int((valid & (band > 0)).sum())}
        per.append(rec)
        score = sum(pops.values())
        if png and score and (worst is None or score > worst[0]):
            worst = (score, i, ch, dy, dx)
    moving = len(per)
    popping = [r for r in per if r["pops"]]
    by_edge = {e: sum(1 for r in popping if e in r["pops"]) for e in names.values()}
    edge_rate = sum(r["edge_px"] for r in per) / max(1, sum(r["edge_area"] for r in per))
    mid_rate = sum(r["mid_px"] for r in per) / max(1, sum(r["mid_area"] for r in per))
    summary = {"frames": len(fr), "moving_pairs": moving, "popping_pairs": len(popping),
               "popping_share": round(len(popping) / max(1, moving), 4), "by_edge": by_edge,
               "pop_px": sum(sum(r["pops"].values()) for r in popping),
               "edge_changed_per_px": round(edge_rate, 6), "mid_changed_per_px": round(mid_rate, 6)}
    print(json.dumps(summary))
    if js:
        with open(js, "w") as f:
            json.dump({"summary": summary, "pairs": per}, f)
    if png and worst:
        from PIL import Image
        _, i, ch, dy, dx = worst
        a, b = fr[i - 1], fr[i]
        red = b.copy()
        red[ch] = (255, 0, 0)
        Image.fromarray(np.concatenate([moved(a, dy, dx, 0), b, red], axis=0)).save(f"{png}/worst_pair.png")
        print(f"worst pair: frames {i - 1},{i} shift {dy},{dx}: {png}/worst_pair.png")


if __name__ == "__main__":
    main()

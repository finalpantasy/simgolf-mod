"""Waterfall check (task-40): reads what tests/native/waterfall.mjs wrote.

For each of the three waterfall tiles a crop around the tile (canvas pixels,
scaled to the picture size at hd=1):
  - the original load alone (hd0-orig, the control) shows the black triangle:
    many near-black pixels, so the test can see the bug;
  - the fixed build (hd0-fix, hd1-fix) has none;
  - the fixed build matches the reference (the original load followed by
    golf's own window sync: hd0-ref, hd1-ref): the mean colour of every 8x8
    block of the crop differs by little (water ripples and sprites move
    between two runs, the black triangle against water would be far off).
usage: python waterfall_check.py <dir>   (exit 0 pass, 1 fail)
"""
import json, sys
import numpy as np
from PIL import Image

d = sys.argv[1]
fails = []


def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        fails.append(what)


def load(name):
    im = np.asarray(Image.open(f"{d}/{name}.png").convert("RGB")).astype(int)
    meta = json.load(open(f"{d}/{name}.json"))
    return im, meta


def crop(im, meta, key):
    x, y = meta["tiles"][key]
    s = im.shape[1] / meta["canvas_w"]
    x0, x1, y0, y1 = int((x - 40) * s), int((x + 40) * s), int((y - 34) * s), int((y + 16) * s)
    return im[y0:y1, x0:x1], s


def black(c):
    return int((c.max(axis=2) < 12).sum())


def blocks(c, n=8):
    h, w = c.shape[0] // n * n, c.shape[1] // n * n
    lum = (c[:h, :w] * [0.3, 0.59, 0.11]).sum(axis=2)
    return lum.reshape(h // n, n, w // n, n).mean(axis=(1, 3))


KEYS = ["30,8", "21,9", "24,11"]
orig, om = load("hd0-orig")
for k in KEYS:
    c, s = crop(orig, om, k)
    check(black(c) >= 400, f"original load, tile {k}: black triangle present ({black(c)} near-black px of {c.shape[0] * c.shape[1]})")
for hd in ("hd0", "hd1"):
    fix, fm = load(f"{hd}-fix")
    ref, rm = load(f"{hd}-ref")
    for k in KEYS:
        c, s = crop(fix, fm, k)
        r, _ = crop(ref, rm, k)
        nb = black(c)
        check(nb <= 12 * s * s, f"{hd} fixed, tile {k}: no black triangle ({nb} near-black px)")
        n = blocks(c, 8 if hd == "hd0" else 14)
        m = blocks(r, 8 if hd == "hd0" else 14)
        diff = np.abs(n - m)
        check(diff.max() < 70 and (diff > 20).mean() < 0.10,
              f"{hd} fixed vs reference, tile {k}: block means within tolerance (spray and ripples move, black is 180 off; max {diff.max():.1f}, {100 * (diff > 20).mean():.1f}% over 20)")
    # whole picture: the fixed build adds no black the reference does not have
    check(black(fix) <= black(ref) + 40 * (fix.shape[1] / fm["canvas_w"]) ** 2,
          f"{hd} fixed, whole picture: near-black px {black(fix)} (reference {black(ref)})")
print("PASS" if not fails else f"FAIL ({len(fails)})")
sys.exit(1 if fails else 0)

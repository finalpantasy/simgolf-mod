# tests/native/hide_trees_check.py: the pictures of hide_trees.mjs (card task-44).
# The scenic trees (white and pink blossom) stand in the top middle of the
# Showcase view: box x 370..570, y 55..230 of the 800x600 frame.
# Reads build/shots/hide-trees/{on,orig}-{A_shown,B_hidden,C_shown_again}.png.
from PIL import Image, ImageChops, ImageStat

BOX = (370, 55, 570, 230)


def crop(n):
    return Image.open(f"build/shots/hide-trees/{n}.png").convert("RGB").crop(BOX)


def diff(a, b):
    return sum(ImageStat.Stat(ImageChops.difference(crop(a), crop(b))).mean) / 3


bad = 0


def check(ok, what):
    global bad
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        bad += 1


d_orig_hidden = diff("orig-A_shown", "orig-B_hidden")   # terrain trees only: the scenic trees stay
d_new_hidden = diff("on-A_shown", "on-B_hidden")        # the scenic trees go too
d_back = diff("on-B_hidden", "on-C_shown_again")        # Shift+T again: they are back
d_same = diff("on-A_shown", "on-C_shown_again")         # the box looks as before
check(d_new_hidden > d_orig_hidden + 5,
      f"scenic trees hide with Shift+T: box change {d_new_hidden:.1f} (new) vs {d_orig_hidden:.1f} (original)")
check(d_back > 5, f"Shift+T again shows them: box change {d_back:.1f}")
check(d_same < 3, f"after the second Shift+T the box looks as before the first: change {d_same:.2f}")
raise SystemExit(1 if bad else 0)

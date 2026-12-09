"""Unit tests for tools/upscale (no game files, no ComfyUI): python tests/upscale/test_upscale.py"""
import os
import struct
import sys
import tempfile

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.join(ROOT, "tools", "upscale"))
import simgolf_art as A  # noqa: E402
import upscale_lib as U  # noqa: E402


def chunk(ctype, body, size=None):
    return struct.pack("<IH", size if size is not None else 6 + len(body), ctype) + body


def brun(img):
    out = b""
    for row in img:
        out += b"\x00"
        for x in range(0, len(row), 100):  # literal runs (negative count)
            seg = bytes(row[x:x + 100])
            out += struct.pack("<b", -len(seg)) + seg
    return out


def ss2(img):
    h, w = img.shape
    out = struct.pack("<H", h)
    for row in img:
        out += struct.pack("<H", 1) + struct.pack("<Bb", 0, w // 2) + bytes(row)
    return out


def frame(chunks):
    body = b"".join(chunks)
    return struct.pack("<IHH", 16 + len(body), 0xF1FA, len(chunks)) + b"\x00" * 8 + body


def make_flc(frames_by_view, palette, extra=0):
    h, w = frames_by_view[0][0].shape
    views, fpv = len(frames_by_view), len(frames_by_view[0])
    pal_body = struct.pack("<HBB", 1, 0, 0) + palette.astype(np.uint8).tobytes()
    raw = []
    for v in range(views):
        raw += frames_by_view[v] + [frames_by_view[v][0]]  # ring frame
    raw += [raw[-1]] * extra
    out = []
    for n, img in enumerate(raw):
        if n == 0:  # palette last with the 0xCDCDCDCD size quirk
            out.append(frame([chunk(15, brun(img)), chunk(4, pal_body, size=0xCDCDCDCD)]))
        else:
            out.append(frame([chunk(7, ss2(img))]))
    data = b"".join(out)
    hdr = bytearray(128)
    struct.pack_into("<IHHHHH", hdr, 0, 128 + len(data), 0xAF12, views * fpv, w, h, 8)
    struct.pack_into("<I", hdr, 80, 128)
    struct.pack_into("<9H", hdr, 96, views, fpv, 200, 210, 480, 480, 500, 0, (1 << views) - 1)
    return bytes(hdr) + data


def test_flc_roundtrip():
    rng = np.random.default_rng(1)
    pal = rng.integers(0, 256, (256, 3))
    fbv = [[rng.integers(0, 256, (6, 8)).astype(np.uint8) for _ in range(3)] for _ in range(2)]
    for extra in (0, 2):
        with tempfile.TemporaryDirectory() as td:
            p = os.path.join(td, "t.flc")
            open(p, "wb").write(make_flc(fbv, pal, extra))
            d = A.decode_flc(p)
        assert d["views"] == 2 and d["frames_per_view"] == 3, d
        assert d["ring_ok"] and d["extra_frames"] == extra
        assert d["anchor"] == (40, 30)
        assert np.array_equal(d["palette"], pal.astype(np.uint8))
        for v in range(2):
            for f in range(3):
                assert np.array_equal(d["frames"][v][f], fbv[v][f]), (v, f)


def test_categories():
    want = {"Flics/Male/MaleKLS_NormalWalk.flc": "people", "Bodies/FemalePLS.pcx": "people",
            "Flics/Bldgs/links/clubL1.flc": "buildings", "Flics/Tees/x.flc": "buildings",
            "Flics/Trees/TreeMapleLarge.flc": "trees_plants", "Flics/Animals/Duck_SQ.flc": "animals",
            "Flics/Water/sprayTallA.flc": "effects", "Data/Textures/Links/FairwayA0001.bmp": "terrain",
            "Data/WaterShallowA0001.bmp": "terrain", "Interface/TitleBASE.pcx": "ui", "GBUBBLES.pcx": "ui"}
    for rel, cat in want.items():
        assert A.category_of(rel) == cat, rel
    try:
        A.category_of("Flics/Unknown/x.flc")
    except KeyError:
        pass
    else:
        raise AssertionError("unknown folder must not get a silent category")


def test_scale4x():
    from scale4x import scale2x, scale4x
    flat = np.full((3, 3), 7, np.uint8)
    assert (scale4x(flat) == 7).all() and scale4x(flat).shape == (12, 12)
    diag = np.array([[1, 0], [0, 0]], np.uint8)  # EPX rounds the inner corner of a diagonal edge
    tri = np.array([[1, 1, 0], [1, 0, 0], [0, 0, 0]], np.uint8)
    assert scale2x(tri)[2, 2] == 1 and scale2x(tri)[3, 3] == 0
    assert set(np.unique(scale4x(diag))) <= {0, 1}


def test_label_upscale_clean():
    m = np.zeros((10, 10), np.uint8)
    m[3:7, 2:8] = 1
    up = U.label_upscale(m)
    assert up.shape == (40, 40) and set(np.unique(up)) == {0, 1}
    assert up[20, 20] == 1 and up[0, 0] == 0 and up[20, 4] == 0
    assert (up[:, ::-1] == up).all()  # symmetric shape stays symmetric


def test_constrained_index_keeps_specials_and_neighbourhood():
    rng = np.random.default_rng(2)
    pal = rng.integers(0, 256, (256, 3)).astype(np.uint8)
    src = rng.integers(0, 40, (8, 8)).astype(np.uint8)
    src[0, :] = 255
    src[4, 4] = 250  # light plane pixel
    src[5, 5] = 254  # skipped by the plain draw
    cat = np.where(src >= U.SPECIAL, src, 0).astype(np.uint8)
    cat_up = U.label_upscale(cat)
    up = (U.nearest(pal[src]).astype(np.int16) + rng.integers(-8, 9, (32, 32, 3))).clip(0, 255).astype(np.uint8)
    idx = U.constrained_index(up, src, pal, cat_up == 0)
    idx[cat_up != 0] = cat_up[cat_up != 0]
    assert 250 in idx and 254 in idx and (idx[0:4] == 255).all()
    pad = np.pad(src, 1, constant_values=255)
    for y, x in zip(*np.nonzero(idx < U.SPECIAL)):
        sy, sx = y // 4, x // 4
        assert idx[y, x] in pad[sy:sy + 3, sx:sx + 3], (y, x)


def test_fill_and_pack_roundtrip():
    rgb = np.zeros((5, 7, 3), np.uint8)
    rgb[..., 0] = 200
    opaque = np.zeros((5, 7), bool)
    opaque[1:4, 2:5] = True
    rgb[~opaque] = [255, 0, 255]
    filled = U.fill_transparent(rgb, opaque)
    assert not (filled == [255, 0, 255]).all(-1).any()
    items = [U.still_item(f"k{i}", "x", np.full((20 + i, 30, 3), i * 10, np.uint8)) for i in range(5)]
    for sheet in U.pack(items, max_w=80, max_h=80):
        up = U.nearest(U.sheet_image(sheet))
        for it, y, x in sheet[2]:
            got = U.cut(up, it, y, x)
            want = U.nearest(it.cell[it.pad:it.pad + it.size[0], it.pad:it.pad + it.size[1]])
            assert np.array_equal(got, want), it.key


if __name__ == "__main__":
    fails = 0
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            try:
                fn()
                print("ok  ", name)
            except Exception as e:  # report every failure
                fails += 1
                print("FAIL", name, repr(e))
    sys.exit(1 if fails else 0)

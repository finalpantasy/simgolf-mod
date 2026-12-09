"""Detect the original purple Hole Stats panel leaking above its native replacement.

Consumes actual runtime captures and frame intervals, plus an original-mode
positive control. This detector is scoped to the fixed hole18 test camera.
"""
import argparse
import json
from pathlib import Path
import re

import numpy as np
from PIL import Image
from scipy import ndimage

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("run", type=Path)
parser.add_argument("--fallback-dir", type=Path)
parser.add_argument("--prefix")
parser.add_argument("--native-span", help="Explicit native frame interval for an older failed harness, start:end")
parser.add_argument("--render-scale", type=int, default=1)
args = parser.parse_args()
metadata = args.run / "transition-observations.json"
if metadata.is_file():
    evidence = json.loads(metadata.read_text())
    spans = [
        (r["from"], r["to"])
        for r in evidence["observations"]
        if r["mode"] == "frosted_mint"
    ]
    if "prefix" in evidence:
        prefix_path = Path(evidence["prefix"])
        folder, prefix = prefix_path.parent, prefix_path.name
    elif args.fallback_dir and args.prefix:
        folder, prefix = args.fallback_dir, args.prefix
    else:
        parser.error("transition metadata omits prefix; provide --fallback-dir and --prefix")
    scale = evidence.get("renderScale", args.render_scale)
    if not spans:
        parser.error("transition metadata has no native frame spans")
else:
    if not (args.native_span and args.fallback_dir and args.prefix):
        parser.error("older harness requires its recorded native frame span and fallback prefix")
    spans = [tuple(map(int, args.native_span.split(":")))]
    folder, prefix, scale = args.fallback_dir, args.prefix, args.render_scale
try:
    scale = int(scale)
except (TypeError, ValueError):
    parser.error("render scale must be a positive integer")
if scale < 1:
    parser.error("render scale must be a positive integer")

files = list(args.run.glob("transition-[012]-*.png")) + list(args.run.glob("hole-stats-[012]-stable.png"))
for file in folder.glob(prefix + "*.bmp"):
    match = re.search(r"-(\d+)\.bmp$", file.name)
    if match and any(start < int(match[1]) <= end for start, end in spans):
        files.append(file)

def purple_component(file):
    # Only inspect above the final panel top (183 at 1080p). Terrain is the
    # negative control; classic grey-purple chrome is large and connected.
    data = np.asarray(Image.open(file).convert("RGB"), dtype=np.int16)[:180 * scale]
    red, green, blue = data[:, :, 0], data[:, :, 1], data[:, :, 2]
    purple = (blue > red + 15) & (blue > green + 15) & (red > 70) & (abs(red - green) < 30)
    labels, _ = ndimage.label(purple)
    counts = np.bincount(labels.ravel())
    return int(counts[1:].max()) if len(counts) > 1 else 0

values = [{"file": str(file), "largest_purple_component": purple_component(file)} for file in sorted(files)]
control_file = args.run / "hole-stats-3-stable.png"
control = purple_component(control_file)
threshold = 100 * scale * scale
bad = [value for value in values if value["largest_purple_component"] >= threshold]
passed = len(values) >= 20 and not bad and control >= threshold * 10
receipt = {
    "status": "PASS" if passed else "FAIL",
    "scope": "hole18 fixed-camera captures, original purple panel above native panel",
    "native_capture_count": len(values),
    "native_max_component": max((value["largest_purple_component"] for value in values), default=0),
    "threshold": threshold,
    "original_control_component": control,
    "bad_native_frames": bad,
    "native_frame_spans": spans,
}
(args.run / "hole-report-pixels.json").write_text(json.dumps(receipt, indent=2))
print(json.dumps({key: value for key, value in receipt.items() if key != "bad_native_frames"}, indent=2))
raise SystemExit(0 if passed else 1)

"""Check actual presented pixels from the sustained middle-drag fixture.

Run after tools/middle_scroll_run.sh with build/rapid-reversal.txt.
The rejected player preview is the negative control for camera cuts and holes.
"""
import csv
import json
import math
from pathlib import Path
import sys
import numpy as np
from scipy import ndimage

folder = Path(sys.argv[1])
lines = (folder / 'motion.raw.csv').read_text().splitlines()
w, h = [int(v.split('=')[1]) for v in lines[0].split(',')]
rows = [r for r in csv.DictReader(lines[1:]) if r.get('zoom')]
data = np.memmap(folder / 'motion.raw', dtype=np.uint8, mode='r')
n = min(len(rows), data.size // (w * h * 3))
rows = rows[:n]
frames = data[:n*w*h*3].reshape(n, h, w, 3)
# Keep analysis memory bounded even for multi-gigabyte 4K recordings.
black = np.concatenate([np.all(frames[i:i+16] < 5, axis=3).sum(axis=(1, 2))
                        for i in range(0, n, 16)])
# Missing diagonal coverage touches a viewport corner. Count that connected
# region, rather than dark tree trunks and sprite shadows throughout the image.
# Tolerate a small natural shadow at the exact corner, less than 0.1% of view.
corner_hole = 0
corners = ((0, 0), (0, w-1), (h-1, 0), (h-1, w-1))
for frame in frames:
    if not any(np.all(frame[y, x] < 5) for y, x in corners):
        continue
    labels, _ = ndimage.label(np.all(frame < 5, axis=2))
    sizes = np.bincount(labels.ravel())
    ids = {int(labels[y, x]) for y, x in corners} - {0}
    corner_hole = max([corner_hole] + [int(sizes[k]) for k in ids])
cuts = []
steps = []
intervals = []
for i, (a, b) in enumerate(zip(rows, rows[1:]), 1):
    fields = ('cam_x', 'cam_y', 'cam_ox', 'cam_oy')
    if any(a[k] != b[k] for k in fields) and b['have_prev'] == '0':
        cuts.append(i)
    def point(r):
        z = int(r['zoom'])
        return (-8*z*(int(r['cam_x'])+int(r['cam_y']))+int(r['cam_ox'])+float(r['slide_x']),
                5*z*(int(r['cam_x'])-int(r['cam_y']))+int(r['cam_oy'])+float(r['slide_y']))
    steps.append(math.dist(point(a), point(b)))
    intervals.append(float(b['t_ms'])-float(a['t_ms']))
log = (folder / 'golf.log').read_text()
result = dict(frames=n, camera_cuts=len(cuts), camera_cut_frames=cuts,
              max_step_canvas_px=round(max(steps), 2),
              max_black_pixels=int(black.max()), black_fraction=float(black.max())/(w*h),
              max_corner_region_pixels=corner_hole, corner_region_fraction=corner_hole/(w*h),
              max_capture_interval_ms=round(max(intervals), 2),
              phases_completed=all('rapid: phase'+str(i) in log for i in range(3)),
              owned_exit_zero='exit 0 after' in log and 'harness: quit 0' in log)
result['pass'] = (n >= 200 and not cuts and result['corner_region_fraction'] < 0.001
                  and result['phases_completed'] and result['owned_exit_zero'])
(folder / 'motion-result.json').write_text(json.dumps(result, indent=2))
print(json.dumps(result, indent=2))
sys.exit(0 if result['pass'] else 1)

"""Check original projected staff positions against captured coverage rings."""
from pathlib import Path
import json
import numpy as np
from PIL import Image

out = Path(__file__).resolve().parents[2] / 'build/oct17-staff-circle'
receipt = json.loads((out / 'result.json').read_text())
assert receipt['result'] == 'PASS' and len(receipt['centers']) == 8
regions = []
checks = 0
for fixture in receipt['centers']:
    row = dict(fixture)
    for enabled in [0, 1]:
        name = f"tile-{fixture['tile']}-rotation-{fixture['rotation']}-fix-{enabled}.png"
        pixels = np.asarray(Image.open(out / name).convert('RGB'))
        y, x = np.where(np.all(pixels == [173, 173, 90], axis=2))
        assert len(x) > 100, name + ': missing original coverage ring'
        center = [(int(x.min()) + int(x.max())) / 2, (int(y.min()) + int(y.max())) / 2]
        dx, dy = [abs(a - b) for a, b in zip(center, fixture['center'])]
        if enabled:
            assert dx <= 3 and dy <= 3, name + ': ring misses the assigned spot'
        else:
            assert dy > 100, name + ': original/off negative control did not reproduce the offset'
        checks += 2
        row[str(enabled)] = {'pixels': len(x), 'center': center}
    regions.append(row)
(out / 'pixel-centers.json').write_text(json.dumps({'result': 'PASS', 'checks': checks, 'regions': regions}, indent=2) + '\n')
print(f'Staff circles: {checks} pixel checks, eight tile/rotation pairs, original/off displaced over 100 pixels')

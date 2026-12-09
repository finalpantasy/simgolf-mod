"""Verify original single-tile pixels from current native on/off captures."""
from pathlib import Path
import hashlib
import json
import numpy as np
from PIL import Image

root = Path(__file__).resolve().parents[2]
folder = root/'build/joined-pot/native'
receipt = json.loads((folder/'receipt.json').read_text())
for file, expected in receipt['identity'].items():
    assert hashlib.sha256((root/file).read_bytes()).hexdigest() == expected, file+' changed since capture'
rows = [r for r in receipt['rows'] if 'rotation' in r]
assert {(r['theme'],r['rotation']) for r in rows} == {(t,r) for t in range(4) for r in (0,2,4,6)}
results = []
for row in rows:
    prefix = f"theme-{row['theme']}-rotation-{row['rotation']}"
    joined = np.array(Image.open(folder/(prefix+'-joined.png')).convert('RGB'))
    original = np.array(Image.open(folder/(prefix+'-original.png')).convert('RGB'))
    sx,sy = row['single_screen']
    yy,xx = np.ogrid[:joined.shape[0],:joined.shape[1]]
    # Stay inside the tile, avoiding changes in surrounding rough variants
    # or neighboring animations caused by a full original terrain rebuild.
    mask = abs(xx-sx)/25+abs(yy-sy)/14 < .75
    changed = np.any(joined != original,axis=2)
    checked, different = int(mask.sum()),int((mask&changed).sum())
    assert checked >= 350 and different == 0, (prefix,checked,different)
    results.append(dict(theme=row['theme'],rotation=row['rotation'],pixels=checked,changed=different))
(folder/'single-pixels.json').write_text(json.dumps(results,indent=2))
print(f'PASS original single pot pixels: {len(results)} theme/rotation pairs, {sum(r["pixels"] for r in results)} unchanged sampled pixels')

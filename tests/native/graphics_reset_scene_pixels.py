"""Compare course coverage against the released build at the same settled camera."""
import json,sys
from pathlib import Path
import numpy as np
from PIL import Image
candidate=Path(sys.argv[1]);baseline=Path(sys.argv[2])
a=np.array(Image.open(candidate).convert('RGB'))
b=np.array(Image.open(baseline).convert('RGB'))
assert a.shape==b.shape
# Black is outside the course. Lost zoom snapshots shrink or clip the terrain
# dramatically; moving golfers, bubbles and animated water have small footprints.
mask=lambda p:p.max(2)<3
aa,bb=mask(a),mask(b)
delta=float(abs(int(aa.sum())-int(bb.sum()))/aa.size)
agreement=float((aa==bb).mean())
result={'black_area_delta':delta,'black_mask_agreement':agreement,'pass':delta<.03 and agreement>.95}
print(json.dumps(result))
if not result['pass']:raise SystemExit(1)

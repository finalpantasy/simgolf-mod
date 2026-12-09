"""Compare every dark glyph on the real card across device recovery."""
from pathlib import Path
import json,sys
import numpy as np
from PIL import Image
out=Path(sys.argv[1]);layout=json.loads((out/'card-layout.json').read_text())
a=np.array(Image.open(out/'card-before-reset.png').convert('RGB'))
scale=a.shape[1]/layout['windowWidth']
x,y,w,h=[round(v*scale) for v in layout['card']]
def mask(image):
    p=image[y:y+h,x:x+w]
    dark=(p[:,:,0]<75)&(p[:,:,1]<110)&(p[:,:,2]<100)
    # Portrait art and its mood badge are independently animated, not text.
    dark[:round(145*scale),:round(145*scale)]=False
    return dark
reference=mask(a);assert reference.sum()>800*scale*scale,'Reference card lacks readable text'
rows=[]
for i in range(3):
    b=np.array(Image.open(out/f'card-after-reset-{i}.png').convert('RGB'));assert b.shape==a.shape
    current=mask(b);union=(reference|current).sum();overlap=(reference&current).sum()
    agreement=float(overlap/max(1,union))
    assert agreement>.98,(i,'golfer card glyphs changed/disappeared',agreement)
    rows.append({'reset':i+1,'glyph_pixels':int(current.sum()),'agreement':agreement})
(out/'text-pixels.json').write_text(json.dumps(rows,indent=2))
print('PASS all golfer-card glyphs survive three graphics resets')

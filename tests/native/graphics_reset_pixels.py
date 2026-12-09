"""Require every career-menu label to retain its exact dark glyphs after recovery."""
from pathlib import Path
import json,re,sys
import numpy as np
from PIL import Image
root=Path(__file__).resolve().parents[2]
size=sys.argv[1] if len(sys.argv)>1 else '1080'
out=root/'build/graphics-reset'/size
result=json.loads((out/'result.json').read_text())
log=Path(result['log']).read_text(errors='replace')
before=np.array(Image.open(out/'menu-before.png').convert('RGB'))
after=np.array(Image.open(out/'menu-after.png').convert('RGB'))
assert before.shape==after.shape
rows={}
for m in re.finditer(r'dialogs: item (\d+) at (\d+),(\d+) size (\d+)x(\d+) target (\d+)x(\d+) \[([^\r\n]*)\]',log):
 rows[int(m[1])]=m
checks=[]
for i in range(8):
 m=rows[i];x,y,w,h=map(int,[m[2],m[3],m[4],m[5]])
 # Limit to label text, excluding the chevron and translucent row border.
 scale=before.shape[1]/1920
 pad=int(12*scale)
 a=before[y+pad:y+h-pad,x+pad:x+w-int(40*scale)]
 b=after[y+pad:y+h-pad,x+pad:x+w-int(40*scale)]
 dark=lambda p:(p[:,:,0]<100)&(p[:,:,1]<140)&(p[:,:,2]<120)
 aa,bb=dark(a),dark(b)
 pixels=int(bb.sum());same=float((aa==bb).mean())
 assert pixels>50*scale*scale,(i,'missing label',pixels)
 assert same>.995,(i,'changed label pixels',same)
 checks.append({'row':i,'label':m[8],'dark_pixels':pixels,'mask_agreement':same})
(out/'pixels.json').write_text(json.dumps(checks,indent=2))
print(f'{size}: all 8 menu labels retain visible matching glyphs after 3 resets')

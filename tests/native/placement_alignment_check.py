from pathlib import Path
import json, math
from PIL import Image
root=Path(__file__).resolve().parents[2]/'evidence/placement-lines'
rows=json.loads((root/'rows.json').read_text()); results=[]
for row in rows:
 im=Image.open(root/f'tool{row["tool"]}-fix{row["fix"]}-canvas.png').convert('RGB')
 cx,cy=row['center']; dx,dy=row['offset']
 def score(ox,oy):
  vertices=[(cx-32+ox,cy+oy),(cx-1+ox,cy-20+oy),(cx+31+ox,cy+oy),(cx-1+ox,cy+20+oy)]
  hits=0; count=0
  for a,b in zip(vertices,vertices[1:]+vertices[:1]):
   for step in range(5,96,5):
    t=step/100;x=a[0]+(b[0]-a[0])*t;y=a[1]+(b[1]-a[1])*t
    if abs(y-cy)<10 and abs(x-cx)<27:continue
    count+=1
    pixels=[im.getpixel((round(x)+u,round(y)+v)) for u in range(-1,2) for v in range(-1,2)]
    hits+=any(min(p)>125 and max(p)-min(p)<35 for p in pixels)
  return hits/max(1,count)
 corrected=score(0,0); doubled=score(dx,dy)
 expected=corrected if row['fix'] else doubled;wrong=doubled if row['fix'] else corrected
 ok=expected>.65 and expected>wrong+.25
 result={**row,'corrected_edge_fraction':round(corrected,3),'double_offset_edge_fraction':round(doubled,3),'passed':ok}
 results.append(result);print(('PASS' if ok else 'FAIL')+': '+json.dumps(result))
(root/'measurements.json').write_text(json.dumps(results,indent=2))
assert all(r['passed'] for r in results),'outline pixel positions do not distinguish the expected camera transform'

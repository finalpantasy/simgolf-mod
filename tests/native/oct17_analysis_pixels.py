"""Verify real tree pixels against the native original/off negative control."""
from pathlib import Path
from PIL import Image
import numpy as np
import json
root=Path(__file__).resolve().parents[2];out=root/'build/oct17-analysis'
images={n:np.asarray(Image.open(out/(n+'.png')).convert('RGB')).astype(float) for n in ['before','on','off','restored','after']}
assert all(a.shape==(720,1280,3) for a in images.values())
result={};checks=1
for name,(x,y,w,h) in {'flower_tree':(545,95,95,90),'palm_tree':(1050,455,100,125)}.items():
    reference=images['before'][y:y+h,x:x+w]
    delta={n:float(np.abs(a[y:y+h,x:x+w]-reference).mean()) for n,a in images.items() if n!='before'}
    assert delta['on']==0,name+' changes when entering fixed analysis'
    assert delta['restored']==0,name+' fails the live off/on restoration'
    assert delta['after']==0,name+' changes after analysis closes'
    assert delta['off']>10,name+' original/off negative control did not reproduce the defect'
    result[name]=delta;checks+=4
(out/'pixel-comparison.json').write_text(json.dumps({'checks':checks,'result':'PASS','regions':result},indent=2))
print(f'Analyzer pixels: {checks} checks; two tree areas exactly match before, during and after; original/off differs')

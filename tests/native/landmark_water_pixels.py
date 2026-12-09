"""The actual landmark's grass must survive the HD-water pass at each camera."""
from pathlib import Path
import json,sys
import numpy as np
from PIL import Image
out=Path(sys.argv[1]);report=json.loads((out/'result.json').read_text());rows=[]
assert report['checks'] and all(c['ok'] for c in report['checks'])
assert report['checks'][-1]['msg']=='the run has no fatal error','Scenario did not finish'
assert set(report['centers'])=={'rot0','rot2','rot4','rot6','reloaded','recovered'},'Missing required view'
for label,pos in report['centers'].items():
    a=np.array(Image.open(out/f'{label}-original.png').convert('RGB')).astype(int)
    b=np.array(Image.open(out/f'{label}-on.png').convert('RGB')).astype(int)
    y,x=np.indices(a.shape[:2]);s=pos['scale']
    roi=(abs(x-pos['x'])<35*s)&(abs(y-pos['y'])<24*s)
    green=roi&(a[:,:,1]>a[:,:,0]*1.2)&(a[:,:,1]>a[:,:,2]*1.25)
    assert green.sum()>50*s*s,(label,'reference lacks grass on the platform',pos,green.sum())
    changed=lambda image:np.max(abs(a-image),axis=2)>12
    retained=1-float((green&changed(b)).sum())/green.sum()
    assert retained>.98,(label,'water still covers the landmark platform',retained)
    water=(a[:,:,2]>a[:,:,0]+30)&(a[:,:,1]>a[:,:,0]+20)
    assert (water&changed(b)).sum()>1000*s*s,(label,'HD water did not render')
    row={'view':label,'grass_pixels':int(green.sum()),'retained':retained}
    control=out/f'{label}-off.png'
    if control.exists():
        off=np.array(Image.open(control).convert('RGB')).astype(int)
        lost=int((green&changed(off)).sum());row['old_path_lost_grass_pixels']=lost
        assert lost>25*s*s,(label,'off switch did not reproduce floating-platform failure',lost)
    rows.append(row)
(out/'pixels.json').write_text(json.dumps(rows,indent=2))
print(f'PASS {len(rows)} landmark views: grass retained, HD water visible, old path reproduces the gap')

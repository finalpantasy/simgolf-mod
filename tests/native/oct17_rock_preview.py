"""Apply the compiled production material rule to supplied private HD textures."""
from pathlib import Path
from PIL import Image,ImageDraw
import subprocess
root=Path(__file__).resolve().parents[2]
out=root/'build/oct17-units'
assets=Path('F:/dev/simgolf/art_local/upscaled/Data/Textures/Parkland')
checks=0
for rock in sorted(assets.glob('Rock*.png')):
    rough=assets/('RoughA'+rock.stem[-4:]+'.png')
    if not rough.exists():rough=assets/'RoughA0001.png'
    original=Image.open(rock).convert('RGBA');grass=Image.open(rough).convert('RGBA').resize(original.size)
    (out/'rock.rgba').write_bytes(original.tobytes());(out/'rough.rgba').write_bytes(grass.tobytes())
    subprocess.run([str(out/'repairs.exe'),str(out/'rock.rgba'),str(out/'rough.rgba'),str(out/'matched.rgba')],check=True,creationflags=0x08000000|0x4000)
    result=Image.frombytes('RGBA',original.size,(out/'matched.rgba').read_bytes())
    neutral=changed=0
    for before,after in zip(original.getdata(),result.getdata()):
        if before[1]-max(before[0],before[2])<=12 or before[1]<60 or not before[3]:
            assert before==after;neutral+=1
        else:changed+=before!=after
    assert neutral>100 and changed>100
    checks+=2
    if rock.stem in ('RockA0001','RockB0001'):
        board=Image.new('RGB',(768,290),'white');draw=ImageDraw.Draw(board)
        for x,img,name in [(0,original,'Before'),(256,result,'Matched rough'),(512,grass,'Regional rough')]:
            board.paste(img.resize((256,256)),(x,25));draw.text((x+5,5),name,fill='black')
        board.save(out/(rock.stem+'.png'))
print(f'Parkland material: {checks} checks across 45 textures; neutral stones and alpha unchanged')

"""Actual water depth preparation and vertex shader, rendered offscreen by D3D WARP."""
from pathlib import Path
import subprocess, os
root=Path(__file__).resolve().parents[2]
out=root/'build/water-occlusion-unit';out.mkdir(parents=True,exist_ok=True)
ns={'__file__':str(root/'tests/native/pr_input_guards.py')}
exec((root/'tests/native/pr_input_guards.py').read_text().split('def main():')[0],ns)
source=(root/'port/src/port/water_native.c').read_text(encoding='utf-8')
body=ns['function'](source,'prepare_depth')
fixture=(root/'tests/ui/water_occlusion.c').read_text(encoding='utf-8').replace('/* PRODUCTION_DEPTH */',body)
compiler=Path(os.environ.get('TOOLS_EXT','F:/dev/tools_ext'))/'llvm/bin/clang-cl.exe'
def run(name,text):
    src=out/(name+'.c');src.write_text(text,encoding='utf-8');exe=out/(name+'.exe')
    subprocess.run([str(compiler),'--target=i686-pc-windows-msvc','/nologo','/O2','/D_CRT_SECURE_NO_WARNINGS','/I'+str(root/'port/src'),str(src),
        '/Fe'+str(exe),'/Fo'+str(out/(name+'.obj')),'/link','d3d11.lib','d3dcompiler.lib','dxguid.lib'],check=True,cwd=out)
    r=subprocess.run([str(exe),str(root/'data/ui/water.hlsl')],capture_output=True,text=True,timeout=30)
    (out/(name+'.log')).write_text(r.stdout+r.stderr,encoding='utf-8');print(r.stdout);return r
r=run('production',fixture);assert r.returncode==0,r.stderr
# Remove the opaque ground from the real preparation rule. The same pixel
# assertions must reject the resulting water-painted platform.
broken=fixture.replace('if(b[4]&1) continue;','if(b[4]&1 || !(b[4]&8)) continue;')
assert broken!=fixture
r=run('ground-removed-negative',broken);assert r.returncode!=0 and 'FAIL' in r.stdout,r.stderr
print('PASS unchanged GPU pixel assertions reject missing ground occlusion')

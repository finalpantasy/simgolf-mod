"""Pixel-identical recovery from font, CPU/GPU atlas and upload failures."""
from pathlib import Path
import os, subprocess, sys
root=Path(__file__).resolve().parents[2]
out=root/'build/text-resources';out.mkdir(parents=True,exist_ok=True)
ext=Path(os.environ.get('TOOLS_EXT','F:/dev/tools_ext'));sdl=ext/'SDL2-2.32.10'
compiler=sys.argv[1] if len(sys.argv)>1 else str(ext/'llvm/bin/clang-cl.exe')
baseline='--baseline' in sys.argv
source=root/'tests/ui/text_resources.c'
if baseline:
    old=out/'old_text.c';old.write_bytes(subprocess.check_output(['git','show','HEAD:port/src/port/ui/ui_text.c'],cwd=root))
    source=out/'baseline.c';source.write_text((root/'tests/ui/text_resources.c').read_text().replace('../../port/src/port/ui/ui_text.c',old.as_posix()),encoding='utf-8')
exe=out/('baseline.exe' if baseline else 'text_resources.exe')
subprocess.run([compiler,'--target=i686-pc-windows-msvc','/nologo','/O2','/D_CRT_SECURE_NO_WARNINGS',
  '/I'+str(root/'port/src'),'/I'+str(root/'port/third_party/stb'),'/I'+str(sdl/'include'),str(source),
  '/Fe'+str(exe),'/Fo'+str(out/'fixture.obj'),'/link',str(sdl/'lib/x86/SDL2.lib')],cwd=out,check=True)
env=dict(os.environ,PATH=str(sdl/'lib/x86')+os.pathsep+os.environ['PATH'])
result=subprocess.run([str(exe),str(root/'data/fonts/plus-jakarta-sans')],env=env,capture_output=True,text=True,timeout=30)
(out/('baseline.log' if baseline else 'result.log')).write_text(result.stdout+result.stderr,encoding='utf-8')
print(result.stdout)
if baseline:
    assert result.returncode==1 and 'FAIL line' in result.stdout,'Old renderer unexpectedly passed'
else:
    assert result.returncode==0,'Resource recovery failed'

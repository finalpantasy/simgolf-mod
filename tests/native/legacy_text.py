"""Real GDI recording/copy/occlusion checks; no game, window or sound."""
from pathlib import Path
import os,subprocess,sys
root=Path(__file__).resolve().parents[2]
out=root/'build/legacy-text-tests';out.mkdir(parents=True,exist_ok=True)
ext=Path(os.environ.get('TOOLS_EXT','F:/dev/tools_ext'))
compiler=next((a for a in sys.argv[1:] if not a.startswith('--')),str(ext/'llvm/bin/clang-cl.exe'))
sdl=ext/'SDL2-2.32.10'
exe=out/'legacy_text.exe'
fixture=root/'tests/native/legacy_text.c'
if '--baseline' in sys.argv:
    # Restore the actual missing modern-font recorder, leaving every assertion intact.
    original=(root/'port/src/port/gdi.c').read_text()
    needle='if(rec->npix) { text_add(rec); text_snapshot(rec); }'
    assert original.count(needle)==1
    mutant=out/'gdi-no-modern-record.c'
    mutant.write_text(original.replace(needle,'if(0) { text_add(rec); text_snapshot(rec); }'))
    fixture=out/'baseline.c'
    fixture.write_text((root/'tests/native/legacy_text.c').read_text().replace('#include "port/gdi.c"','#include "'+mutant.as_posix()+'"'))
    exe=out/'baseline.exe'
cmd=[compiler,'--target=i686-pc-windows-msvc','/nologo','/O2','/Gy','/D_CRT_SECURE_NO_WARNINGS',
 '/I'+str(root/'port/src'),'/I'+str(root/'port/src/compat/msvc'),'/I'+str(root/'port/third_party/stb'),'/I'+str(sdl/'include'),
 str(fixture),str(root/'port/src/port/legacy_text_native.c'),'/Fe:'+str(exe),'/link','/OPT:REF',str(sdl/'lib/x86/SDL2.lib')]
subprocess.run(cmd,cwd=out,check=True)
env=dict(os.environ,PATH=str(sdl/'lib/x86')+os.pathsep+os.environ['PATH'])
font=root/'port/third_party/fonts/LiberationSans-Regular.ttf'
subprocess.run([str(exe),str(font)],env=env,check=True)

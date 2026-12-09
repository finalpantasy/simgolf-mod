"""Compile the actual accomplishments and matchup presenters, without a window."""
from pathlib import Path
import subprocess
import shutil
root=Path(__file__).resolve().parents[2]
out=root/'build/oct17-pages';out.mkdir(parents=True,exist_ok=True)
sdl=Path('F:/dev/tools_ext/SDL2-2.32.10')
sources=[root/'tests/ui/oct17_pages.c']
sources += [root/'port/src/port/ui'/('ui_'+n+'.c') for n in ('tokens','layout','hit','icons','faces','png','updates','draw','text','kit','course_map')]
sources += [root/'port/src/mods/json.c',root/'port/src/mods/semver.c',root/'port/third_party/tomlc99/toml.c']
exe=out/'pages.exe'
subprocess.run(['F:/dev/tools_ext/llvm/bin/clang-cl.exe','--target=i686-pc-windows-msvc','/nologo','/TC','/D_CRT_SECURE_NO_WARNINGS','/I'+str(root/'port/src'),'/I'+str(root/'port/src/port/ui'),'/I'+str(root/'port/third_party'),'/I'+str(root/'port/third_party/stb'),'/I'+str(sdl/'include'),*map(str,sources),'/Fo:'+str(out)+'/', '/Fe:'+str(exe),'/link',str(sdl/'lib/x86/SDL2.lib')],check=True,cwd=out)
shutil.copy2(sdl/'lib/x86/SDL2.dll',out/'SDL2.dll')
result=subprocess.run([str(exe),str(root/'data/fonts/plus-jakarta-sans'),str(out)],capture_output=True,text=True,cwd=out,creationflags=0x08000000|0x4000)
(out/'result.log').write_text(result.stdout+result.stderr)
print(result.stdout,end='')
raise SystemExit(result.returncode)

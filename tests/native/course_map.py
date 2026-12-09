"""Compile and render the actual scalable map with synthetic 50 and 160 tile courses."""
import shutil
import subprocess
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[2]
out = root / 'build/course-map-test'
out.mkdir(parents=True, exist_ok=True)
sdl = Path('F:/dev/tools_ext/SDL2-2.32.10')
sources = [root / 'tests/ui/course_map.c']
sources += [root/'port/src/port/ui'/('ui_'+name+'.c') for name in
            ('tokens','layout','hit','icons','faces','png','updates','draw','text','kit','course_map')]
sources += [root/'port/src/mods/json.c',root/'port/src/mods/semver.c',root/'port/third_party/tomlc99/toml.c']
exe = out/'course_map.exe'
subprocess.run([sys.argv[1],'--target=i686-pc-windows-msvc','/nologo','/TC','/D_CRT_SECURE_NO_WARNINGS',
                '/I'+str(root/'port/src'),'/I'+str(root/'port/third_party'),'/I'+str(root/'port/third_party/stb'),
                '/I'+str(sdl/'include'),*map(str,sources),'/Fe:'+str(exe),'/Fo:'+str(out)+'/',
                '/link',str(sdl/'lib/x86/SDL2.lib')],check=True,cwd=out)
shutil.copy2(sdl/'lib/x86/SDL2.dll',out/'SDL2.dll')
subprocess.run([str(exe),str(root/'data/fonts/plus-jakarta-sans'),str(out)],check=True,cwd=out)

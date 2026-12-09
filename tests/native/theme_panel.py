"""Compile and exercise the real SDL Themes panel, with no game/window/audio."""
import argparse
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('compiler')
    parser.add_argument('--sdl', type=Path, default=Path('F:/dev/tools_ext/SDL2-2.32.10'))
    args = parser.parse_args()
    out = ROOT/'build/theme-panel'
    out.mkdir(parents=True, exist_ok=True)
    sources = [ROOT/'tests/ui/theme_panel.c']
    sources += [ROOT/'port/src/port/ui'/('ui_'+name+'.c') for name in
                ('tokens','layout','hit','icons','faces','png','updates','draw','text','kit','frontend')]
    sources += [ROOT/'port/src/mods/json.c', ROOT/'port/src/mods/semver.c', ROOT/'port/third_party/tomlc99/toml.c']
    exe = out/'theme_panel.exe'
    subprocess.run([args.compiler,'--target=i686-pc-windows-msvc','/nologo','/TC','/D_CRT_SECURE_NO_WARNINGS',
                    '/I'+str(ROOT/'port/src'),'/I'+str(ROOT/'port/third_party'),'/I'+str(ROOT/'port/third_party/stb'),
                    '/I'+str(args.sdl/'include'),*map(str,sources),'/Fe:'+str(exe),'/Fo:'+str(out)+'/',
                    '/link',str(args.sdl/'lib/x86/SDL2.lib')],check=True,cwd=out)
    shutil.copy2(args.sdl/'lib/x86/SDL2.dll',out/'SDL2.dll')
    subprocess.run([str(exe),str(ROOT/'data/fonts/plus-jakarta-sans'),str(out)],check=True,cwd=out)


if __name__ == '__main__':
    main()

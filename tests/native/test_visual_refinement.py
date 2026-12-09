from pathlib import Path
import subprocess, shutil
root=Path(__file__).resolve().parents[2]
out=root/'build/visual-refinement/unit';out.mkdir(parents=True,exist_ok=True)
sdl=Path('F:/dev/tools_ext/SDL2-2.32.10')
cmd=['F:/dev/tools_ext/llvm/bin/clang-cl.exe','--target=i686-pc-windows-msvc','/nologo','/MT','/W4','/WX','/O2','/D_CRT_SECURE_NO_WARNINGS','/clang:-std=gnu11','/Iport/src',f'/I{sdl}/include',
'tests/native/test_visual_refinement.c','port/src/port/scenery_reflect.c','port/src/port/rainbow.c','port/src/port/environment.c','port/src/port/atmosphere.c',f'/Fe{out}/test.exe',f'/Fo{out}/','/link',f'/LIBPATH:{sdl}/lib/x86','SDL2.lib']
subprocess.run(cmd,cwd=root,check=True)
shutil.copy2(sdl/'lib/x86/SDL2.dll',out/'SDL2.dll')
raise SystemExit(subprocess.run([str(out/'test.exe')],cwd=root).returncode)

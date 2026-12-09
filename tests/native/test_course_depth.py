from pathlib import Path
import subprocess,os
root=Path(__file__).resolve().parents[2]
out=root/'build/lighting-depth/unit';out.mkdir(parents=True,exist_ok=True)
compiler='F:/dev/tools_ext/llvm/bin/clang-cl.exe'
sdl=Path('F:/dev/tools_ext/SDL2-2.32.10')
exe=out/'course_depth.exe'
subprocess.run([compiler,'--target=i686-pc-windows-msvc','/nologo','/MT','/W4','/O2','/D_CRT_SECURE_NO_WARNINGS','/clang:-std=gnu11','/Iport/src',f'/I{sdl}/include',
 'tests/native/test_course_depth.c','port/src/port/course_relief.c',os.environ.get('SIMGOLF_DEPTH_LIGHT_SOURCE','port/src/port/course_light.c'),os.environ.get('SIMGOLF_DEPTH_CAST_SOURCE','port/src/port/cast_shadow.c'),f'/Fe{exe}',f'/Fo{out}/','/link',f'/LIBPATH:{sdl}/lib/x86','SDL2.lib'],cwd=root,check=True)
import shutil,os
shutil.copy2(sdl/'lib/x86/SDL2.dll',out/'SDL2.dll')
raise SystemExit(subprocess.run([str(exe)],cwd=root,env={**os.environ,'SIMGOLF_MUTE':'1'}).returncode)

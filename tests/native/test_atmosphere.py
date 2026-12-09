from pathlib import Path
import subprocess
root=Path(__file__).resolve().parents[2]
out=root/'build/weather-atmosphere';out.mkdir(exist_ok=True,parents=True)
exe=out/'test_atmosphere.exe'
subprocess.run(['F:/dev/tools_ext/llvm/bin/clang-cl.exe','--target=i686-pc-windows-msvc','/nologo','/MT','/W4','/O2','/D_CRT_SECURE_NO_WARNINGS','/clang:-std=gnu11','/Iport/src',
 'tests/native/test_atmosphere.c','port/src/port/atmosphere.c','port/src/port/weather_state.c','port/src/port/weather_climate.c',f'/Fe{exe}',f'/Fo{out}/'],cwd=root,check=True)
raise SystemExit(subprocess.run([str(exe)],cwd=root).returncode)

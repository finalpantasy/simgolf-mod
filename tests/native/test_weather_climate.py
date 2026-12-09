"""Check regional odds, seasonal change, smooth transitions, pause and fallback."""
from pathlib import Path
import subprocess
root = Path(__file__).resolve().parents[2]
out = root / 'build/weather-climate'
out.mkdir(parents=True, exist_ok=True)
compiler = Path('F:/dev/tools_ext/llvm/bin/clang-cl.exe')
if not compiler.is_file():
    raise SystemExit(3)
exe = out / 'test_weather_climate.exe'
subprocess.run([str(compiler), '--target=i686-pc-windows-msvc', '/nologo', '/MT', '/W4',
                '/O2', '/D_CRT_SECURE_NO_WARNINGS', '/clang:-std=gnu11', '/Iport/src',
                'tests/native/test_weather_climate.c', 'port/src/port/weather_climate.c',
                f'/Fe{exe}', f'/Fo{out}/'], cwd=root, check=True)
raise SystemExit(subprocess.run([str(exe)], cwd=root).returncode)

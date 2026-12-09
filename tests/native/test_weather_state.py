"""Compile and verify the shared deterministic storm timeline."""
from pathlib import Path
import subprocess
root = Path(__file__).resolve().parents[2]
out = root / 'build/weather-state'
out.mkdir(parents=True, exist_ok=True)
compiler = Path('F:/dev/tools_ext/llvm/bin/clang-cl.exe')
if not compiler.is_file():
    raise SystemExit(3)
exe = out / 'test_weather_state.exe'
subprocess.run([str(compiler), '--target=i686-pc-windows-msvc', '/nologo', '/MT', '/W4',
                '/O2', '/clang:-std=gnu11', '/Iport/src', 'tests/native/test_weather_state.c',
                'port/src/port/weather_state.c', f'/Fe{exe}', f'/Fo{out}/'], cwd=root, check=True)
raise SystemExit(subprocess.run([str(exe)], cwd=root).returncode)

"""Verify real course pixels distinguish sky, ground and standing objects."""
from pathlib import Path
import subprocess

root = Path(__file__).resolve().parents[2]
out = root / 'build/weather-receiver'
out.mkdir(parents=True, exist_ok=True)
compiler = Path('F:/dev/tools_ext/llvm/bin/clang-cl.exe')
if not compiler.is_file():
    raise SystemExit(3)
exe = out / 'test_environment_receiver.exe'
subprocess.run([str(compiler), '--target=i686-pc-windows-msvc', '/nologo', '/MT', '/W4',
                '/O2', '/clang:-std=gnu11', '/Iport/src', 'tests/native/test_environment_receiver.c',
                'port/src/port/environment_receiver.c', f'/Fe{exe}', f'/Fo{out}/'], cwd=root, check=True)
raise SystemExit(subprocess.run([str(exe)], cwd=root).returncode)

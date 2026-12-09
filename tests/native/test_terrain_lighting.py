"""Standalone production lighting/recorder tests. No game or display is opened."""
from pathlib import Path
import os
import subprocess
import sys

root = Path(__file__).resolve().parents[2]
out = root / "build/terrain-lighting"
out.mkdir(parents=True, exist_ok=True)
compiler = sys.argv[1] if len(sys.argv) > 1 else "F:/dev/tools_ext/llvm/bin/clang-cl.exe"
exe = out / "terrain_lighting_tests.exe"
sources = [root / "tests/native/test_terrain_lighting.cpp",
           root / "port/src/platform/terrain_lighting.cpp",
           root / "port/src/platform/terrain_gl.cpp"]
subprocess.run([compiler, "/nologo", "/W4", "/WX", "/O2", "/EHsc", "/std:c++17",
                "/D_USE_MATH_DEFINES", "/I" + str(root / "port/src"),
                *map(str, sources), "/Fe:" + str(exe)], cwd=out, check=True)
result = subprocess.run([str(exe)], cwd=out, env={**os.environ, "SIMGOLF_MUTE": "1"},
                        capture_output=True, text=True, creationflags=0x08000000, check=True)
print(result.stdout, end="")
(out / "result.txt").write_text(result.stdout)

"""Compile and execute the actual price, placement, falloff and persistence model."""
import os
import pathlib
import subprocess

root = pathlib.Path(__file__).resolve().parents[2]
out = root / 'build/course-lights/core'
out.mkdir(parents=True, exist_ok=True)
compiler = pathlib.Path(os.environ.get('TOOLS_EXT', 'F:/dev/tools_ext')) / 'llvm/bin/clang.exe'
subprocess.run([str(compiler), '-std=c11', '-D_CRT_SECURE_NO_WARNINGS', '-Iport/src', 'tests/native/test_course_lamps.c',
                'port/src/port/course_lamps.c', '-o', str(out / 'tests.exe')], cwd=root, check=True)
subprocess.run([str(out / 'tests.exe'), str(out)], cwd=root, check=True)

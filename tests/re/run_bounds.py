"""Compile and run synthetic RE bounds tests, without game data or a game run."""
import pathlib
import subprocess
import sys

root = pathlib.Path(__file__).resolve().parents[2]
out = root / "build" / "re" / "bounds-test"
out.mkdir(parents=True, exist_ok=True)
compiler = sys.argv[1]
source = root / "tests" / "re" / "test_bounds.c"
if pathlib.Path(compiler).name.lower() == "clang-cl.exe":
    exe = out / "bounds.exe"
    command = [compiler, "/nologo", "/W4", "/WX", "/TC", str(source),
               "/Fo:" + str(out / "bounds.obj"), "/Fe:" + str(exe)]
else:
    exe = out / "bounds"
    command = [compiler, "-std=c11", "-Wall", "-Wextra", "-Werror",
               str(source), "-o", str(exe)]
subprocess.run(command, cwd=root, check=True)
subprocess.run([str(exe)], cwd=root, check=True)

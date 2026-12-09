#!/usr/bin/env python3
"""Compile and run deterministic golfer-weather gameplay logic checks."""

from __future__ import annotations

import os
import pathlib
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
DEFAULT_COMPILER = pathlib.Path("F:/dev/tools_ext/llvm/bin/clang-cl.exe")


def main() -> int:
    compiler = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_COMPILER
    if not compiler.is_file():
        print(f"cannot run: compiler missing: {compiler}")
        return 3

    out = ROOT / "build" / "weather-game"
    out.mkdir(parents=True, exist_ok=True)
    exe = out / "test_weather_game.exe"
    command = [
        str(compiler), "--target=i686-pc-windows-msvc", "/nologo", "/MT", "/W4", "/O2",
        "/clang:-std=gnu11", "/Iport/src", "tests/native/test_weather_game.c",
        "port/src/port/golf/weather_game.c", f"/Fe{exe}", f"/Fo{out}/",
    ]
    print("compile:", " ".join(command))
    built = subprocess.run(command, cwd=ROOT, check=False)
    if built.returncode:
        return built.returncode
    env = os.environ.copy()
    env["SIMGOLF_MUTE"] = "1"
    ran = subprocess.run([str(exe)], cwd=ROOT, env=env, check=False)
    return ran.returncode


if __name__ == "__main__":
    raise SystemExit(main())

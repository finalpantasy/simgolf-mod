#!/usr/bin/env python3
"""Compile and run procedural weather audio DSP checks without opening audio."""

from __future__ import annotations

import os
import pathlib
import subprocess
import sys
import math
import array
import wave

ROOT = pathlib.Path(__file__).resolve().parents[2]
DEFAULT_COMPILER = pathlib.Path("F:/dev/tools_ext/llvm/bin/clang-cl.exe")


def main() -> int:
    compiler = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_COMPILER
    if not compiler.is_file():
        print(f"cannot run: compiler missing: {compiler}")
        return 3

    out = ROOT / "build" / "weather-audio"
    evidence = ROOT / "build" / "logs" / "weather-audio"
    out.mkdir(parents=True, exist_ok=True)
    evidence.mkdir(parents=True, exist_ok=True)
    exe = out / "test_weather_audio.exe"
    command = [
        str(compiler),
        "--target=i686-pc-windows-msvc",
        "/nologo",
        "/MT",
        "/W4",
        "/O2",
        "/D_CRT_SECURE_NO_WARNINGS",
        "/clang:-std=gnu11",
        "/Iport/src",
        "tests/native/test_weather_audio.c",
        "port/src/port/weather_audio.c",
        "port/src/port/weather_state.c",
        f"/Fe{exe}",
        f"/Fo{out}/",
    ]
    print("compile:", " ".join(command))
    built = subprocess.run(command, cwd=ROOT, check=False)
    if built.returncode:
        return built.returncode
    env = os.environ.copy()
    env["SIMGOLF_MUTE"] = "1"
    fixture = out / 'synthetic-rain'
    fixture.mkdir(exist_ok=True)
    for name, gain in [('light',.025),('steady',.055),('heavy',.10)]:
        samples=array.array('h')
        for i in range(44100):
            value=round(32767*gain*math.sin(i*2*math.pi*311/44100))
            samples.extend([value,value])
        with wave.open(str(fixture/f'rain-{name}.wav'),'wb') as w:
            w.setparams((2,2,44100,44100,'NONE','not compressed'));w.writeframes(samples.tobytes())
    pack = pathlib.Path(env.get('SIMGOLF_WEATHER_TEST_PACK',str(fixture)))
    print('PCM pack:',pack)
    ran = subprocess.run([str(exe), str(evidence),str(pack)], cwd=ROOT, env=env, check=False)
    return ran.returncode


if __name__ == "__main__":
    raise SystemExit(main())

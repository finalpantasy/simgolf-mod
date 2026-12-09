"""Build only the synthetic override fixture; never link a game executable."""
import argparse
import pathlib
import re
import subprocess

root = pathlib.Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--gen", type=pathlib.Path, required=True)
parser.add_argument("--compiler", required=True)
args = parser.parse_args()
gen = args.gen.resolve()
if not (gen / "golf/golf_protos.h").is_file():
    parser.error("missing translated declarations under --gen")
out = root / "build/re/bounds-runtime"
out.mkdir(parents=True, exist_ok=True)
exe = out / "bounds.exe"
# Windows may reserve the original low addresses for the process heap.
# Relocate literals in copies of our own code, never in game/decompiler data.
addresses = {0x4c0000, 0x4c8a28, 0x510000, 0x51a068, 0x51b068, 0x530000,
             0x53ba48, 0x53f3e8, 0x5685c8, 0x571ff4, 0x5783a1, 0x5a47b8,
             0x5a5a2c, 0x5a9370, 0x5a9ce0, 0x5aaa30}
def relocated_copy(source):
    text = source.read_text(encoding="utf8")
    def replace(match):
        address = int(match[0], 16)
        return hex(address + 0x20000000) if address in addresses else match[0]
    text = re.sub(r"0x[0-9a-fA-F]+", replace, text)
    target = out / source.name
    target.write_text(text, encoding="utf8")
    return str(target)

fixture = relocated_copy(root / "tests/re/test_bounds_runtime.c")
override = relocated_copy(root / "port/src/port/golf/re_bounds.c")
command = [args.compiler, "/nologo", "/TC",
           "/clang:--target=i686-pc-windows-msvc", "/D_CRT_SECURE_NO_WARNINGS",
           "/DSIMGOLF_PORT_FS", "/Iport/src", "/Iport/src/compat/msvc", "/Isrc",
           "/Iport/src/port/golf",
           "/I" + str(gen / "golf"), "/I" + str(gen / "jgld"),
           "/Fo:" + str(out) + "/", "/Fe:" + str(exe),
           fixture, override,
           "/link", "kernel32.lib", "/BASE:0x60000000", "/DYNAMICBASE:NO",
           "/LARGEADDRESSAWARE:NO"]
subprocess.run(command, cwd=root, check=True)
subprocess.run([str(exe)], cwd=root, check=True)

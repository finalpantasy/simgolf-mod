"""Run the production low-level CRT shim against disposable real x86 files."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
out = ROOT / 'build/crt-io-unit'
out.mkdir(parents=True, exist_ok=True)
parser = argparse.ArgumentParser(__doc__)
parser.add_argument('compiler', nargs='?', default='F:/dev/tools_ext/llvm/bin/clang-cl.exe')
parser.add_argument('--baseline', action='store_true', help='Test the unmodified HEAD source without editing it')
args = parser.parse_args()
crt = (subprocess.check_output(['git', 'show', 'HEAD:port/src/port/crt.c'], cwd=ROOT).decode()
       if args.baseline else (ROOT / 'port/src/port/crt.c').read_text())
io = crt[crt.index('static char *g_fd_written[256]'):crt.index('\n// ------------------------------------------------------------------ stdio')]
fixture = (ROOT / 'tests/native/crt_io_fixture.c').read_text()
(out / 'fixture.c').write_text(fixture.replace('/* PRODUCTION_IO */', io))
compiler = args.compiler
exe = out / 'fixture.exe'
command = [compiler, '--target=i686-pc-windows-msvc', '/nologo', '/W4', '/O2',
           '/I' + str(ROOT / 'port/src/compat/msvc'), str(out / 'fixture.c'), '/Fe' + str(exe)]
build = subprocess.run(command, cwd=out, capture_output=True, text=True)
if build.returncode:
    print(build.stdout + build.stderr)
    raise SystemExit(build.returncode)
results = [subprocess.run([str(exe)] + mode, cwd=out, capture_output=True, text=True)
           for mode in ([], ['invalid'])]
log = ''.join(result.stdout + result.stderr for result in results)
label = 'baseline' if args.baseline else 'fixed'
(out / (label + '.log')).write_text(log)
(out / (label + '.json')).write_text(json.dumps({
    'source_sha256': hashlib.sha256(crt.encode()).hexdigest(),
    'tested_io_sha256': hashlib.sha256(io.encode()).hexdigest(),
    'exe_sha256': hashlib.sha256(exe.read_bytes()).hexdigest(),
    'return_codes': [r.returncode for r in results],
}, indent=2))
print(log, end='')
raise SystemExit(any(r.returncode for r in results))

"""Execute production stream functions with real x86 files and fault probes."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[2]
out = ROOT / 'build/crt-stdio-unit'
out.mkdir(parents=True, exist_ok=True)
parser = argparse.ArgumentParser(__doc__)
parser.add_argument('compiler', nargs='?', default='F:/dev/tools_ext/llvm/bin/clang-cl.exe')
parser.add_argument('--baseline', action='store_true', help='Test unchanged HEAD without editing it')
args = parser.parse_args()
crt = (subprocess.check_output(['git', 'show', 'HEAD:port/src/port/crt.c'], cwd=ROOT).decode()
       if args.baseline else (ROOT / 'port/src/port/crt.c').read_text(encoding='utf-8'))
stream = crt.split('// ------------------------------------------------------------------ stdio\n', 1)[1]
stream = stream.split('// ------------------------------------------------------------------ icall wrappers', 1)[0]
fixture = (ROOT / 'tests/native/crt_stdio_fixture.c').read_text(encoding='utf-8')
(out / 'fixture.c').write_text(fixture.replace('/* PRODUCTION_STDIO */', stream), encoding='utf-8')
exe = out / 'fixture.exe'
build = subprocess.run([args.compiler, '--target=i686-pc-windows-msvc', '/nologo', '/W4', '/O2',
                        str(out / 'fixture.c'), '/Fe' + str(exe)],
                       cwd=out, capture_output=True, text=True)
if build.returncode:
    print(build.stdout + build.stderr)
    raise SystemExit(build.returncode)
results = [subprocess.run([str(exe), mode], cwd=out, capture_output=True, text=True)
           for mode in ('normal', 'full', 'calloc', 'strdup', 'close', 'missing', 'contracts')]
log = ''.join(r.stdout + r.stderr for r in results)
label = 'baseline' if args.baseline else 'fixed'
(out / (label + '.log')).write_text(log, encoding='utf-8')
(out / (label + '.json')).write_text(json.dumps({
    'source_sha256': hashlib.sha256(crt.encode()).hexdigest(),
    'tested_stdio_sha256': hashlib.sha256(stream.encode()).hexdigest(),
    'exe_sha256': hashlib.sha256(exe.read_bytes()).hexdigest(),
    'return_codes': [r.returncode for r in results],
}, indent=2), encoding='utf-8')
print(log, end='')
raise SystemExit(any(r.returncode for r in results))

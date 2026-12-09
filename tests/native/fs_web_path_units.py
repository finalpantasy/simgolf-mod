"""Run browser path C against disposable real directories, with fetch stubbed."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess

root = Path(__file__).resolve().parents[2]
out = root / 'build/fs-web-path-unit'
out.mkdir(parents=True, exist_ok=True)
p = argparse.ArgumentParser(__doc__)
p.add_argument('compiler', nargs='?', default='F:/dev/tools_ext/llvm/bin/clang-cl.exe')
p.add_argument('--baseline', action='store_true')
args = p.parse_args()
source = (subprocess.check_output(['git', 'show', 'HEAD:port/src/port/fs.c'], cwd=root).decode()
          if args.baseline else (root / 'port/src/port/fs.c').read_text(encoding='utf-8'))
tables = source[source.index('typedef struct {'):source.index('static void mkdirs(')]
paths = source[source.index('// DOS path -> normalized'):source.index('static int wild_match(')]
fixture = (root / 'tests/native/fs_web_path_fixture.c').read_text(encoding='utf-8')
(out / 'fixture.c').write_text(fixture.replace('/* PRODUCTION_TABLES */', tables).replace('/* PRODUCTION_PATHS */', paths), encoding='utf-8')
exe = out / 'fixture.exe'
cmd = [args.compiler, '--target=i686-pc-windows-msvc', '/nologo', '/O2',
       '/D_CRT_SECURE_NO_WARNINGS', '/D_CRT_NONSTDC_NO_WARNINGS',
       '/I' + str(root / 'port/src/compat/msvc'), str(out / 'fixture.c'),
       str(root / 'port/src/compat/msvc/dirent.c'), '/Fe' + str(exe)]
build = subprocess.run(cmd, cwd=out, capture_output=True, text=True)
if build.returncode:
    print(build.stdout + build.stderr)
    raise SystemExit(build.returncode)
r = subprocess.run([str(exe)], cwd=out, capture_output=True, text=True)
label = 'baseline' if args.baseline else 'fixed'
(out / (label + '.log')).write_text(r.stdout + r.stderr, encoding='utf-8')
(out / (label + '.json')).write_text(json.dumps({
    'source_sha256': hashlib.sha256(source.encode()).hexdigest(),
    'tested_paths_sha256': hashlib.sha256((tables + paths).encode()).hexdigest(),
    'exe_sha256': hashlib.sha256(exe.read_bytes()).hexdigest(), 'return_code': r.returncode,
}, indent=2), encoding='utf-8')
print(r.stdout + r.stderr, end='')
raise SystemExit(r.returncode)

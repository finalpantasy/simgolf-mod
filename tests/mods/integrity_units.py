"""Compile mod parsing and save-record helpers independently of generated game code."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess

root = Path(__file__).resolve().parents[2]
out = root / 'build/mods-integrity-unit'
out.mkdir(parents=True, exist_ok=True)
p = argparse.ArgumentParser(__doc__)
p.add_argument('compiler', nargs='?', default='F:/dev/tools_ext/llvm/bin/clang-cl.exe')
p.add_argument('--baseline', action='store_true')
args = p.parse_args()
sources = []
hashes = {}
for name in ('semver.c', 'json.c', 'saverec.c'):
    rel = 'port/src/mods/' + name
    source = (subprocess.check_output(['git', 'show', 'HEAD:' + rel], cwd=root).decode()
              if args.baseline else (root / rel).read_text(encoding='utf-8'))
    path = out / name
    probes = '''#include <stdio.h>
extern size_t audit_fread(void *, size_t, size_t, FILE *);
extern int audit_ferror(FILE *);
extern int audit_fclose(FILE *);
extern int audit_fseek(FILE *, long, int);
#define fread audit_fread
#define ferror audit_ferror
#define fclose audit_fclose
#define fseek audit_fseek
''' if name in ('semver.c', 'saverec.c') else ''
    path.write_text(probes + source, encoding='utf-8')
    sources.append(str(path))
    hashes[rel] = hashlib.sha256(source.encode()).hexdigest()
exe = out / 'fixture.exe'
cmd = [args.compiler, '--target=i686-pc-windows-msvc', '/nologo', '/O2', '/Gy',
       '/D_CRT_SECURE_NO_WARNINGS', '/D_CRT_NONSTDC_NO_WARNINGS',
       '/I' + str(root / 'port/src'), '/I' + str(root / 'port/third_party'),
       '/I' + str(root / 'port/src/compat/msvc'),
       str(root / 'tests/mods/integrity_fixture.c'), *sources,
       *[str(root / 'port/src/mods' / name) for name in
         ('manifest.c', 'resolve.c', 'session.c', 'store.c', 'modmgr.c', 'relocate.c', 'data.c')],
       str(root / 'port/src/compat/msvc/dirent.c'),
       str(root / 'port/third_party/tomlc99/toml.c'), '/Fe' + str(exe), '/link', '/OPT:REF']
build = subprocess.run(cmd, cwd=out, capture_output=True, text=True)
if build.returncode:
    print(build.stdout + build.stderr)
    raise SystemExit(build.returncode)
r = subprocess.run([str(exe)], cwd=out, capture_output=True, text=True)
label = 'baseline' if args.baseline else 'fixed'
(out / (label + '.log')).write_text(r.stdout + r.stderr, encoding='utf-8')
(out / (label + '.json')).write_text(json.dumps({
    'source_sha256': hashes, 'exe_sha256': hashlib.sha256(exe.read_bytes()).hexdigest(),
    'return_code': r.returncode,
}, indent=2), encoding='utf-8')
print(r.stdout + r.stderr, end='')
raise SystemExit(r.returncode)

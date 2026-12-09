"""Verify content retention using the real report fields from a native runtime log."""
import argparse
import re
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('compiler')
    ap.add_argument('--log', type=Path, required=True)
    args = ap.parse_args()
    out = ROOT / 'build/report-content'
    out.mkdir(parents=True, exist_ok=True)
    lines = args.log.read_bytes().splitlines()
    snapshots = {}
    kind = None
    for line in lines:
        closed = re.match(rb'reports: closed (\d+) ', line)
        if closed:
            kind = int(closed[1])
            if kind in snapshots:
                kind = None
            elif kind in (2, 3, 4, 5, 6, 9, 10, 20, 21, 22, 23):
                snapshots[kind] = []
            else:
                kind = None
            continue
        text = re.fullmatch(rb"reports: text (\d+),(\d+) a(\d+) c([0-9a-f]+) '(.*)'", line)
        if kind is not None and text and text[5]:
            snapshots[kind].append(text.groups())
    snapshots = {k: v for k, v in snapshots.items() if v}
    assert len(snapshots) >= 8, 'Need actual captured report families, not an empty fixture'
    generated = ['#define FIXTURES ' + str(len(snapshots)), 'static void load_fixture(RpSnap *s,int f){s->magic=RP_MAGIC;switch(f){']
    for f, (kind, items) in enumerate(snapshots.items()):
        generated.append(f'case {f}:s->kind={kind};')
        for x, y, align, color, text in items:
            literal = ''.join('\\x%02x' % b for b in text[:159])
            generated.append('s->it[s->n]=(RpItem){.type=RP_IT_TEXT,.x=%d,.y=%d,.align=%d,.col=0x%s};' % (int(x), int(y), int(align), color.decode()))
            generated.append(f'snprintf(s->it[s->n++].s,RP_TEXT,"%s","{literal}");')
            if kind == 22 and int(y) == 48:
                generated.append(f'snprintf(s->title,sizeof s->title,"%s","{literal}");')
        generated.append('break;')
    generated.append('}}')
    (out / 'report_fixture.h').write_text('\n'.join(generated))
    sdl = Path('F:/dev/tools_ext/SDL2-2.32.10')
    sources = [ROOT / 'tests/ui/report_content.c']
    sources += [ROOT / 'port/src/port/ui' / ('ui_' + n + '.c') for n in ('tokens','layout','hit','icons','faces','png','updates','draw','text','kit')]
    sources += [ROOT / 'port/src/mods/json.c', ROOT / 'port/src/mods/semver.c', ROOT / 'port/third_party/tomlc99/toml.c']
    exe = out / 'report_content.exe'
    subprocess.run([args.compiler,'--target=i686-pc-windows-msvc','/nologo','/TC','/D_CRT_SECURE_NO_WARNINGS',
                    '/I'+str(out),'/I'+str(ROOT/'port/src'),'/I'+str(ROOT/'port/src/port/ui'),'/I'+str(ROOT/'port/third_party'),
                    '/I'+str(ROOT/'port/third_party/stb'),'/I'+str(sdl/'include'),*map(str,sources),'/Fe:'+str(exe),'/Fo:'+str(out)+'/',
                    '/link',str(sdl/'lib/x86/SDL2.lib')],check=True,cwd=out)
    shutil.copy2(sdl/'lib/x86/SDL2.dll',out/'SDL2.dll')
    subprocess.run([str(exe),str(ROOT/'data/fonts/plus-jakarta-sans')],check=True,cwd=out)


if __name__ == '__main__':
    main()

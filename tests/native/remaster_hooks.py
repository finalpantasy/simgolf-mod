"""Check actual translated bindings, including transforms that precede UI patches."""
import pathlib
import re
import sys
import json

folder = pathlib.Path(sys.argv[1]) / 'golf'
report = (folder / 'report.txt').read_text(encoding='utf-8')
config = json.loads((pathlib.Path(__file__).resolve().parents[2] / 'port/tools/translate/golf.document.json').read_text())
affected = [name.removeprefix('FUN_') for name in config['patches']]
missed = [line for line in report.splitlines() if 'patch not applied:' in line and any(line.startswith(a + ' ') for a in affected)]
assert not missed, 'a remaster patch did not reach the translated body: ' + '\n'.join(missed)
code = '\n'.join(p.read_text(encoding='utf-8') for p in folder.glob('golf_[0-9][0-9].c'))
required = {
    'rp_begin(39);': 1,
    'rp_snapshot_begin(uVar24,uVar25,iVar23-uVar24,iVar28-uVar25);': 1,
    'rp_snapshot_ready();': 1,
    'rp_snapshot_end();': 1,
    'dlg_document_begin(local_400);': 1,
    'dlg_document_frame(local_408,1);': 1,
    'dlg_document_flush(&DAT_00519a60);': 1,
    'if (!rp_profile_preview())': 1,
    'rp_profile_outfit(uVar10);': 1,
    'gw_hide = gw_tutorial(': 1,
}
for text, count in required.items():
    assert code.count(text) == count, f'missing or duplicate runtime hook: {text}'
assert re.search(r'rp_done\(\);\s+FUN_00483d30\(\);\s+DAT_00822d68 = 0;\s+iVar28 = extraout_EDX_02;', code), 'analysis cleanup is not bound to its original exit'
print(f'remaster hooks: {len(required) + 2} translated-source checks passed')

# Card task-114i: a new release must never replace the player's own mods.ini.
#   python tests/release/test_mods_ini.py
# 1. package.sh stages the defaults as app/mods.ini.default, never app/mods.ini (unzipping over an install).
# 2. copy_app.ps1 (Setup.cmd's copy step) keeps an existing mods.ini, even from an old zip that still has one,
#    refreshes mods.ini.default, and writes mods.ini from the defaults only on a fresh install.
# 3. sgupdate (the in-app updater) lists mods.ini.default as a program file and never mods.ini.
# Exit 0 when every check passes.
import argparse, os, re, subprocess, sys, tempfile

root = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
fails = 0
def check(name, ok, detail=''):
    global fails
    print(('PASS' if ok else 'FAIL') + ': ' + name + (' (' + detail + ')' if detail else ''))
    if not ok: fails += 1

pkg = open(os.path.join(root, 'tools/release/package.sh'), encoding='utf-8').read()
check('package.sh stages mods.ini.default', '"$A/mods.ini.default"' in pkg)
check('package.sh never stages app/mods.ini', re.search(r'"\$A/mods\.ini"', pkg) is None)
check('package.sh ships copy_app.ps1 next to setup.ps1', 'copy_app.ps1' in pkg)
setup = open(os.path.join(root, 'tools/release/setup/setup.ps1'), encoding='utf-8').read()
check('setup.ps1 copies through copy_app.ps1', 'copy_app.ps1' in setup and 'Copy-Item -Path (Join-Path $app "*")' not in setup)
upd = open(os.path.join(root, 'port/src/updater/sgupdate.c'), encoding='utf-8').read()
items = re.search(r'ITEMS\[\] = \{([^}]*)\}', upd, re.S).group(1)
check('sgupdate refreshes mods.ini.default', '"mods.ini.default"' in items)
check('sgupdate never touches mods.ini', '"mods.ini"' not in items)

parser = argparse.ArgumentParser(description='Verify setup preserves existing player settings and mod files.')
parser.add_argument('--copy-script', default=os.path.join(root, 'tools/release/setup/copy_app.ps1'))
script = parser.parse_args().copy_script
def run(app, inst):
    r = subprocess.run(['powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-App', app, '-Dir', inst],
                       capture_output=True, text=True)
    return r.returncode, r.stderr.strip()
def write(p, s):
    os.makedirs(os.path.dirname(p), exist_ok=True)
    open(p, 'w', encoding='utf-8').write(s)
def read(p):
    return open(p, encoding='utf-8').read() if os.path.exists(p) else None

with tempfile.TemporaryDirectory() as t:
    app, inst = os.path.join(t, 'app'), os.path.join(t, 'install')
    write(os.path.join(app, 'golf.exe'), 'new exe')
    write(os.path.join(app, 'mods.ini.default'), '; new defaults\n')
    write(os.path.join(app, 'data/tables/x.txt'), 'new table')
    write(os.path.join(app, 'mods/load_order.toml'), 'active="default"\n')
    write(os.path.join(app, 'mods/ui_hud/mod.toml'), 'release mod defaults\n')
    write(os.path.join(app, 'mods/new_mod/mod.toml'), 'new missing mod defaults\n')
    # update over an install with the player's own switches
    write(os.path.join(inst, 'golf.exe'), 'old exe')
    write(os.path.join(inst, 'mods.ini'), '[ui]\nhud=original\n')
    profile = 'active="custom"\n[profiles.custom]\nmods=["my_mod"]\n'
    write(os.path.join(inst, 'mods/load_order.toml'), profile)
    write(os.path.join(inst, 'mods/ui_hud/mod.toml'), 'player edited builtin mod\n')
    write(os.path.join(inst, 'mods/my_mod/mod.toml'), 'player custom mod\n')
    code, err = run(app, inst)
    check('update runs', code == 0, err)
    check('update keeps the player\'s mods.ini', read(os.path.join(inst, 'mods.ini')) == '[ui]\nhud=original\n')
    check('update copies the program', read(os.path.join(inst, 'golf.exe')) == 'new exe' and read(os.path.join(inst, 'data/tables/x.txt')) == 'new table')
    check('update refreshes mods.ini.default', read(os.path.join(inst, 'mods.ini.default')) == '; new defaults\n')
    check('update keeps the player mod profile', read(os.path.join(inst, 'mods/load_order.toml')) == profile)
    check('update keeps edited builtin mod files', read(os.path.join(inst, 'mods/ui_hud/mod.toml')) == 'player edited builtin mod\n')
    check('update keeps custom mods', read(os.path.join(inst, 'mods/my_mod/mod.toml')) == 'player custom mod\n')
    check('update adds missing mod defaults', read(os.path.join(inst, 'mods/new_mod/mod.toml')) == 'new missing mod defaults\n')
    check('both launchers receive the new program', read(os.path.join(inst, 'Sim Golf Remastered.exe')) == 'new exe')
    # an old zip that still carries a mods.ini
    write(os.path.join(app, 'mods.ini'), '; zip copy\n')
    code, err = run(app, inst)
    check('an old zip with mods.ini does not overwrite the player\'s', code == 0 and read(os.path.join(inst, 'mods.ini')) == '[ui]\nhud=original\n', err)
    check('repeated updates keep the player profile', read(os.path.join(inst, 'mods/load_order.toml')) == profile)
    os.remove(os.path.join(app, 'mods.ini'))
    # fresh install
    fresh = os.path.join(t, 'fresh')
    code, err = run(app, fresh)
    check('a fresh install gets mods.ini from the defaults', code == 0 and read(os.path.join(fresh, 'mods.ini')) == '; new defaults\n', err)
    check('a fresh install gets the default mod profile', read(os.path.join(fresh, 'mods/load_order.toml')) == 'active="default"\n')
    check('a fresh install gets builtin mods', read(os.path.join(fresh, 'mods/ui_hud/mod.toml')) == 'release mod defaults\n')
    # A player-managed directory link is preserved without adding files behind it.
    linked = os.path.join(t, 'linked-install')
    target = os.path.join(t, 'player-mod-target')
    os.makedirs(linked); os.makedirs(target)
    write(os.path.join(target, 'load_order.toml'), profile)
    assert os.path.commonpath([os.path.abspath(t), os.path.abspath(target)]) == os.path.abspath(t)
    assert os.path.commonpath([os.path.abspath(t), os.path.abspath(linked)]) == os.path.abspath(t)
    link = os.path.join(linked, 'mods')
    made = subprocess.run(['cmd.exe', '/d', '/c', 'mklink', '/J', link, target], capture_output=True, text=True)
    check('junction fixture created inside the temporary test directory', made.returncode == 0, made.stderr.strip())
    if made.returncode == 0:
        code, err = run(app, linked)
        check('setup preserves an existing linked mod directory', code == 0 and read(os.path.join(target, 'load_order.toml')) == profile, err)
        check('setup does not write new defaults through the mod directory link', not os.path.exists(os.path.join(target, 'new_mod')))
print('mods.ini kept: %d failed' % fails)
sys.exit(1 if fails else 0)

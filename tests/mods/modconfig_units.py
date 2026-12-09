from pathlib import Path
import os, subprocess, shutil
root=Path(__file__).resolve().parents[2]
out=root/'build/mod-config-tests'; out.mkdir(parents=True,exist_ok=True)
mods=out/'mods'; (mods/'builtin/camera_controls').mkdir(parents=True,exist_ok=True)
shutil.copyfile(root/'mods/builtin/camera_controls/mod.toml',mods/'builtin/camera_controls/mod.toml')
(mods/'load_order.toml').write_text('active="default"\n[profiles.default]\nmods=["camera_controls"]\n[profiles.empty]\nmods=[]\n[profiles.vanilla]\nmods=[]\n')
options=out/'options.ini'; options.write_text('[camera]\npan_speed=900\n[audio]\nmaster=37\n')
env=os.environ|{'SIMGOLF_OPTIONS_FILE':str(options),'SIMGOLF_MODS_DIR':str(mods),'SIMGOLF_MODS':str(out/'absent.ini'),'SIMGOLF_MUTE':'1'}
exe=root/'build/native/modconfig_tests.exe'
lines=[]
def run(mode,profile='default',**changes):
 p=subprocess.run([str(exe),mode,'--profile',profile],cwd=root,env=env|changes,text=True,capture_output=True,timeout=20)
 lines.append(p.stdout+p.stderr)
 assert p.returncode==0, lines[-1]
run('catalog'); run('write')
text=options.read_text(); assert 'camera.pan_speed=600' in text and '[camera]' not in text and 'master=37' in text, text
before=options.read_bytes()
run('read'); run('off','empty'); run('off','vanilla')
assert options.read_bytes()==before
bad=out/'nonexistent-parent/options.ini'
run('nosave',SIMGOLF_OPTIONS_FILE=str(bad))
assert not bad.exists()
(out/'results.txt').write_text('\n'.join(lines))
print('\n'.join(x for l in lines for x in l.splitlines() if x.startswith('modconfig_tests:')))
print('PASS: scoped persistence, Options synchronization, mod off, vanilla, custom preservation, failed-write reporting')

"""Focused native PR regression batch. No game, windows or audio devices."""
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
compiler = sys.argv[1]
for name in ('pr_art_recovery', 'pr_terrain_cache', 'pr_settings_io', 'pr_option_persistence_status',
             'pr_file_listing', 'pr_input_guards', 'pr_ui_memory'):
    subprocess.run([sys.executable, str(ROOT/'tests/native'/ (name+'.py')), compiler], check=True, cwd=ROOT)
subprocess.run([sys.executable,str(ROOT/'port/tests/test_required_patches.py')],check=True,cwd=ROOT)
out=ROOT/'build/pr-reliability';out.mkdir(parents=True,exist_ok=True)
exe=out/'hud_tuck_policy.exe'
subprocess.run([compiler,'--target=i686-pc-windows-msvc','/nologo','/W4','/WX','/I'+str(ROOT/'port/src'),str(ROOT/'port/tests/hud_tuck_policy_test.c'),'/Fe:'+str(exe),'/Fo:'+str(out/'hud_tuck_policy.obj')],check=True,cwd=out)
subprocess.run([str(exe)],check=True,cwd=ROOT)
print('PASS: native PR failure contracts and translator/HUD policy regressions')

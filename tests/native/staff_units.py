# Targeted UI unit regression, no game or window, inherited machine lock.
import os,ctypes,subprocess,sys,pathlib
if not os.environ.get('GAMELOCK_SLOT'):raise RuntimeError('Machine lock required')
ctypes.windll.kernel32.SetPriorityClass(ctypes.windll.kernel32.GetCurrentProcess(),0x4000)
pathlib.Path('build/tmp').mkdir(parents=True,exist_ok=True)
r=subprocess.run(['build/native/ui_tests.exe'],capture_output=True,text=True,creationflags=0x08000000|0x4000,timeout=60,env={**os.environ,'SIMGOLF_MUTE':'1'})
pathlib.Path('evidence/task-104/ui-units.txt').write_text(r.stdout+r.stderr)
print(r.stdout[-1600:]);print(r.stderr[-500:]);sys.exit(r.returncode)

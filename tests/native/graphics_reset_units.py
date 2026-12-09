"""Render real text before/after loss and verify the test rejects missing recovery."""
from pathlib import Path
import os,subprocess,sys
root=Path(__file__).resolve().parents[2]
out=root/'build/graphics-reset-unit';out.mkdir(parents=True,exist_ok=True)
ext=Path(os.environ.get('TOOLS_EXT','F:/dev/tools_ext'));sdl=ext/'SDL2-2.32.10'
compiler=sys.argv[1] if len(sys.argv)>1 else str(ext/'llvm/bin/clang-cl.exe')
env=dict(os.environ,PATH=str(sdl/'lib/x86')+os.pathsep+os.environ['PATH'])
source=root/'port/src/port/ui/ui_text.c'
def run(name,production):
 exe=out/(name+'.exe')
 cmd=[compiler,'--target=i686-pc-windows-msvc','/nologo','/O2','/D_CRT_SECURE_NO_WARNINGS',
      '/I'+str(root/'port/src'),'/I'+str(root/'port/third_party/stb'),'/I'+str(sdl/'include'),
      str(root/'tests/ui/test_text.c'),str(production),'/Fe'+str(exe),'/link',str(sdl/'lib/x86/SDL2.lib')]
 subprocess.run(cmd,cwd=out,check=True,capture_output=True)
 r=subprocess.run([str(exe),str(root/'data/fonts/plus-jakarta-sans')],env=env,capture_output=True,text=True,timeout=60)
 (out/(name+'.log')).write_text(r.stdout+r.stderr);print(name+': '+r.stdout.splitlines()[-1]);return r.returncode
assert run('fixed',source)==0
s=source.read_text();start=s.rindex('void uit_device_reset(')
mutant=out/'no-recovery.c';mutant.write_text(s[:start]+'void uit_device_reset(UiText *t) {(void)t;}\n')
assert run('no-recovery-negative-control',mutant)==1
print('graphics text recovery and regression sensitivity: PASS')

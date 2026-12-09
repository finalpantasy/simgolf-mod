from pathlib import Path
import subprocess
import sys
root=Path(__file__).resolve().parents[2]
out=root/'build/text-selection';out.mkdir(parents=True,exist_ok=True)
compiler=sys.argv[1] if len(sys.argv)>1 else 'F:/dev/tools_ext/llvm/bin/clang-cl.exe'
exe=out/'fixture.exe'
subprocess.run([compiler,'/nologo','/W4','/WX','/D_CRT_SECURE_NO_WARNINGS','/I'+str(root/'port/src'),str(root/'tests/native/text_selection.c'),'/Fe:'+str(exe)],check=True,cwd=out,capture_output=True)
r=subprocess.run([str(exe)],capture_output=True,text=True,check=True,creationflags=0x08000000)
print(r.stdout,end='')

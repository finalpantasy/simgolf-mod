"""Run a small exe from a folder whose name is outside the ANSI code page and
check that the production exe_path_ansi() gives a path the C runtime can open,
while plain GetModuleFileNameA (the old call) cannot."""
from pathlib import Path
import shutil,subprocess,sys,tempfile
R=Path(__file__).resolve().parents[2];O=R/'build/exe-path-unicode';O.mkdir(parents=True,exist_ok=True)
src=O/'probe.c';src.write_text(r'''
#include <stdio.h>
#include <string.h>
#include "platform/exe_path.h"
static int opens(const char *p){FILE*f=fopen(p,"rb");if(f)fclose(f);return f!=NULL;}
int main(void){char a[MAX_PATH],b[MAX_PATH];
 exe_path_ansi(a,MAX_PATH);GetModuleFileNameA(NULL,b,MAX_PATH);
 printf("%d %d %d\n",opens(a),opens(b),strchr(a,'?')==NULL);return 0;}
''')
exe=O/'probe.exe'
subprocess.run([sys.argv[1],'--target=i686-pc-windows-msvc','/nologo','/TC','/I'+str(R/'port/src'),str(src),'/Fe:'+str(exe),'/Fo:'+str(O/'probe.obj')],check=True,cwd=O)
# Greek and CJK are outside every Western ANSI code page.
d=Path(tempfile.gettempdir())/'simgolf Ω漢 test'
shutil.rmtree(d,ignore_errors=True);d.mkdir()
try:
    shutil.copy(exe,d/'probe.exe')
    import ctypes
    buf=ctypes.create_unicode_buffer(260)
    if not ctypes.windll.kernel32.GetShortPathNameW(str(d),buf,260) or buf.value==str(d):
        print('SKIP exe path: this volume has no short names');sys.exit(0)
    out=subprocess.run([str(d/'probe.exe')],capture_output=True,text=True,timeout=30).stdout.split()
    new_ok,old_ok,clean=map(int,out)
    if not (new_ok and clean):print('FAIL exe path: exe_path_ansi gave a path fopen cannot open');sys.exit(1)
    if old_ok:print('FAIL negative control: GetModuleFileNameA opened the folder, so the test proves nothing');sys.exit(1)
    print('PASS exe path: non-ANSI folder opens through the short path; GetModuleFileNameA alone does not')
finally:
    shutil.rmtree(d,ignore_errors=True)

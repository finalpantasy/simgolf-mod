"""Deterministically interleave the production font/UI path helper across two threads."""
from pathlib import Path
import subprocess, sys
root=Path(__file__).resolve().parents[2]
out=root/'build/host-path-threads';out.mkdir(parents=True,exist_ok=True)
source=(root/'port/src/port/host_win32.c').read_text()
start=source.index('const char *host_data_path(')
fn=source[start:source.index('\n}',start)+2]
fixture=r'''
#include <windows.h>
#include <stdio.h>
#include <string.h>
static char g_exe_dir[MAX_PATH]="C:/SimGolf";
/* PRODUCTION */
static HANDLE ready,done;
static DWORD WINAPI font_thread(void *unused) {
 const char *p=host_data_path("/fonts/plus-jakarta-sans/PlusJakartaSans-Regular.ttf");
 SetEvent(ready);
 if(WaitForSingleObject(done,5000)!=WAIT_OBJECT_0)return 2;
 return strcmp(p,"C:/SimGolf/fonts/plus-jakarta-sans/PlusJakartaSans-Regular.ttf")?1:0;
}
int main(void) {
 ready=CreateEventA(NULL,TRUE,FALSE,NULL);done=CreateEventA(NULL,TRUE,FALSE,NULL);
 HANDLE thread=CreateThread(NULL,0,font_thread,NULL,0,NULL);
 if(!thread||WaitForSingleObject(ready,5000)!=WAIT_OBJECT_0)return 3;
 for(int i=0;i<4;i++)host_data_path("/ui/frosted_mint.toml");
 SetEvent(done);
 if(WaitForSingleObject(thread,5000)!=WAIT_OBJECT_0)return 3;
 DWORD code=3;GetExitCodeThread(thread,&code);
 printf("font/UI path isolation: %s\n",code?"FAIL":"PASS");
 CloseHandle(thread);CloseHandle(ready);CloseHandle(done);return code;
}
'''
compiler=sys.argv[1] if len(sys.argv)>1 else 'F:/dev/tools_ext/llvm/bin/clang-cl.exe'
def run(name,production):
 p=out/(name+'.c');p.write_text(fixture.replace('/* PRODUCTION */',production))
 exe=out/(name+'.exe')
 subprocess.run([compiler,'--target=i686-pc-windows-msvc','/nologo','/O2','/D_CRT_SECURE_NO_WARNINGS',str(p),'/Fe'+str(exe)],cwd=out,check=True,capture_output=True)
 r=subprocess.run([str(exe)],capture_output=True,text=True,timeout=20)
 (out/(name+'.log')).write_text(r.stdout+r.stderr);print(name+': '+r.stdout.strip());return r.returncode
assert run('fixed',fn)==0
assert run('shared-buffer-negative-control',fn.replace('__declspec(thread) ',''))==1
print('production thread isolation and regression sensitivity: PASS')

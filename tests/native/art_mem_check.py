"""The HD art pointer check (hd_art.c mem_ok) reuses regions it already
queried within a frame, re-queries after each list close or 100 ms, never
trusts the cache from another thread, and still rejects freed memory.
Issue 73: one query per pointer per sprite took a third of the game thread.
--baseline REV runs the same assertions on an older hd_art.c and expects the
query-count check to fail. The cache is stale within a frame by design: a read
of memory the game freed mid-frame faults inside the recording guard (issue 78),
which is cheaper than asking the system again for every LUT read."""
import argparse,re,subprocess,sys
from pathlib import Path
R=Path(__file__).resolve().parents[2]
ap=argparse.ArgumentParser();ap.add_argument('compiler');ap.add_argument('--baseline');a=ap.parse_args()
s=subprocess.check_output(['git','show',a.baseline+':port/src/port/hd_art.c'],cwd=R,text=True) if a.baseline else (R/'port/src/port/hd_art.c').read_text()
i=s.index('static int mem_ok(uint32_t p, uint32_t n)')
start=s.rfind('\n\n',0,s.rfind('typedef struct { uint32_t lo; uint64_t hi; } OkRegion;',0,i)) if 'OkRegion' in s[:i] else i
code=s[start:s.index('\n}\n',i)+3]
if 'mem_ok_forget' not in code:code+='static void mem_ok_forget(void){}\n'
O=R/'build/art-mem-check'/('baseline' if a.baseline else 'candidate');O.mkdir(parents=True,exist_ok=True)
fixture=r'''
#include <stdint.h>
#include <stdio.h>
#include <windows.h>
static int queries;static DWORD tick=1000;
static SIZE_T counted_query(LPCVOID p,PMEMORY_BASIC_INFORMATION m,SIZE_T n){queries++;return VirtualQuery(p,m,n);}
static DWORD fake_tick(void){return tick;}
#define VirtualQuery counted_query
#define GetTickCount fake_tick
'''+code+r'''
#undef VirtualQuery
static __declspec(noinline) int read_byte(volatile uint8_t *p){return *p;}   // the fault is in a callee, as in record_sprite
static int checks,failures;
#define CHECK(x) do{checks++;if(!(x)){failures++;printf("FAIL %d %s\n",__LINE__,#x);}}while(0)
static DWORD WINAPI other(LPVOID p){int q=queries;mem_ok((uint32_t)(uintptr_t)p,64);return queries>q;}
int main(void){
 uint8_t *m=VirtualAlloc(NULL,1<<20,MEM_COMMIT|MEM_RESERVE,PAGE_READWRITE);uint32_t p=(uint32_t)(uintptr_t)m;
 mem_ok_forget();
 CHECK(mem_ok(p,8));int first=queries;
 for(int k=0;k<100;k++)CHECK(mem_ok(p+k*256,512));
 CHECK(queries==first);   // the same region: no new system calls within a frame
 HANDLE t=CreateThread(NULL,0,other,m,0,NULL);DWORD used=0;WaitForSingleObject(t,INFINITE);GetExitCodeThread(t,&used);CloseHandle(t);
 CHECK(used==1);          // another thread always asks Windows
 int before=queries;tick+=101;CHECK(mem_ok(p,8)&&queries==before+1);   // stale after 100 ms
 VirtualFree(m,0,MEM_RELEASE);mem_ok_forget();
 CHECK(!mem_ok(p,8));     // freed memory is rejected after the frame closes
 {uint8_t *f=VirtualAlloc(NULL,1<<16,MEM_COMMIT|MEM_RESERVE,PAGE_READWRITE);uint32_t q=(uint32_t)(uintptr_t)f;
  mem_ok_forget();CHECK(mem_ok(q,0x100));VirtualFree(f,1<<16,MEM_DECOMMIT);   // the game releases it after the cache learned it
  CHECK(mem_ok(q,0x100));          // the per-frame cache is stale within the frame by design (issue 78)
  volatile int caught=0;           // the guard around recording (record_sprite_guarded) takes the fault
  __try{read_byte(f);}__except(GetExceptionCode()==EXCEPTION_ACCESS_VIOLATION?EXCEPTION_EXECUTE_HANDLER:EXCEPTION_CONTINUE_SEARCH){caught=1;}
  CHECK(caught);mem_ok_forget();CHECK(!mem_ok(q,0x100));VirtualFree(f,0,MEM_RELEASE);}
 CHECK(!mem_ok(0x100,4)&&!mem_ok(0xfffffff0u,0x20));
 printf("art memory check: %d checks, %d failures\n",checks,failures);return failures?1:0;}
'''
c=O/'fixture.c';c.write_text(fixture);exe=O/'fixture.exe'
subprocess.run([a.compiler,'--target=i686-pc-windows-msvc','/nologo','/TC',str(c),'/Fe:'+str(exe),'/Fo:'+str(O/'fixture.obj')],check=True,cwd=O)
r=subprocess.run([str(exe)],capture_output=True,text=True,timeout=60);print(r.stdout.strip())
if a.baseline:
    if r.returncode==0:print('FAIL negative control: baseline passed');sys.exit(1)
    print('PASS negative control: baseline rejected');sys.exit(0)
sys.exit(r.returncode)

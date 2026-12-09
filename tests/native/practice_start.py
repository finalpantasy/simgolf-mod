"""Run the actual translated round starter with controlled visitor failures."""
from pathlib import Path
import os, re, subprocess, sys

R=Path(__file__).resolve().parents[2]
G=Path(os.environ.get('SIMGOLF_PRACTICE_GEN',str(R/'build/gen')))/'golf'
O=R/'build/practice-start-units';O.mkdir(parents=True,exist_ok=True)
def function(address):
    marker=f'/* FUN_{address} @'
    for p in sorted(G.glob('golf_*.c')):
        s=p.read_text()
        if marker in s:
            a=s.index(marker);b=s.find('\n/* FUN_',a+len(marker))
            return s[a:] if b<0 else s[a:b]
    raise AssertionError('Missing translated production function '+address)
source=r'''
#include "port/native.h"
#include "port/runtime.h"
#include <assert.h>
#include <stdlib.h>
#include <stdio.h>
#include <string.h>
#include <windows.h>
typedef unsigned char undefined,undefined1,byte;
typedef unsigned short undefined2,ushort;
typedef unsigned int undefined4,uint;
typedef int int3;
typedef unsigned char bool;
#define CONCAT31(a,b) (((uint)(a)<<8)|(unsigned char)(b))
#define CONCAT22(a,b) (((uint)(unsigned short)(a)<<16)|(unsigned short)(b))
unsigned char *practice_test_image;
#undef PORT_TRACE
#define PORT_TRACE(address) ((void)0)
static int enabled=1,popup,calls,sequence[3],sequence_n,skill_dialog,theme;
int mods_get_int(const char *name,int fallback){assert(!strcmp(name,"fixes.practice_start"));(void)fallback;return enabled;}
unsigned roster_address(unsigned address){return address;}
unsigned staff_base(void){return 0x585850;}
int FUN_004065c0(void){skill_dialog++;return 0;}
undefined4 FUN_004481b0(int a,uint b,int c,int d,undefined4 e){(void)a;(void)b;(void)c;(void)d;(void)e;return 0;}
int FUN_0045c1e0(void *p,ushort n){(void)p;(void)n;return 0;}
int FUN_00467130(int a,int b,int c){(void)a;(void)c;return b;}
undefined4 FUN_00437fa0(char *p,int a,int b){(void)p;(void)a;(void)b;theme++;return 1;}
uint FUN_0046d6e0(int a,uint b,uint c,int d,uint e){
 (void)a;(void)b;(void)c;(void)d;(void)e;popup++;
 assert(strstr((char *)0x51a068,"playing partner"));return 0;
}
uint FUN_00421bc0(int invited){
 (void)invited;assert(calls<sequence_n);int slot=sequence[calls++];
 // Includes mutations made even by a failed ordinary visitor allocation.
 *(int *)0x59ae7c+=1;*(int *)0x59dea0+=7;
 int destination=slot>=0&&slot<152?slot:100;
 memset((void *)(0x5794b8+destination*256),0x45,256);
 return (unsigned)slot;
}
''' + function('00426670') + function('0040f190') + r'''
static unsigned char golfers[152*256],queue[0x320],counts[128],guard[256];
static LONG WINAPI fault(EXCEPTION_POINTERS *e){
 fprintf(stderr,"fixture fault at %08lx accessing %08lx\n",e->ContextRecord->Eip,(unsigned long)e->ExceptionRecord->ExceptionInformation[1]);
 ExitProcess(3);return EXCEPTION_EXECUTE_HANDLER;
}
static void seed(void){
 memset((void *)0x4c0000,0,0x100000);
 memset((void *)0x820000,0,0x20000);
 memset((void *)0x5794b8,0x77,sizeof golfers);
 memset((void *)0x5793b8,0x99,sizeof guard);
 memset((void *)0x5689e8,0x12,sizeof queue);
 memset((void *)0x59dea0,0x34,sizeof counts);
 *(int *)0x59ae7c=3;*(int *)0x5a5a24=17;*(int *)0x5a59f8=-1;
 *(unsigned *)0x59e7b8=0x2000|0x4000|0x800;
 *(unsigned short *)0x4c2c9c=1;*(int *)0x4c2e14=2;
 // Startup cleanup changes this golfer and its queue reference before a fail.
 *(unsigned char *)(0x5794d9+10*256)=1;
 *(unsigned char *)(0x5794da+10*256)=0;
 *(short *)(0x57956e+10*256)=9;*(short *)(0x5689e8+4)=9;
 memcpy(golfers,(void *)0x5794b8,sizeof golfers);
 memcpy(queue,(void *)0x5689e8,sizeof queue);
 memcpy(counts,(void *)0x59dea0,sizeof counts);
 memcpy(guard,(void *)0x5793b8,sizeof guard);
 popup=calls=skill_dialog=theme=0;enabled=1;
}
static void failed(int first,int second,int third,int n,int match){
 seed();sequence[0]=first;sequence[1]=second;sequence[2]=third;sequence_n=n;
 FUN_0040f190(match);
 assert(calls==n && popup==1 && theme==0 && skill_dialog==0);
 assert(!memcmp(golfers,(void *)0x5794b8,sizeof golfers));
 assert(!memcmp(queue,(void *)0x5689e8,sizeof queue));
 assert(!memcmp(counts,(void *)0x59dea0,sizeof counts));
 assert(!memcmp(guard,(void *)0x5793b8,sizeof guard));
 assert(*(int *)0x59ae7c==3 && *(int *)0x5a5a24==17 && *(int *)0x5a59f8==-1);
 assert(*(unsigned *)0x59e7b8==(0x2000|0x800)); // no automatic retry; invitation retained
 assert(*(int *)0x4c2e14==2);
}
int main(void){
 SetErrorMode(SEM_NOGPFAULTERRORBOX|SEM_FAILCRITICALERRORS);SetUnhandledExceptionFilter(fault);
 _set_abort_behavior(0,_WRITE_ABORT_MSG|_CALL_REPORTFAULT);
 practice_test_image=calloc(1,5242880);assert(practice_test_image);
 failed(-1,0,0,1,0);failed(101,-1,0,2,0);failed(100,-1,0,2,0);
 failed(101,102,-1,3,0);failed(152,0,0,1,0);failed(100,-1,0,2,1);
 seed();sequence[0]=100;sequence[1]=101;sequence_n=2;FUN_0040f190(0);
 assert(calls==2 && popup==0 && *(int *)0x5a59f8==101);
 assert(*(short *)(0x57955a+100*256)==101 && *(short *)(0x57955a+101*256)==100);
 assert(*(unsigned char *)(0x5794d0+101*256)==0x24);
 assert((*(unsigned *)0x59e7b8&0x6000)==0);
 assert(!memcmp(guard,(void *)0x5793b8,sizeof guard));
 seed();sequence[0]=100;sequence[1]=101;sequence_n=2;FUN_0040f190(1);
 assert(popup==0 && theme==1 && *(int *)0x5a59f8==101 && *(int *)0x4c2e14==-1);
 seed();enabled=0;sequence[0]=100;sequence[1]=-1;sequence_n=2;FUN_0040f190(0);
 assert(popup==0 && *(unsigned char *)0x5793d0==0x24); // unchanged off switch
 puts("PASS practice start: translated first/odd/second failures, full rollback, repeat request, bounds, match, successful pairs and original switch");
 return 0;
}
'''
def mapped(s):
    # Relocate only original image addresses in private fixture copies. Leave
    # every control branch, byte offset, field width and allocation call intact.
    return re.sub(r'\b0x[0-9a-fA-F]+\b',lambda m:
                  f'((uintptr_t)(practice_test_image+{int(m[0],16)-0x400000}))'
                  if 0x400000<=int(m[0],16)<0x900000 else m[0],s)
fixture=O/'test.c';fixture.write_text(mapped(source))
helper=R/'port/src/port/golf/practice_start.c'
helper_source=helper.read_text()
if '--negative' in sys.argv:
    helper_source=helper_source.replace('if (!g_practice_start.armed || slot < 152) return 0;','if (1) return 0;')
    assert helper_source!=helper.read_text()
helper=O/('unchecked.c' if '--negative' in sys.argv else 'mapped-helper.c')
helper.write_text('#include <stdint.h>\nextern unsigned char *practice_test_image;\n'+mapped(helper_source))
exe=O/('negative.exe' if '--negative' in sys.argv else 'test.exe')
compiler=Path(os.environ.get('TOOLS_EXT','F:/dev/tools_ext'))/'llvm/bin/clang-cl.exe'
command=[str(compiler),'--target=i686-pc-windows-msvc','/nologo','/O1','/Zi','/MT','/D_CRT_SECURE_NO_WARNINGS',
         '/I'+str(G),'/I'+str(R/'port/src'),'/I'+str(R/'port/src/compat/msvc'),
         str(fixture),str(helper),'/Fo'+str(O)+'/', '/Fe'+str(exe),'/link','/DEBUG','/BASE:0x60000000','/FIXED']
build=subprocess.run(command,cwd=O,capture_output=True,text=True)
(O/'build.log').write_text(build.stdout+build.stderr)
assert build.returncode==0,'\n'.join(x for x in (build.stdout+build.stderr).splitlines() if 'error:' in x)[:2000]
run=subprocess.run([str(exe)],capture_output=True,text=True,timeout=15)
(O/('negative.log' if '--negative' in sys.argv else 'result.log')).write_text(run.stdout+run.stderr)
print(run.stdout+run.stderr,end='')
if '--negative' in sys.argv:
    assert run.returncode!=0 and ('popup==1' in run.stderr or 'calls<sequence_n' in run.stderr),run
    print('PASS sensitivity: unchanged assertions reject bypassed production guard')
else: assert run.returncode==0,run.returncode

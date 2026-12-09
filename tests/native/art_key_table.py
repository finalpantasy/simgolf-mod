"""Fill the production HD art key table past its cap and check that evicted
(S_NONE) keys are reclaimed while queued, ready and failed keys survive."""
from pathlib import Path
import re,subprocess,sys
R=Path(__file__).resolve().parents[2];O=R/'build/art-key-table';O.mkdir(parents=True,exist_ok=True)
s=(R/'port/src/port/hd_art.c').read_text()
a=s.index('enum { S_NONE, S_QUEUED, S_READY, S_FAILED };');b=s.index('static CRITICAL_SECTION g_lock;',a)
table=s[a:b]
a=s.index('static int key_eq(Key x, Key y)');b=s.index('\n// The texture an entry needs',a)
fns=s[a:b]
fixture=r'''
#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <windows.h>
typedef struct { uint32_t a, b; } Key;
'''+table+fns+r'''
static Key k(uint32_t i){Key x={i,i*7u+1u};return x;}
int main(void){
 SetErrorMode(SEM_FAILCRITICALERRORS|SEM_NOGPFAULTERRORBOX);
 g_ks=calloc(KS_N,sizeof *g_ks);
 int cap=KS_N*3/4;
 // Early keys stay in use: queued, ready and failed. The rest were evicted.
 for(uint32_t i=0;i<(uint32_t)cap+1;i++){KeyState *t=ks_find(k(i),1);assert(t);
  t->state=i<1000?S_QUEUED:i<2000?S_READY:i<3000?S_FAILED:S_NONE;}
 KeyState *t=ks_find(k(0xfffff0u),1);
 if(!t){printf("FAIL: full table refused a new key\n");return 1;}
 if(g_nks!=3001){printf("FAIL: %d keys after compaction, want 3001\n",g_nks);return 1;}
 for(uint32_t i=0;i<3000;i++){KeyState *q=ks_find(k(i),0);
  if(!q||q->state!=(i<1000?S_QUEUED:i<2000?S_READY:S_FAILED)){printf("FAIL: live key %u lost\n",i);return 1;}}
 if(ks_find(k(4000),0)){printf("FAIL: evicted key kept\n");return 1;}
 // A table that is mostly live must not be swept again on every lookup.
 for(uint32_t i=0;i<(uint32_t)cap;i++){KeyState *q=ks_find(k(0x1000000u+i),1);if(q)q->state=S_READY;}
 int before=g_nks;ks_find(k(0x2000000u),1);ks_find(k(0x2000001u),1);
 if(g_nks<before){printf("FAIL: live table compacted again\n");return 1;}
 printf("PASS art key table: evicted keys reclaimed, %d live keys kept, no repeated sweep\n",3000);
 return 0;
}
'''
c=O/'fixture.c';c.write_text(fixture)
exe=O/'fixture.exe'
subprocess.run([sys.argv[1],'--target=i686-pc-windows-msvc','/nologo','/TC',str(c),'/Fe:'+str(exe),'/Fo:'+str(O/'fixture.obj')],check=True,cwd=O)
r=subprocess.run([str(exe)],capture_output=True,text=True,timeout=120)
print(r.stdout.strip())
sys.exit(r.returncode)

"""Compare generated corner queries and creation scopes against the unchanged original path."""
from pathlib import Path
import json
import subprocess
import sys

root = Path(__file__).resolve().parents[2]
out = root / 'build/course-loading-unit'
out.mkdir(parents=True, exist_ok=True)
cfg = json.loads((root / 'port/tools/translate/golf.course_loading.json').read_text())
cache = Path('F:/dev/simgolf/build/ghidra_work/port/functions.jsonl')
sys.path.insert(0, str(root / 'port/tools/translate'))
from required_patches import validate_required_patches
functions = [json.loads(line) for line in cache.open(encoding='utf-8')]
selected = [f for f in functions if f['name'] in cfg['patches']]
validate_required_patches(selected, cfg['required_patch_counts'], cfg['patches'])
generated = root / 'build/gen-candidate/golf/golf_01.c'
if generated.is_file():
    body = generated.read_text()
    body = body[body.index('uint FUN_0040bfe0('):]
    body = body[:body.index('\n#undef')]
    branch = body[body.index('if (port_course_fast())'):body.index('      iVar2 = param_2 - 1;')]
    calls = [line for line in branch.splitlines() if 'return port_course_height(' in line]
    assert len(calls) == 4 and all(line.count(',') == 1 for line in calls), 'translated hook must pass coordinates only'
    assert '((code *)' not in branch, 'original executable address is not a compiled callback'
original = next(f['c'] for f in selected if f['name'] == 'FUN_0040bfe0')
candidate = original
for old, new in cfg['patches']['FUN_0040bfe0']:
    assert candidate.count(old) == 1
    candidate = candidate.replace(old, new)
# The production grid pass makes precisely these side/stride substitutions.
original = original.replace('0x32', 'MAP_W').replace('FUN_0040bfe0(', 'before_corner(')
candidate = candidate.replace('0x32', 'MAP_W').replace('FUN_0040bfe0(', 'after_corner(')
runtime = (root / 'port/src/port/runtime.c').read_text()
scope = runtime[runtime.index('static unsigned g_course_depth;'):runtime.index('\nuint32_t port_trace_buf')]
prefix = r'''
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
typedef uint32_t uint;
#define GRID_MAX_SIDE 160
static int setting = 1, reads, height_calls, height_bias;
static int MAP_W;
static unsigned char tiles[160*160], flat[160*160], slopes[160*160*8], attrs[16*48];
#define DAT_005722e8 (*(char *)tiles)
#define DAT_00543018 (*(char *)flat)
#define DAT_0051b770 (*(uint32_t *)slopes)
#define DAT_0057837c (*(char *)attrs)
static int mods_get_int(const char *key, int fallback) {
  if (strcmp(key,"performance.fast_course_loading") || fallback!=1) abort();
  reads++; return setting;
}
static double host_now_ms(void) { return 0; }
static uint FUN_0040c170(int x, int y) {
  height_calls++;
  return (uint)(x*37-y*13-71+height_bias);
}
static uint FUN_0042f4b0(int x,int y,uint *high,uint *low) {
  uint a[4]={FUN_0040c170(x,y),FUN_0040c170(x+1,y),FUN_0040c170(x+1,y-1),FUN_0040c170(x,y-1)};
  *high=*low=a[0];
  for(int i=1;i<4;i++){if((int)a[i]>(int)*high)*high=a[i];if((int)a[i]<(int)*low)*low=a[i];}
  return a[3];
}
'''
wrapper = (root / 'port/src/port/golf/course_loading.c').read_text().replace('#include \"golf_protos.h\"', '').replace('#include \"port/runtime.h\"', '')
source = prefix + scope + wrapper + original + candidate + r'''
static unsigned long long checks;
static void check(int ok,const char *why) {checks++;if(!ok){fprintf(stderr,"FAIL %s\n",why);exit(1);}}
int main(void) {
  check(!port_course_fast(),"no optimization outside creation");
  port_course_end(0);
  check(!port_course_fast(),"end cannot underflow");
  port_course_begin(0,0);
  check(!port_course_fast(),"live course editing keeps original path");
  port_course_end(0);
  port_course_begin(1,0);
  check(port_course_fast(),"creation enables the policy");
  int count=reads;
  port_course_begin(1,0);
  check(port_course_fast()&&reads==count,"nested rebuild retains policy");
  port_course_end(0);
  check(port_course_fast(),"nested return keeps generator scope");
  int sizes[]={50,100,158};
  for(int side=0;side<3;side++) {
    MAP_W=sizes[side];
    for(int i=0;i<MAP_W*MAP_W;i++){tiles[i]=0;flat[i]=(unsigned char)(i*19);}
    for(int flags=0;flags<16;flags++) {
      memcpy(attrs,&flags,4);
      for(int cached=0;cached<3;cached++) {
        memset(slopes,cached==2?0x81:0,sizeof slopes);
        for(int x=-1;x<=MAP_W;x++)for(int y=-1;y<=MAP_W;y++)for(uint k=0;k<8;k++) {
          height_calls=0; uint a=before_corner(x,y,k,cached!=0); int old_calls=height_calls;
          height_calls=0; uint b=after_corner(x,y,k,cached!=0); int new_calls=height_calls;
          check(a==b,"corner result differs");
          if(x>=0&&x<MAP_W&&y>=0&&y<MAP_W&&(k&1)&&cached!=2&&!(flags&14))
            check(old_calls==4&&new_calls==1,"unused corner calls not removed");
          else check(old_calls==new_calls,"special/cached/boundary path changed");
        }
      }
    }
  }
  port_course_end(0);
  check(!port_course_fast(),"scope does not leak into gameplay");
  check(!port_course_textures_fast(),"ordinary rebuild does not schedule texture jobs");
  port_course_begin(1,0x00470a60); port_course_end(0x00470a60);
  check(port_course_textures_fast(),"completed new course schedules its first texture batch");
  port_course_textures_done();
  check(!port_course_textures_fast(),"texture batch is consumed once");
  port_course_begin(1,0x0042f7a0);
  height_calls=0;
  uint h=port_course_height_cached(20,30,FUN_0040c170);
  check(port_course_height_cached(20,30,FUN_0040c170)==h&&height_calls==1,"same immutable vertex evaluated once per rebuild");
  port_course_end(0x0042f7a0);
  height_bias=100;
  port_course_begin(1,0x0042f7a0);
  height_calls=0;
  check(port_course_height_cached(20,30,FUN_0040c170)==h+100&&height_calls==1,"new rebuild invalidates changed height inputs");
  port_course_end(0x0042f7a0);
  height_calls=0;port_course_height_cached(20,30,FUN_0040c170);port_course_height_cached(20,30,FUN_0040c170);
  check(height_calls==2,"no height cache outside rebuild");
  g_height_epoch=UINT32_MAX;
  port_course_begin(1,0x0042f7a0);height_calls=0;
  check(port_course_height_cached(20,30,FUN_0040c170)==h+100&&height_calls==1,"epoch wrap cannot revive old cache entries");
  port_course_end(0x0042f7a0);
  setting=0; port_course_begin(1,0);
  check(!port_course_fast(),"switch restores original path");
  MAP_W=50;memset(attrs,0,sizeof attrs);memset(slopes,0,sizeof slopes);
  height_calls=0; after_corner(20,20,1,0);
  check(height_calls==4,"disabled query performs original four calls");
  port_course_end(0);
  printf("PASS course loading: %llu assertions, corner equality and exact special paths, 4 to 1 height queries\n",checks);
}
'''
(out / 'test.c').write_text(source)
compiler = sys.argv[1] if len(sys.argv)>1 else 'F:/dev/tools_ext/llvm/bin/clang-cl.exe'
exe = out / 'test.exe'
r = subprocess.run([compiler,'--target=i686-pc-windows-msvc','/nologo','/W4','/O2',str(out/'test.c'),'/Fe'+str(exe)],cwd=out,capture_output=True,text=True)
if r.returncode:
    print(r.stdout,r.stderr)
    raise SystemExit(r.returncode)
subprocess.run([str(exe)],check=True)
print('PASS course translation: all 3 functions and both generator exits validated')

jobs = r'''
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <stdio.h>
#include <stdlib.h>
static int fail_threads;
static HANDLE create_thread(LPSECURITY_ATTRIBUTES a,SIZE_T b,LPTHREAD_START_ROUTINE c,LPVOID d,DWORD e,LPDWORD f) {
  return fail_threads ? NULL : CreateThread(a,b,c,d,e,f);
}
#define SG_CREATE_THREAD create_thread
#include "port/parallel_jobs.h"
static volatile LONG visits[200], finishes;
static int result[200];
static void job(void *p,int i) {
  if(i<0||i>=*(int *)p)abort();
  if(i%11==0)Sleep(1);
  InterlockedIncrement(visits+i); result[i]=i*i+17;
}
static void finish(void) {InterlockedIncrement(&finishes);}
int main(void) {
  int sizes[]={0,1,2,7,8,17,163}; int checks=0;
  for(int fail=0;fail<2;fail++)for(int repeat=0;repeat<10;repeat++)for(int k=0;k<7;k++) {
    int n=sizes[k];fail_threads=fail;
    for(int i=0;i<200;i++){visits[i]=0;result[i]=0;}finishes=0;
    int workers=sg_run_jobs(n,job,finish,&n);
    if(workers<0||workers>3||finishes!=workers||(fail&&workers))return 1;
    for(int i=0;i<200;i++) {
      if(visits[i]!=(i<n)||result[i]!=(i<n?i*i+17:0))return 2;
      checks++;
    }
  }
  printf("PASS bounded decode jobs: %d exact-once/join checks, small batches and worker-creation failure\n",checks);
}
'''
(out / 'jobs.c').write_text(jobs)
exe = out / 'jobs.exe'
r = subprocess.run([compiler,'--target=i686-pc-windows-msvc','/nologo','/W4','/O2','/I'+str(root/'port/src'),str(out/'jobs.c'),'/Fe'+str(exe)],cwd=out,capture_output=True,text=True)
if r.returncode:
    print(r.stdout,r.stderr)
    raise SystemExit(r.returncode)
subprocess.run([str(exe)],check=True)

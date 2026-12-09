"""Run the production visible-art recovery queue under a small queue budget."""
from pathlib import Path
import subprocess,os
R=Path(__file__).resolve().parents[2];O=R/'build/visible-art-recovery';O.mkdir(parents=True,exist_ok=True)
s=(R/'port/src/port/hd_art.c').read_text();a=s.index('static void recover_visible(void) {');b=s.index('\nstatic int upload_done',a);fn=s[a:b]
fixture=r'''
#include <assert.h>
#include <stdlib.h>
#include <stdio.h>
#include <string.h>
#include <windows.h>
#define TEX_N 16
#define QN 2
#define S_NONE 0
#define S_QUEUED 1
typedef int Key;
typedef struct {int key;} Req;
typedef struct {Key key;void *tex;Req *request;} Tex;
typedef struct {int hidden,shadow_file,key;} Entry;
typedef struct {int n;Entry *e;} List;
typedef struct {int state;} KeyState;
static int g_recover_cursor,g_cur_ok[2],g_lock,g_qt,g_qh,g_wake,locks,wakes;
static List g_cur[2];static Tex g_tex[TEX_N];static Req requests[TEX_N],g_q[QN];static KeyState state[TEX_N];
#define EnterCriticalSection(x) (locks++)
#define LeaveCriticalSection(x) (locks--)
#define SetEvent(x) (wakes++)
static Key entry_key(const Entry *e,int shadow){return e->key+shadow;}
static Tex *tex_find(Key k,int create){(void)create;assert(k>=0&&k<TEX_N);return g_tex+k;}
static KeyState *ks_find(Key k,int create){(void)create;assert(locks==1);return state+k;}
/* PRODUCTION */
int main(void){
 SetErrorMode(SEM_FAILCRITICALERRORS|SEM_NOGPFAULTERRORBOX);
 _set_abort_behavior(0,_WRITE_ABORT_MSG|_CALL_REPORTFAULT);
 for(int i=0;i<TEX_N;i++){requests[i].key=i;g_tex[i].key=i;g_tex[i].request=requests+i;}
 Entry a[]={{0,1,2},{1,-1,7}},b[]={{0,-1,5}};
 g_cur[0]=(List){2,a};g_cur[1]=(List){1,b};g_cur_ok[0]=g_cur_ok[1]=1;
 recover_visible();assert(locks==0&&wakes==2&&g_qt==2&&g_recover_cursor<TEX_N);
 assert(g_q[0].key==2&&g_q[1].key==3);
 assert(state[0].state==S_NONE&&state[7].state==S_NONE);
 g_qh=g_qt;recover_visible();assert(g_qt==3&&g_q[0].key==5&&g_recover_cursor==TEX_N);
 for(int i=0;i<TEX_N;i++)assert(state[i].state==((i==2||i==3||i==5)?S_QUEUED:S_NONE));
 recover_visible();assert(g_qt==3&&locks==0);
 memset(state,0,sizeof state);g_qt=g_qh=0;g_recover_cursor=0;g_tex[2].tex=(void*)1;g_tex[3].request=NULL;
 recover_visible();assert(g_qt==1&&g_q[0].key==5&&g_recover_cursor==TEX_N);
 memset(state,0,sizeof state);g_qt=g_qh=0;g_recover_cursor=0;g_cur_ok[0]=g_cur_ok[1]=0;
 recover_visible();assert(g_qt==0&&g_recover_cursor==TEX_N&&locks==0);
 puts("PASS visible recovery: scene/shadow/top layers, queue budget, hidden/history exclusion, pending/ready requests and no repeats");
}
'''
def run(name,production):
 p=O/(name+'.c');p.write_text(fixture.replace('/* PRODUCTION */',production));exe=O/(name+'.exe')
 compiler=Path(os.environ.get('TOOLS_EXT','F:/dev/tools_ext'))/'llvm/bin/clang-cl.exe'
 subprocess.run([str(compiler),'--target=i686-pc-windows-msvc','/nologo','/O2',str(p),'/Fe'+str(exe),'/Fo'+str(O/(name+'.obj'))],check=True,capture_output=True)
 r=subprocess.run([str(exe)],capture_output=True,text=True,timeout=30);(O/(name+'.log')).write_text(r.stdout+r.stderr);return r
r=run('visible',fn);assert r.returncode==0,r.stderr;print(r.stdout.strip())
old='''static void recover_visible(void) {
 EnterCriticalSection(&g_lock);
 for(;g_recover_cursor<TEX_N && g_qt-g_qh<QN;g_recover_cursor++) {
  Tex *t=g_tex+g_recover_cursor;if(!t->request||t->tex)continue;
  KeyState *s=ks_find(t->key,1);if(s&&s->state==S_NONE){g_q[g_qt++%QN]=*t->request;s->state=S_QUEUED;SetEvent(g_wake);}
 }
 LeaveCriticalSection(&g_lock);
}'''
r=run('all-cache-negative',old);assert r.returncode!=0,'Historical cache replay must fail the unchanged visible-scene assertions'
print('PASS unchanged assertions reject historical-cache replay')

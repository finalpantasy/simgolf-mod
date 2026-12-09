"""Exercise the production presenter gate with controlled decoder completion."""
from pathlib import Path
import subprocess
import sys

root = Path(__file__).resolve().parents[2]
out = root / 'build/clubhouse-loading-units'
out.mkdir(parents=True, exist_ok=True)
s = (root / 'port/src/port/hd_art.c').read_text()
start = s.index('static int clubhouse_frame_ready(')
end = s.index('\nconst uint8_t *hd_art_cut_mask', start)
code = r'''
#include <assert.h>
#include <stdint.h>
#include <stdlib.h>
#include <stdio.h>
#include <string.h>
typedef int SDL_Renderer;
typedef struct {int file, view, hidden, shadow_file;} Entry;
typedef struct {Entry *e; int n,w,h; uint16_t *owner;} List;
typedef struct {int clubhouse; const char *norm;} ArtFile;
typedef int Key;
enum {S_NONE,S_QUEUED,S_READY,S_FAILED};
typedef struct {int state;} KeyState;
static KeyState states[8];
static int g_lock,depth,uploads,pumps,finish_after,on=1;
static double clock_ms;
static int g_on=1,g_premul,g_tick,g_cur_ok[2],g_enclosure_serial;
static List g_cur[2];
static ArtFile g_files[4]={{1,"base"},{1,"anim"},{0,"other"},{1,"base"}};
static uint8_t *g_drawable[2],*g_cut[2];
static void EnterCriticalSection(int *lock){assert(lock==&g_lock);depth++;}
static void LeaveCriticalSection(int *lock){assert(lock==&g_lock && depth==1);depth--;}
static Key entry_key(const Entry *e,int shadow){return e->file*2+shadow;}
static KeyState *ks_find(Key key,int make){(void)make;return key>=0&&key<8?&states[key]:NULL;}
static void *tex_of(const Entry *e,int shadow){return states[entry_key(e,shadow)].state==S_READY?(void *)1:NULL;}
static int clubhouse_slot(const char *name){return !strcmp(name,"anim")?1:0;}
static int upload_done(SDL_Renderer *r){
 (void)r;assert(!depth);uploads++;
 if(uploads==finish_after){for(int i=0;i<8;i++)if(states[i].state==S_QUEUED)states[i].state=S_READY;return 1;}
 return 0;
}
static int mods_get_int(const char *key,int fallback){assert(!strcmp(key,"fixes.clubhouse_loading"));(void)fallback;return on;}
static double host_now_ms(void){return clock_ms;}
static void Sleep(int ms){assert(ms==1 && !depth);clock_ms+=100;pumps++;}
#define SDL_BLENDFACTOR_ONE 1
#define SDL_BLENDFACTOR_ONE_MINUS_SRC_ALPHA 2
#define SDL_BLENDOPERATION_ADD 3
static int SDL_ComposeCustomBlendMode(int a,int b,int c,int d,int e,int f){return a+b+c+d+e+f;}
''' + s[start:end] + r'''
static Entry entries[]={{0,0,0,-1},{1,0,0,2},{2,0,0,-1},{3,1,1,-1}};
static uint16_t owner[]={0,1,2,3};
static void reset(void){
 memset(states,0,sizeof states);for(int i=0;i<8;i++)states[i].state=S_READY;
 g_cur[0]=(List){entries,4,2,2,owner};g_cur_ok[0]=1;g_cur_ok[1]=0;
 g_cut[0]=realloc(g_cut[0],4);uploads=pumps=depth=0;clock_ms=0;finish_after=4;on=g_on=1;
 entries[0].hidden=entries[1].hidden=0;entries[3].hidden=1;
}
int main(void){
 _set_abort_behavior(0, _WRITE_ABORT_MSG | _CALL_REPORTFAULT);
 reset();states[0].state=states[3].state=S_QUEUED;
 assert(hd_art_prepare(NULL,1));assert(uploads==4 && pumps==3 && !clubhouse_loading());
 assert(g_drawable[0][1] && g_drawable[0][2] && g_cut[0][1] && g_cut[0][2]);
 reset();states[2].state=S_QUEUED;on=0;
 hd_art_prepare(NULL,1);assert(!pumps && clubhouse_loading() && !g_drawable[0][1] && !g_drawable[0][2]);
 reset();states[2].state=S_FAILED;hd_art_prepare(NULL,1);
 assert(!pumps && !g_drawable[0][1] && !g_drawable[0][2]);
 reset();states[2].state=S_QUEUED;finish_after=0;hd_art_prepare(NULL,1);
 assert(pumps==30 && clock_ms==3000 && !g_drawable[0][1] && !g_drawable[0][2]);
 reset();states[6].state=S_QUEUED;hd_art_prepare(NULL,1);assert(!pumps); // hidden
 reset();states[4].state=S_QUEUED;hd_art_prepare(NULL,1);assert(!pumps); // ordinary art
 reset();g_cur_ok[0]=0;states[2].state=S_QUEUED;hd_art_prepare(NULL,1);assert(!pumps);
 reset();g_on=0;states[2].state=S_QUEUED;assert(!hd_art_prepare(NULL,1) && !uploads && !pumps);
 reset();states[0].state=S_QUEUED;hd_art_prepare(NULL,0);assert(!pumps); // later upload stays asynchronous
 puts("PASS clubhouse loading: production prepare, companion shadow, lock-free completion, original switch, failed/stalled/hidden/ordinary art and disabled presenter");
 return 0;
}
'''
source = out / 'test.c'
source.write_text(code)
exe = out / 'test.exe'
compiler = sys.argv[1] if len(sys.argv) > 1 else 'F:/dev/tools_ext/llvm/bin/clang-cl.exe'
subprocess.run([compiler, '--target=i686-pc-windows-msvc', '/nologo', '/W3', '/TC', str(source), '/Fo:'+str(out/'test.obj'), '/Fe:'+str(exe)], check=True)
subprocess.run([str(exe)], check=True, timeout=15)

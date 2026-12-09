"""Actual terrain handover with controlled SDL create/upload failures."""
import argparse
import re
import subprocess
from pathlib import Path
from pr_art_recovery import BASE

ROOT = Path(__file__).resolve().parents[2]
STUBS = r'''
#define SDL_PIXELFORMAT_ABGR8888 1
typedef int32_t LONG;
typedef int CRITICAL_SECTION;
typedef int SDL_BlendMode;
typedef struct {float dummy;} SDL_Vertex;
static int g_tlock,water_calls,cache_fix=1;
static void EnterCriticalSection(int*p){(void)p;locks++;}
static void LeaveCriticalSection(int*p){(void)p;locks--;}
static int mods_get_int(const char*k,int fallback){(void)k;(void)fallback;return cache_fix;}
static void water_take_texture(uint32_t serial,int w,int h,const uint8_t*rgba){(void)serial;(void)w;(void)h;CHECK(rgba[0]==23);water_calls++;}
'''
LEGACY_GROW = '#define GROW(p,cap,n,sz) do{if((n)>(cap)){(cap)=(n)+(n)/2;(p)=realloc((p),(size_t)(cap)*(sz));}}while(0)\n'
GROW_STUBS = '#include <limits.h>\nstatic LONG InterlockedIncrement(volatile LONG*p){return ++*p;}\n'
TEST = r'''
static NewTex pending_tex;
static float vertices[8],world[3];
#ifdef TERRAIN_LIGHTING_NORMALS
static float normals[3];
#endif
static int32_t batches[5];
#ifdef TERRAIN_RELIEF_MATERIALS
static uint8_t materials[1]={1};
#endif
static void send(uint32_t serial,long frame){
 pending_tex.serial=serial;pending_tex.w=pending_tex.h=1;pending_tex.water=1;
 pending_tex.rgba=malloc(4);pending_tex.rgba[0]=23;
 g_pending.tex=&pending_tex;g_pending.ntex=1;g_pending.serial++;g_pending.frame=frame;
 g_pending.verts=vertices;g_pending.nverts=1;g_pending.world=world;g_pending.batches=batches;g_pending.nbatches=1;
#ifdef TERRAIN_LIGHTING_NORMALS
 g_pending.normals=normals;
#endif
#ifdef TERRAIN_RELIEF_MATERIALS
 g_pending.materials=materials;g_pending.height_pixels=1;
#endif
}
int main(void){SDL_Renderer renderer={0};
 send(7,1);take(&renderer,1);SDL_Texture*first=find_tex(7);CHECK(first&&!first->dead&&R.ntex==1);
#ifdef TERRAIN_RECOVERY_BACKING
 CHECK(R.tex[0].rgba&&R.tex[0].rgba[0]==23&&R.tex[0].w==1&&R.tex[0].h==1);
#endif
 send(7,1);take(&renderer,1);CHECK(R.ntex==1);CHECK(first->dead&&find_tex(7)&&!find_tex(7)->dead);
 SDL_Texture*good=find_tex(7);create_fail=1;send(7,1);take(&renderer,1);CHECK(find_tex(7)==good&&!good->dead&&R.ntex==1);create_fail=0;
 upload_fail=1;send(7,1);take(&renderer,1);CHECK(find_tex(7)==good&&!good->dead&&R.ntex==1);upload_fail=0;
 send(8,1);take(&renderer,1);CHECK(R.ntex==2&&find_tex(8));
 LONG before=R.serial;send(7,5);take(&renderer,1);CHECK(R.serial==before&&g_pending.ntex==1);take(&renderer,5);CHECK(R.ntex==2&&g_pending.ntex==0);
 int calls=creates;take(&renderer,5);CHECK(creates==calls);
 CHECK(water_calls==6);CHECK(!locks);
 cache_fix=0;send(7,1);take(&renderer,1);CHECK(R.ntex==3);CHECK(find_tex(7)==R.tex[2].tex);
#ifdef TERRAIN_RECOVERY_BACKING
 hdt_device_reset();CHECK(R.ntex==3&&!find_tex(7)&&!find_tex(8));
 CHECK(R.tex[0].rgba[0]==23&&R.tex[1].rgba[0]==23&&R.tex[2].rgba[0]==23);
#endif
#ifdef TERRAIN_GROW_CHECKED
 {float*pp=NULL;int cc=0;CHECK(!GROW(pp,cc,(long long)INT_MAX,sizeof(float))&&!pp&&!cc);   // failure leaves the buffer as it was
  CHECK(GROW(pp,cc,4,sizeof(float))&&pp&&cc>=4);free(pp);}
#endif
 cache_fix=1;create_fail=1;send(9,1);take(&renderer,1);create_fail=0;
 CHECK(R.ntex==4&&!find_tex(9)&&R.tex[3].serial==9&&R.tex[3].rgba&&R.tex[3].rgba[0]==23);   // failed new upload kept for retry
 printf("terrain cache: %d checks, %d failures\n",checks,failures);return failures?1:0;
}
'''

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('compiler')
    ap.add_argument('--baseline')
    args = ap.parse_args()
    source = subprocess.check_output(['git','show',args.baseline+':port/src/port/hd_terrain_native.c'],cwd=ROOT,text=True) if args.baseline else (ROOT/'port/src/port/hd_terrain_native.c').read_text()
    scene = re.search(r'^typedef struct \{ uint32_t serial; int w, h;.*?^\} Scene;',source,re.M|re.S)[0]
    render = re.search(r'^typedef struct \{ uint32_t serial; SDL_Texture \*tex;[^\n]*\} TexEntry;.*?^\} R = .*?;',source,re.M|re.S)[0]
    functions = '\n'.join(re.search(r'^static [^\n]*\b'+name+r'\([^\n]*\) \{.*?^\}',source,re.M|re.S)[0] for name in ('find_tex','take'))
    out = ROOT/'build/pr-terrain-cache'/('baseline' if args.baseline else 'candidate')
    out.mkdir(parents=True,exist_ok=True)
    lighting = '#include "platform/terrain_lighting.h"\n'
    if 'void hdt_device_reset(' in source:
        lighting += '#define TERRAIN_RECOVERY_BACKING 1\n'
        functions += '\n'+re.search(r'^void hdt_device_reset\(void\) \{.*?^\}',source,re.M|re.S)[0]
    if 'float *normals;' in scene:
        lighting += '#define TERRAIN_LIGHTING_NORMALS 1\n'
    if 'uint8_t *materials;' in scene:
        lighting += '#define TERRAIN_RELIEF_MATERIALS 1\n'
    grow = LEGACY_GROW
    if 'static int grow_buf(' in source:
        lighting += '#define TERRAIN_GROW_CHECKED 1\n'
        grow = GROW_STUBS + re.search(r'^static int grow_buf\(.*?^\}\n#define GROW\([^\n]*', source, re.M|re.S)[0] + '\n'
    fixture=out/'fixture.c';fixture.write_text(lighting+BASE+STUBS+grow+scene+'\nstatic Scene g_pending;\n'+render+functions+TEST)
    exe=out/'fixture.exe'
    subprocess.run([args.compiler,'--target=i686-pc-windows-msvc','/nologo','/TC','/I'+str(ROOT/'port/src'),str(fixture),'/Fe:'+str(exe),'/Fo:'+str(out/'fixture.obj')],check=True,cwd=out)
    result=subprocess.run([str(exe)],capture_output=True,text=True)
    print(result.stdout.strip())
    if args.baseline:
        if result.returncode==0 or 'FAIL ' not in result.stdout:raise RuntimeError('Baseline did not detect cache defect')
    elif result.returncode:raise RuntimeError('Candidate failed terrain cache checks')

if __name__=='__main__':main()

"""Verify the actual pending-water queue stays bounded while water is original."""
from pathlib import Path
import subprocess,os
R=Path(__file__).resolve().parents[2];O=R/'build/water-pending-unit';O.mkdir(parents=True,exist_ok=True)
s=(R/'port/src/port/water_native.c').read_text();a=s.index('void water_take_texture(');b=s.index('\nstatic WTex *find_wtex',a);fn=s[a:b]
fixture=r'''
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <assert.h>
#include <windows.h>
typedef struct {uint32_t serial;int w,h;uint8_t *rgba;} Pend;
static struct {Pend *pend;int npend,cap_pend;} W;
static size_t live;static int fail_malloc,fail_realloc;
static void *allocate(size_t n){if(fail_malloc)return NULL;size_t *p=malloc(sizeof(size_t)+n);assert(p);*p=n;live+=n;return p+1;}
static void deallocate(void *q){if(q){size_t *p=(size_t*)q-1;live-=*p;free(p);}}
static void *resize(void *q,size_t n){if(fail_realloc)return NULL;if(!q)return allocate(n);size_t *old=(size_t*)q-1;size_t before=*old;size_t *p=realloc(old,sizeof(size_t)+n);assert(p);*p=n;live=live-before+n;return p+1;}
#define malloc allocate
#define realloc resize
#define free deallocate
/* PRODUCTION */
#undef malloc
#undef realloc
#undef free
int main(void){
 SetErrorMode(SEM_FAILCRITICALERRORS|SEM_NOGPFAULTERRORBOX);_set_abort_behavior(0,_WRITE_ABORT_MSG|_CALL_REPORTFAULT);
 uint8_t px[64];memset(px,1,sizeof px);water_take_texture(7,4,4,px);assert(W.npend==1&&W.pend[0].rgba[0]==1);
 size_t initial=live;
 for(int i=0;i<20000;i++){px[0]=(uint8_t)i;water_take_texture(7,4,4,px);assert(W.npend==1&&live==initial&&W.pend[0].rgba[0]==px[0]);}
 px[0]=51;water_take_texture(8,4,4,px);assert(W.npend==2&&W.pend[1].serial==8&&W.pend[1].rgba[0]==51);
 px[0]=99;assert(W.pend[1].rgba[0]==51);
 uint8_t *keep=W.pend[0].rgba;size_t before=live;fail_malloc=1;water_take_texture(7,4,4,px);water_take_texture(9,4,4,px);fail_malloc=0;assert(W.npend==2&&W.pend[0].rgba==keep&&live==before);
 fail_realloc=1;W.cap_pend=W.npend;water_take_texture(9,4,4,px);fail_realloc=0;assert(W.npend==2&&live==before);
 for(int i=0;i<W.npend;i++)deallocate(W.pend[i].rgba);deallocate(W.pend);memset(&W,0,sizeof W);assert(live==0);
 fail_realloc=1;water_take_texture(1,4,4,px);assert(W.npend==0&&live==0);fail_realloc=0;
 water_take_texture(1,0,4,px);water_take_texture(1,4,4,NULL);assert(live==0);
 puts("PASS water pending: 20000 repeat submissions bounded, latest pixels, distinct textures, owned copies and allocation-failure preservation");
}
'''
def run(name,production):
 p=O/(name+'.c');p.write_text(fixture.replace('/* PRODUCTION */',production));exe=O/(name+'.exe');compiler=Path(os.environ.get('TOOLS_EXT','F:/dev/tools_ext'))/'llvm/bin/clang-cl.exe'
 subprocess.run([str(compiler),'--target=i686-pc-windows-msvc','/nologo','/O2',str(p),'/Fe'+str(exe),'/Fo'+str(O/(name+'.obj'))],check=True,capture_output=True)
 r=subprocess.run([str(exe)],capture_output=True,text=True,timeout=30);(O/(name+'.log')).write_text(r.stdout+r.stderr);return r
r=run('coalesced',fn);assert r.returncode==0,r.stderr;print(r.stdout.strip())
old='''void water_take_texture(uint32_t serial,int w,int h,const uint8_t *rgba){
 if(w<=0||h<=0||!rgba)return;
 if(W.npend==W.cap_pend)W.pend=realloc(W.pend,(W.cap_pend=W.cap_pend?W.cap_pend*2:64)*sizeof(Pend));
 Pend *p=&W.pend[W.npend++];p->serial=serial;p->w=w;p->h=h;p->rgba=malloc((size_t)w*h*4);memcpy(p->rgba,rgba,(size_t)w*h*4);
}'''
r=run('append-only-negative',old);assert r.returncode!=0,'Unchanged bounded-queue assertions must reject append-only recovery uploads'
print('PASS unchanged assertions reject duplicate pending uploads')

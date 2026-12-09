"""Compile each actual UI-art upload function with controlled SDL failures.

No game, window or audio. --baseline reads the pre-integration functions from
Git and requires the same preservation assertions to fail.
"""
import argparse
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FILES = ['dialogs_frosted.c', 'frontend_frosted.c', 'golfers_frosted.c',
         'hud_frosted.c', 'reports_frosted.c']
BASE = r'''
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
typedef uint32_t Uint32;
typedef struct { int id, dead; } SDL_Texture;
typedef struct { int unused; } SDL_Renderer;
#define SDL_PIXELFORMAT_ARGB8888 1
#define SDL_TEXTUREACCESS_STATIC 1
#define SDL_BLENDMODE_BLEND 1
#define SDL_ScaleModeLinear 1
#define SDL_TICKS_PASSED(a,b) ((int32_t)((a)-(b)) >= 0)
static Uint32 tick = 100;
static int create_fail, upload_fail, creates, destroys, locks;
static SDL_Texture textures[32];
static Uint32 SDL_GetTicks(void) { return tick; }
static SDL_Texture *SDL_CreateTexture(SDL_Renderer*r,int f,int a,int w,int h) {
  (void)r;(void)f;(void)a;(void)w;(void)h;
  creates++;
  if(create_fail) return NULL;
  SDL_Texture*t=&textures[creates]; t->id=creates; return t;
}
static int SDL_UpdateTexture(SDL_Texture*t,void*r,const void*p,int pitch) {
  (void)t;(void)r;(void)p;(void)pitch; return upload_fail ? -1 : 0;
}
static void SDL_DestroyTexture(SDL_Texture*t) { t->dead=1; destroys++; }
static void SDL_SetTextureBlendMode(SDL_Texture*t,int m) {(void)t;(void)m;}
static void SDL_SetTextureScaleMode(SDL_Texture*t,int m) {(void)t;(void)m;}
static void lock(void) {locks++;}
static void unlock(void) {locks--;}
static struct {uint32_t*px;int w,h;uint32_t serial;} g_art[2];
static SDL_Texture*g_tex[2];
static uint32_t g_tex_serial[2];
static Uint32 g_tex_retry_at[2];
static int checks, failures;
#define CHECK(x) do {checks++;if(!(x)){failures++;printf("FAIL %d: %s\n",__LINE__,#x);}}while(0)
'''
TEST = r'''
int main(void) {
 uint32_t pixel=0xFFFFFFFF; SDL_Renderer r={0};
 g_art[0].px=&pixel;g_art[0].w=g_art[0].h=1;g_art[0].serial=1;
 update_art(&r); SDL_Texture*first=g_tex[0];
 CHECK(first && !first->dead && g_tex_serial[0]==1);
 g_art[0].serial=2;create_fail=1;update_art(&r);
 CHECK(g_tex[0]==first && !first->dead && g_tex_serial[0]==1);
 int calls=creates;update_art(&r); CHECK(creates==calls);
 tick+=1001;create_fail=0;upload_fail=1;update_art(&r);
 CHECK(g_tex[0]==first && !first->dead && g_tex_serial[0]==1);
 CHECK(destroys==1);
 calls=creates;update_art(&r);CHECK(creates==calls);
 tick+=1001;upload_fail=0;update_art(&r);
 CHECK(g_tex[0] && g_tex[0]!=first && first->dead && g_tex_serial[0]==2);
 SDL_Texture*next=g_tex[0];g_art[0].serial=3;g_art[0].px=NULL;update_art(&r);
 CHECK(!g_tex[0] && next && next->dead && g_tex_serial[0]==3);
 CHECK(locks==0);
 printf("art recovery: %d checks, %d failures\n",checks,failures);
 return failures ? 1 : 0;
}
'''

def extract(source):
    match = re.search(r'^static void update_art\(SDL_Renderer \*r\) \{.*?^\}', source, re.M | re.S)
    if not match:
        raise ValueError('Actual update_art function missing')
    body = match[0]
    maximum = re.search(r'i < ([A-Z_]+)', body)[1]
    return '#define ' + maximum + ' 2\n' + body + '\n'

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('compiler')
    ap.add_argument('--baseline')
    args = ap.parse_args()
    out = ROOT / 'build/pr-art-recovery' / ('baseline' if args.baseline else 'candidate')
    out.mkdir(parents=True, exist_ok=True)
    total = 0
    for name in FILES:
        path = 'port/src/port/' + name
        source = subprocess.check_output(['git', 'show', args.baseline + ':' + path], cwd=ROOT, text=True) if args.baseline else (ROOT / path).read_text()
        fixture = out / (name + '.c')
        fixture.write_text(BASE + extract(source) + TEST)
        exe = out / (name + '.exe')
        subprocess.run([args.compiler, '--target=i686-pc-windows-msvc', '/nologo', '/TC', str(fixture), '/Fe:' + str(exe), '/Fo:' + str(out / (name + '.obj'))], check=True, cwd=out)
        result = subprocess.run([str(exe)], capture_output=True, text=True)
        print(name + ': ' + result.stdout.strip())
        if args.baseline:
            if result.returncode == 0 or 'FAIL ' not in result.stdout:
                raise RuntimeError('Baseline failed to detect the upload-preservation defect')
        elif result.returncode:
            raise RuntimeError('Candidate art recovery failed')
        total += 9
    print(('Baseline defects detected' if args.baseline else 'PASS') + f': {total} assertions across five actual upload functions')

if __name__ == '__main__':
    main()

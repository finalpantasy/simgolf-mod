"""Real software SDL/font and PNG code with controlled allocation/upload faults."""
import argparse
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FIXTURE = r'''
#define SDL_MAIN_HANDLED
#include <SDL.h>
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <string.h>
static int alloc_fail,create_fail,upload_fail,realloc_call;
static Uint32 ticks;
static void*test_malloc(size_t n){if(alloc_fail==1&&n==2048u*2048u)return NULL;return malloc(n);}
static void*test_realloc(void*p,size_t n){realloc_call++;if(alloc_fail==2&&realloc_call==1)return NULL;if(alloc_fail==3&&realloc_call==2)return NULL;return realloc(p,n);}
static SDL_Texture*test_create(SDL_Renderer*r,Uint32 f,int a,int w,int h){return create_fail?NULL:SDL_CreateTexture(r,f,a,w,h);}
static int test_upload(SDL_Texture*t,const SDL_Rect*r,const void*p,int pitch){return upload_fail?-1:SDL_UpdateTexture(t,r,p,pitch);}
static Uint32 test_ticks(void){return ticks;}
#define malloc test_malloc
#define realloc test_realloc
#define SDL_CreateTexture test_create
#define SDL_UpdateTexture test_upload
#define SDL_GetTicks test_ticks
#include "port/src/port/ui/ui_text.c"
#undef malloc
#undef realloc
#undef SDL_CreateTexture
#undef SDL_UpdateTexture
#undef SDL_GetTicks
#include "port/src/port/ui/ui_png.c"
static int checks,failures;
#define CHECK(x) do{checks++;if(!(x)){failures++;printf("FAIL %d %s\n",__LINE__,#x);}}while(0)
int main(int argc,char**argv){
 if(argc!=2)return 3;
 CHECK(SDL_Init(0)==0);
 SDL_Surface*surface=SDL_CreateRGBSurfaceWithFormat(0,640,480,32,SDL_PIXELFORMAT_ARGB8888);
 SDL_Renderer*renderer=SDL_CreateSoftwareRenderer(surface);CHECK(renderer!=NULL);
 UiText*t=calloc(1,sizeof *t);CHECK(t!=NULL);UiColor white={255,255,255,255};
 alloc_fail=1;CHECK(uit_init(t,renderer,argv[1],1)==5);CHECK(!t->alpha);CHECK(uit_measure(t,400,24,"Hello",0)>0);uit_free(t);alloc_fail=0;
 create_fail=1;CHECK(uit_init(t,renderer,argv[1],1)==5);CHECK(!t->atlas);create_fail=0;ticks=1001;
 CHECK(uit_draw(t,5,30,400,24,"Hello",0,white)>5);CHECK(t->atlas!=NULL);uit_free(t);
 CHECK(uit_init(t,renderer,argv[1],1)==5);
 upload_fail=1;uit_draw(t,5,30,400,24,"Upload",0,white);CHECK(t->dirty);
 upload_fail=0;uit_draw(t,5,30,400,24,"Upload",0,white);CHECK(!t->dirty);uit_free(t);
 for(int fail=2;fail<=3;fail++){
  CHECK(uit_init(t,renderer,argv[1],1)==5);alloc_fail=fail;realloc_call=0;
  CHECK(uit_draw(t,5,30,400,24,"Allocation",0,white)==5);CHECK(t->cap==0);
  alloc_fail=0;CHECK(uit_draw(t,5,30,400,24,"Allocation",0,white)>5);CHECK(t->cap>0);uit_free(t);
 }
 uint32_t px[4]={0xFFFF0000u,0xFF00FF00u,0xFF0000FFu,0xFFFFFFFFu};
 CHECK(!ui_png_write("bad.png",px,0,2,2));CHECK(!ui_png_write("bad.png",px,2,2,1));
 CHECK(!ui_png_write("bad.png",NULL,2,2,2));CHECK(!ui_png_write("bad.png",px,0x7FFFFFFF,2,0x7FFFFFFF));
 CHECK(ui_png_write("pixels.png",px,2,2,2));
 free(t);SDL_DestroyRenderer(renderer);SDL_FreeSurface(surface);SDL_Quit();
 printf("UI memory: %d checks, %d failures\n",checks,failures);return failures?1:0;
}
'''

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('compiler')
    ap.add_argument('--sdl', default='F:/dev/tools_ext/SDL2-2.32.10')
    args = ap.parse_args()
    sdl = Path(args.sdl)
    out = ROOT / 'build/pr-ui-memory'
    out.mkdir(parents=True, exist_ok=True)
    fixture = out / 'fixture.c'
    fixture.write_text(FIXTURE)
    exe = out / 'fixture.exe'
    subprocess.run([args.compiler, '--target=i686-pc-windows-msvc', '/nologo', '/TC', '/D_CRT_SECURE_NO_WARNINGS', '/I' + str(ROOT), '/I' + str(ROOT/'port/src'), '/I' + str(ROOT/'port/third_party/stb'), '/I' + str(sdl/'include'), str(fixture), '/Fe:' + str(exe), '/Fo:' + str(out/'fixture.obj'), '/link', str(sdl/'lib/x86/SDL2.lib')], check=True, cwd=out)
    shutil.copy2(sdl/'lib/x86/SDL2.dll',out/'SDL2.dll')
    subprocess.run([str(exe),str(ROOT/'data/fonts/plus-jakarta-sans')],check=True,cwd=out)
    from PIL import Image
    with Image.open(out/'pixels.png') as image:
        if image.size != (2,2) or list(image.convert('RGB').getdata()) != [(255,0,0),(0,255,0),(0,0,255),(255,255,255)]:
            raise RuntimeError('PNG decoded pixels do not match the source')
    print('PASS: independently decoded PNG dimensions and all four RGB pixels')

if __name__=='__main__':main()

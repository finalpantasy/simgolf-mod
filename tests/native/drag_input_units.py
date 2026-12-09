"""Exercise the production gesture state machine without a game window."""
import pathlib, subprocess, sys

root = pathlib.Path(__file__).resolve().parents[2]
out = root / 'build/drag-input-units'
out.mkdir(parents=True, exist_ok=True)
source = r'''
#define SDL_MAIN_HANDLED
#include <windows.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include "port/golf/place_drag.h"
int g_map_w=50,g_map_h=50,win_screen_w=1280,win_screen_h=720;
static int active=1,enabled_value=1,batch=1,blocked,joined;
int mods_get_int(const char *key,int fallback) {
 if(!strcmp(key,"terrain.joined_pot_bunkers"))return joined;
 if(!strcmp(key,"ui.drag_tiles_per_frame"))return batch;
 return !strcmp(key,"ui.drag_placement")?enabled_value:fallback;
}
int camera_input_active(void) { return active; }
int camera_input_event(SDL_Event *e) { (void)e;return 0; }
int hud_on(void) { return 1; }
int hudf_blocks_course_point(int x,int y) { (void)x;(void)y;return blocked; }
int *FUN_00430020(int sx,int sy,int *x,int *y,int unused) {
 (void)unused;*x=(sx-400)/10;*y=(sy-240)/10;return NULL;
}
unsigned FUN_0042fb90(int x,int y,int *sx,int *sy,int unused) {
 (void)x;(void)y;(void)sx;(void)sy;(void)unused;return 0;
}
unsigned FUN_00406c30(int cost) { (void)cost;return 1; }
uint16_t *hd_ui_back_bits(int *pitch,int *w,int *h) { (void)pitch;(void)w;(void)h;return NULL; }
'''
source += '#include "'+str(root/'port/src/port/golf/place_drag.c').replace('\\','/')+'"\n'
source += r'''
#define CHECK(c) do { checks++;if(!(c)){printf("FAIL line %d: %s\n",__LINE__,#c);return 1;} }while(0)
static int event(int type,int x,int y,int detail) {
 SDL_Event e;memset(&e,0,sizeof e);e.type=type;
 if(type==SDL_WINDOWEVENT)e.window.event=(Uint8)detail;
 else if(type==SDL_KEYDOWN)e.key.keysym.sym=detail;
 else { e.button.x=x;e.button.y=y;e.button.button=SDL_BUTTON_LEFT; }
 int taken=place_drag_event(&e,0);
 return taken?taken:place_drag_event(&e,1);
}
static void begin(void) {
 event(SDL_MOUSEBUTTONDOWN,450,290,0);event(SDL_MOUSEMOTION,470,310,0);
}
static int release(void) { return event(SDL_MOUSEBUTTONUP,470,310,0); }
int main(void) {
 if(!VirtualAlloc((void *)0x400000,0x500000,MEM_COMMIT|MEM_RESERVE,PAGE_READWRITE))return 2;
 int checks=0;
 G(0x4c2848)=2;G(0x4c2854)=-1;G(0x56a514)=0;G(0x4c2844)=4;
 // A load/generation reset during capture must not leak the old release.
 begin();place_drag_reset();CHECK(release()==1);CHECK(place_drag_next()==0);
 // Real HUD hit regions, including open history/trays, own their pixels.
 blocked=1;CHECK(!event(SDL_MOUSEBUTTONDOWN,450,290,0));CHECK(!place_drag_next());
 blocked=0;begin();blocked=1;CHECK(release()==1);CHECK(!place_drag_next());blocked=0;
 // Focus/window leave cancel capture, and the next ordinary gesture works.
 int losses[]={SDL_WINDOWEVENT_FOCUS_LOST,SDL_WINDOWEVENT_LEAVE};
 for(int i=0;i<2;i++) {
  begin();event(SDL_WINDOWEVENT,0,0,losses[i]);CHECK(release()==1);CHECK(!place_drag_next());
  begin();CHECK(release()==1);CHECK(place_drag_next());
  event(SDL_KEYDOWN,0,0,SDLK_ESCAPE);place_drag_frame();CHECK(!place_drag_next());
 }
 // A tool/view change cancels without an ordinary click on release.
 for(int i=0;i<3;i++) {
  begin();int addr=i==0?0x4c2848:i==1?0x5685f4:0x4c2ba0;
  G(addr)++;CHECK(release()==1);CHECK(!place_drag_next());G(addr)--;
 }
 // Cancelling a partially drained queue retains no hidden future input.
 begin();CHECK(release()==1);CHECK(place_drag_next());CHECK(!place_drag_next());
 event(SDL_KEYDOWN,0,0,SDLK_ESCAPE);place_drag_frame();CHECK(!place_drag_next());
 // A new press must be captured while the previous queue is draining.
 begin();CHECK(release()==1);CHECK(place_drag_next());place_drag_frame();
 CHECK(event(SDL_MOUSEBUTTONDOWN,500,340,0)==1);CHECK(!place_drag_next());
 CHECK(event(SDL_MOUSEBUTTONUP,500,340,0)==1);CHECK(place_drag_next());
 int x=-1,y=-1;place_drag_pick(&x,&y);CHECK(x==10&&y==10);
 place_drag_frame();CHECK(!place_drag_next());
 // Pot dragging requires both switches; changing either cancels a gesture.
 G(0x4c2848)=9;joined=0;CHECK(!event(SDL_MOUSEBUTTONDOWN,450,290,0));
 joined=1;enabled_value=0;CHECK(!event(SDL_MOUSEBUTTONDOWN,450,290,0));
 enabled_value=1;begin();CHECK(release()==1);CHECK(place_drag_next());
 place_drag_reset();begin();joined=0;CHECK(release()==1);CHECK(!place_drag_next());
 joined=1;begin();CHECK(release()==1);joined=0;place_drag_frame();CHECK(!place_drag_next());
 printf("PASS drag input: %d production checks, reset/release, focus, view/tool changes, partial cancellation, rapid gestures and pot switches\n",checks);
 return 0;
}
'''
p = out/'test.c'
p.write_text(source)
compiler = sys.argv[1] if len(sys.argv)>1 else 'F:/dev/tools_ext/llvm/bin/clang-cl.exe'
exe = out/'test.exe'
subprocess.run([compiler,'/nologo','/W4','/WX','/TC','/D_CRT_SECURE_NO_WARNINGS','/I'+str(root/'port/src'),
               '/I'+str(root/'port/src/compat/msvc'),'/IF:/dev/tools_ext/SDL2-2.32.10/include',
               str(p),'/Fo:'+str(out/'test.obj'),'/Fe:'+str(exe),'/link','kernel32.lib'],
               cwd=out,check=True)
result = subprocess.run([str(exe)],capture_output=True,text=True,creationflags=0x08000000)
print(result.stdout,end='')
(out/'result.txt').write_text(result.stdout+result.stderr)
sys.exit(result.returncode)

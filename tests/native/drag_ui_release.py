"""Run the real early input dispatch against the shared UI router."""
import pathlib,re,subprocess,sys
root=pathlib.Path(__file__).resolve().parents[2]
out=root/'build/drag-ui-release';out.mkdir(parents=True,exist_ok=True)
s=(root/'port/src/port/win32.c').read_text()
# Native and browser polling now occupy separate preprocessor branches. Extract
# the same production dispatch body after the complete loop header, preserving
# every behavioral assertion and the missing-release mutation below.
pump=s.index('static void pump_sdl(void) {')
loop=s.index('  while (',pump)
start=s.index(') {',loop)+3
prefix=s[start:s.index('    switch (e.type) {',start)]
source=r'''
#define SDL_MAIN_HANDLED
#include <SDL.h>
#include <stdio.h>
#include <string.h>
#include "port/ui/ui_hit.h"
static UiRouter router[2];
static UiInteract interact[2];
static int capture=0,capture_on=1,ui_events,checks;
int dbg_overlay_event(SDL_Event *e) { (void)e;return 0; }
int keymap_event(SDL_Event *e) { (void)e;return 0; }
int camera_input_event(SDL_Event *e) { (void)e;return 0; }
int place_drag_event(SDL_Event *e,int allow_start) {
 if(e->type==SDL_MOUSEBUTTONUP&&capture){capture=0;return 1;}
 if(allow_start&&capture_on&&e->type==SDL_MOUSEBUTTONDOWN){capture=1;return 1;}
 if(e->type==SDL_KEYDOWN&&capture)return 1;
 return 0;
}
int hd_ui_event(SDL_Event *e) {
 if(e->type!=SDL_MOUSEBUTTONDOWN&&e->type!=SDL_MOUSEBUTTONUP)return 0;
 UiEvent u={0};u.kind=e->type==SDL_MOUSEBUTTONDOWN?UI_EV_DOWN:UI_EV_UP;
 u.x=(float)e->button.x;u.y=(float)e->button.y;u.button=e->button.button;
 for(int i=1;i>=0;i--) {
  int to=ui_route(&router[i],&u);
  if(to&UI_ROUTE_UI){ui_events++;ui_interact_frame(&interact[i],&router[i].published,&u,1,0);}
  if(!(to&UI_ROUTE_GAME))return 1;
 }
 return 0;
}
static int dispatch(SDL_Event e) {
 do {
'''+prefix+r'''
 return 1;
 }while(0);
 return 0;
}
static void mouse(int type,int x,int y) {
 SDL_Event e;memset(&e,0,sizeof e);e.type=type;
 e.button.windowID=1;e.button.button=SDL_BUTTON_LEFT;e.button.x=x;e.button.y=y;dispatch(e);
}
#define CHECK(c) do{checks++;if(!(c)){printf("FAIL line %d: %s\n",__LINE__,#c);return 1;}}while(0)
int main(void) {
 for(int enabled=0;enabled<2;enabled++)for(int target=0;target<2;target++)for(int release_on_ui=0;release_on_ui<2;release_on_ui++) {
  for(int i=0;i<2;i++) {
   ui_router_init(&router[i]);ui_interact_init(&interact[i]);
   ui_hits_add(&router[i].published,ui_rect(100.0f+i*200.0f,100,100,100),0,42,UI_HIT_BLOCK|UI_HIT_INTERACT);
  }
  capture_on=enabled;capture=ui_events=0;
  mouse(SDL_MOUSEBUTTONDOWN,700,350);
  mouse(SDL_MOUSEBUTTONUP,release_on_ui?150+target*200:700,release_on_ui?150:350);
  CHECK(!router[0].game_buttons&&!router[1].game_buttons);
  CHECK(!ui_events); // A world release over a control must not click it.
  mouse(SDL_MOUSEBUTTONDOWN,150+target*200,150);
  mouse(SDL_MOUSEBUTTONUP,150+target*200,150);
  CHECK(ui_events==2);CHECK(ui_interact_clicked(&interact[target],42));
 }
 printf("PASS UI release: %d production dispatch/router checks, drag on/off, two UI layers, course/control release and first-click activation\n",checks);
 return 0;
}
'''
compiler=sys.argv[1] if len(sys.argv)>1 else 'F:/dev/tools_ext/llvm/bin/clang-cl.exe'
variants=[('production',source)]
fixed='''if (place_drag_event(&e, 0)) {
      // The native UI saw the course press. Finish its button ownership even
      // when placement consumes the release, so the next UI click is fresh.
      if (e.type == SDL_MOUSEBUTTONUP) (void)hd_ui_event(&e);
      continue;
    }'''
if fixed in source:
    variants.append(('missing-release-mutant',source.replace(fixed,'if (place_drag_event(&e, 0)) continue;')))
for name,code in variants:
    p=out/(name+'.c');p.write_text(code);exe=out/(name+'.exe')
    subprocess.run([compiler,'/nologo','/W4','/WX','/TC','/I'+str(root/'port/src'),
        '/IF:/dev/tools_ext/SDL2-2.32.10/include',str(p),
        str(root/'port/src/port/ui/ui_hit.c'),str(root/'port/src/port/ui/ui_layout.c'),
        '/Fo'+str(out)+'/', '/Fe:'+str(exe)],cwd=out,check=True)
    result=subprocess.run([str(exe)],capture_output=True,text=True,creationflags=0x08000000)
    (out/(name+'-result.txt')).write_text(result.stdout+result.stderr)
    print(result.stdout,end='')
    if name=='production':
        if result.returncode:sys.exit(result.returncode)
    else:
        assert result.returncode!=0,'unchanged test must reject losing UI release notification'
        print('PASS: unchanged test rejects the missing-release mutation')

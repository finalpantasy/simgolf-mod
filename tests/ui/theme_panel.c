// Real theme presenter and routed clicks on a software surface, no window or audio.
#pragma clang diagnostic error "-Wimplicit-function-declaration"
#define SDL_MAIN_HANDLED
#include <SDL.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "port/ui/ui_frontend.h"
#include "port/ui/ui_png.h"

static int checks, failures, w, h;
static double now;
static SDL_Surface *surface;
static SDL_Renderer *renderer;
static UiCtx *ui;
static FeSnap snap;
static FeAction actions[8];
static int n_actions;
#define CHECK(x) do { checks++; if (!(x)) { failures++; printf("FAIL line %d: %s\n", __LINE__, #x); } } while (0)

static void frame(void) {
  now += 100;
  ui_frontend_background(renderer, ui_tokens(ui), w, h);
  ui_begin(ui, NULL, w, h, h / 1080.0f, NULL, now);
  n_actions = ui_frontend_draw(ui, &snap, NULL, actions, 8);
  ui_end(ui);
  SDL_RenderPresent(renderer);
}
static void click(UiRect r, int kind, int arg) {
  float x = r.x + r.w/2, y = r.y + r.h/2;
  UiEvent events[3] = {{UI_EV_MOVE,x,y}, {UI_EV_DOWN,x,y,1}, {UI_EV_UP,x,y,1}};
  int got=0;
  for(int i=0;i<3;i++) {
    ui_route_event(ui, &events[i]); frame();
    for(int a=0;a<n_actions;a++) {
      CHECK(actions[a].kind==kind && actions[a].arg==arg);got++;
    }
  }
  CHECK(got==1);
}
static void capture(const char *dir, const char *name) {
  char path[1024];snprintf(path,sizeof path,"%s/%s-%d.png",dir,name,h);
  CHECK(ui_png_write(path,(uint32_t*)surface->pixels,w,h,surface->pitch/4));
}
static int visible(UiRect r, UiRect view) {
  return r.y>=view.y && r.y+r.h<=view.y+view.h;
}
int main(int argc,char **argv) {
  if(argc!=3)return 3;
  CHECK(SDL_Init(0)==0);
  for(int size=0;size<2;size++) {
    w=size?3840:1920;h=size?2160:1080;
    surface=SDL_CreateRGBSurfaceWithFormat(0,w,h,32,SDL_PIXELFORMAT_ARGB8888);
    if(!surface)return 3;
    renderer=SDL_CreateSoftwareRenderer(surface);if(!renderer)return 3;
    UiTokens tokens;ui_tokens_default(&tokens);ui=ui_create(renderer,&tokens,argv[1]);if(!ui)return 3;
    memset(&snap,0,sizeof snap);snap.screen=FE_THEME;snap.theme.n=5;snap.theme.sel=0;
    const char *names[5]={"All In One","Firaxis","More Stories","Standard","The Sims"};
    const char *columns[5]={"Stories","Characters","Celebrities","Pro Golfers","Courses"};
    for(int i=0;i<5;i++) {
      snprintf(snap.theme.name[i],40,"%s",names[i]);snap.theme.mask[i]=31;
      snprintf(snap.theme.column[i],24,"%s",columns[i]);
    }
    frame();frame();
    const FeLayout *layout=ui_frontend_layout();
    CHECK(visible(layout->row[0],layout->theme_view));
    CHECK(visible(layout->row[4],layout->theme_view));
    CHECK(layout->ok.y>=0 && layout->ok.y+layout->ok.h<=h);
    capture(argv[2],"five-packs");
    click(layout->row[0],FE_A_ROW,0);click(ui_frontend_layout()->row[4],FE_A_ROW,4);
    click(ui_frontend_layout()->ok,FE_A_OK,0);
    snap.theme.n=FE_THEMES;
    for(int i=5;i<FE_THEMES;i++)snprintf(snap.theme.name[i],40,"Custom Pack %02d",i);
    frame();frame();layout=ui_frontend_layout();
    CHECK(layout->ok.y>=0 && layout->ok.y+layout->ok.h<=h);
    CHECK(!visible(layout->row[15],layout->theme_view));
    // Off-viewport rows cannot emit a selection, even if clicked at their old geometry.
    UiRect off=layout->row[15];float x=off.x+off.w/2,y=off.y+off.h/2;
    UiEvent events[3]={{UI_EV_MOVE,x,y},{UI_EV_DOWN,x,y,1},{UI_EV_UP,x,y,1}};
    for(int i=0;i<3;i++){ui_route_event(ui,&events[i]);frame();CHECK(n_actions==0);}
    layout=ui_frontend_layout();UiRect view=layout->theme_view;
    for(int i=0;i<16 && !visible(ui_frontend_layout()->row[15],view);i++) {
      UiEvent move={UI_EV_MOVE,view.x+view.w/2,view.y+view.h/2};
      UiEvent wheel={UI_EV_WHEEL,view.x+view.w/2,view.y+view.h/2,0,-1};
      ui_route_event(ui,&move);
      CHECK(ui_route_event(ui,&wheel)==UI_ROUTE_UI);frame();
    }
    CHECK(visible(ui_frontend_layout()->row[15],view));
    snap.theme.sel=15;frame();capture(argv[2],"sixteen-packs-scrolled");
    click(ui_frontend_layout()->row[15],FE_A_ROW,15);
    click(ui_frontend_layout()->ok,FE_A_OK,0);
    click(ui_frontend_layout()->back,FE_A_BACK,0);
    // A removed pack clamps the stored scroll offset back to the shorter list.
    snap.theme.n=5;snap.theme.sel=0;frame();
    CHECK(visible(ui_frontend_layout()->row[0],ui_frontend_layout()->theme_view));
    ui_destroy(ui);SDL_DestroyRenderer(renderer);SDL_FreeSurface(surface);
  }
  SDL_Quit();printf("theme panel: %d checks, %d failures\n",checks,failures);return failures?1:0;
}

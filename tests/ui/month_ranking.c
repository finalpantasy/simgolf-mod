// Real ranking presenter on a software surface, including long names and large totals.
#define SDL_MAIN_HANDLED
#include <SDL.h>
#include <math.h>
#include <stdio.h>
#include <string.h>
#include "port/reports_frosted.h"
#include "port/ui/ui_png.h"
static UiRect text_rects[RP_ITEMS];
static int nr;
static void record_text(UiCtx *c, UiRect r, int style, UiColor col, const char *s, float align) {
  if (nr < RP_ITEMS) text_rects[nr++] = r;
  ui_text_fit(c, r, style, col, s, align);
}
#define ui_text_fit record_text
#include "../../port/src/port/ui/ui_reports.c"
#undef ui_text_fit
int ui_pages_draw(UiCtx *c, const RpSnap *s, SDL_Texture *const *art, RpAction *a, int max) { return 0; }
static int checks, failures;
#define CHECK(x) do { checks++; if (!(x)) { failures++; printf("FAIL line %d: %s\n", __LINE__, #x); } } while (0)
static int frame(UiCtx *ui, SDL_Renderer *r, RpSnap *s, int w, int h) {
  RpAction a[8]; nr = 0;
  SDL_SetRenderDrawColor(r, 30, 50, 40, 255); SDL_RenderClear(r);
  ui_begin(ui, NULL, w, h, h / 1080.0f, NULL, 100);
  int n = ui_reports_draw(ui, s, NULL, a, 8);
  for (int i = 0; i < n; i++) CHECK(a[i].kind == RP_A_CLOSE);
  ui_end(ui); SDL_RenderPresent(r); return n;
}
int main(int argc, char **argv) {
  if (argc != 3) return 3;
  CHECK(SDL_Init(0) == 0);
  for (int size = 0; size < 3; size++) {
    int w = size == 0 ? 1280 : size == 1 ? 1920 : 3840;
    int h = size == 0 ? 720 : size == 1 ? 1080 : 2160;
    SDL_Surface *surf = SDL_CreateRGBSurfaceWithFormat(0,w,h,32,SDL_PIXELFORMAT_ARGB8888);
    if (!surf) return 3;
    SDL_Renderer *r = SDL_CreateSoftwareRenderer(surf); if (!r) return 3;
    UiTokens tokens; ui_tokens_default(&tokens);
    UiCtx *ui = ui_create(r, &tokens, argv[1]); if (!ui) return 3;
    RpSnap s; memset(&s,0,sizeof s); s.kind=RP_MONTH;
    for (int row = 0; row < 10; row++) {
      RpItem *name=&s.it[s.n++]; name->type=RP_IT_TEXT; name->y=50+14*row; name->align=RP_AL_LEFT;
      snprintf(name->s,sizeof name->s,"A very long original course name %d",row+1);
      for (int col = 0; col < 5; col++) s.ranking_counts[row][col]=2147483647;
    }
    frame(ui,r,&s,w,h); frame(ui,r,&s,w,h);
    RpLayout layout; ui_reports_layout(&layout);
    CHECK(fabsf(layout.panel.x+layout.panel.w/2-w/2.0f)<=1);
    CHECK(fabsf(layout.panel.y+layout.panel.h/2-h/2.0f)<=1);
    CHECK(layout.panel.x>=0 && layout.panel.y>=0 && layout.panel.x+layout.panel.w<=w && layout.panel.y+layout.panel.h<=h);
    CHECK(nr>=80);
    for (int i=0;i<nr;i++) {
      UiRect a=text_rects[i];
      CHECK(a.x>=layout.panel.x && a.y>=layout.panel.y && a.x+a.w<=layout.panel.x+layout.panel.w+1 && a.y+a.h<=layout.panel.y+layout.panel.h+1);
      for(int j=i+1;j<nr;j++) {
        UiRect b=text_rects[j];
        CHECK(a.x+a.w<=b.x+0.1f || b.x+b.w<=a.x+0.1f || a.y+a.h<=b.y+0.1f || b.y+b.h<=a.y+0.1f);
      }
    }
    UiEvent events[3]={{UI_EV_MOVE,layout.close_x,layout.close_y},{UI_EV_DOWN,layout.close_x,layout.close_y,1},{UI_EV_UP,layout.close_x,layout.close_y,1}};
    int actions=0;
    for(int i=0;i<3;i++){ui_route_event(ui,&events[i]);actions+=frame(ui,r,&s,w,h);}
    CHECK(actions==1);
    ui_destroy(ui); SDL_DestroyRenderer(r); SDL_FreeSurface(surf);
  }
  SDL_Quit(); printf("%s course ranking: %d checks, %d failures\n",failures?"FAIL":"PASS",checks,failures);
  return failures?1:0;
}

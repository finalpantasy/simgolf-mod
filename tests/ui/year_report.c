// Actual report presenter on a software surface, with its real text geometry.
#define SDL_MAIN_HANDLED
#include <SDL.h>
#include <math.h>
#include <stdio.h>
#include <string.h>
#include <stdlib.h>
#include "port/reports_frosted.h"
#include "port/ui/ui_png.h"
static UiRect rows[RP_ITEMS];
static int nr;
static void record_text(UiCtx *c, UiRect r, int style, UiColor col, const char *s, float align) {
  if (nr < RP_ITEMS) rows[nr++] = r;
  ui_text_fit(c, r, style, col, s, align);
}
#define ui_text_fit record_text
#include "../../port/src/port/ui/ui_pages.c"
#undef ui_text_fit
static int checks, failures;
#define CHECK(x) do { checks++; if (!(x)) { failures++; printf("FAIL line %d: %s\n", __LINE__, #x); } } while (0)
static void add(RpSnap *s, int x, int y, int align, const char *text) {
  RpItem *it = &s->it[s->n++];
  it->type = RP_IT_TEXT; it->x = x; it->y = y; it->align = align;
  snprintf(it->s, sizeof it->s, "%s", text);
}
static void render(UiCtx *ui, SDL_Renderer *r, RpSnap *s, int w, int h) {
  RpAction a[8]; nr = 0;
  SDL_SetRenderDrawColor(r, 30, 50, 40, 255); SDL_RenderClear(r);
  ui_begin(ui, NULL, w, h, h / 1080.0f, NULL, 100);
  ui_pages_draw(ui, s, NULL, a, 8); ui_end(ui); SDL_RenderPresent(r);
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
    RpSnap s; memset(&s,0,sizeof s); s.kind=RP_END_YEAR; s.ext[5]=1;
    snprintf(s.title,sizeof s.title,"End of Year 2011");
    add(&s,465,93,RP_AL_LEFT,"This Year"); add(&s,566,93,RP_AL_LEFT,"Last Year");
    const char *labels[]={"Cash reserves have increased","Your fun rating has increased","Your skill rating has increased","Your membership has decreased"};
    for(int i=0;i<4;i++) {
      add(&s,301,115+20*i,RP_AL_LEFT,labels[i]);
      add(&s,500,115+20*i,RP_AL_RIGHT,i==0?"1,941,500":"1535");
      add(&s,601,115+20*i,RP_AL_RIGHT,i==0?"1,920,500":"1283");
    }
    add(&s,404,200,RP_AL_LEFT,"Highlights");
    for(int i=0;i<3;i++) add(&s,404,218+15*i,RP_AL_LEFT,"May: Hole 13 rated top 100.");
    render(ui,r,&s,w,h); render(ui,r,&s,w,h);
    // Heading, table rows and successive highlights must never overlap vertically.
    // rows[0] is the page title; all subsequent entries follow snapshot order.
    for(int i=1;i<nr;i++) for(int j=i+1;j<nr;j++)
      if (fabsf(rows[j].y-rows[i].y)>0.1f) {
        UiRect top=rows[i].y<rows[j].y?rows[i]:rows[j];
        UiRect bottom=rows[i].y<rows[j].y?rows[j]:rows[i];
        CHECK(top.y+top.h<=bottom.y+0.1f);
      }
    char file[1024]; snprintf(file,sizeof file,"%s/year-%d.png",argv[2],h);
    CHECK(ui_png_write(file,(uint32_t*)surf->pixels,w,h,surf->pitch/4));
    // A long real-coordinate report stays readable and scrolls to its final row.
    for(int i=3;i<40;i++) add(&s,404,218+15*i,RP_AL_LEFT,"December: Another course accomplishment.");
    render(ui,r,&s,w,h); render(ui,r,&s,w,h);
    float initial=rows[nr-1].y;
    RpLayout layout; ui_pages_layout(&layout);
    UiEvent move={UI_EV_MOVE,w/2.0f,h/2.0f}; ui_route_event(ui,&move);
    for(int i=0;i<30;i++) {
      UiEvent wheel={UI_EV_WHEEL,w/2.0f,h/2.0f,0,-1}; ui_route_event(ui,&wheel); render(ui,r,&s,w,h);
    }
    CHECK(rows[nr-1].y<initial);
    CHECK(rows[nr-1].y+rows[nr-1].h<layout.panel.y+layout.panel.h);
    s.ext[5]++; render(ui,r,&s,w,h);
    CHECK(fabsf(rows[nr-1].y-initial)<0.1f);
    // Credits must be independent of a stale original-title blur texture.
    // Use two incompatible source backdrops and compare the full native page.
    memset(&s,0,sizeof s); s.kind=RP_CREDITS;
    add(&s,0,0,RP_AL_LEFT,"Original attribution retained");
    SDL_Texture *backdrop=SDL_CreateTexture(r,SDL_PIXELFORMAT_ARGB8888,SDL_TEXTUREACCESS_TARGET,w,h);
    if(!backdrop)return 3;
    size_t bytes=(size_t)surf->pitch*h;
    void *first=malloc(bytes); if(!first)return 3;
    for(int pass=0;pass<2;pass++) {
      SDL_SetRenderTarget(r,backdrop);
      SDL_SetRenderDrawColor(r,pass?20:240,pass?40:0,pass?200:240,255); SDL_RenderClear(r);
      SDL_SetRenderTarget(r,NULL); SDL_SetRenderDrawColor(r,0,0,0,255); SDL_RenderClear(r);
      RpAction a[8]; nr=0;
      ui_begin(ui,NULL,w,h,h/1080.0f,backdrop,100);
      CHECK(ui_drawer(ui)->backdrop!=NULL);
      ui_pages_draw(ui,&s,NULL,a,8); ui_end(ui); SDL_RenderPresent(r);
      CHECK(nr==1);
      if(!pass)memcpy(first,surf->pixels,bytes);
      else CHECK(memcmp(first,surf->pixels,bytes)==0);
    }
    free(first); SDL_DestroyTexture(backdrop);
    ui_destroy(ui); SDL_DestroyRenderer(r); SDL_FreeSurface(surf);
  }
  SDL_Quit(); printf("%s year report: %d checks, %d failures\n",failures?"FAIL":"PASS",checks,failures);
  return failures?1:0;
}

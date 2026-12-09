// Exercise the real nonmodal standings and centered results presenters without a window.
#define SDL_MAIN_HANDLED
#include <SDL.h>
#include <math.h>
#include <stdio.h>
#include <string.h>
#include "port/reports_frosted.h"
#include "port/ui/ui_png.h"
static UiRect rows[RP_ITEMS];
static char rendered[RP_ITEMS][RP_TEXT*2];
static int nr;
static void record_text(UiCtx *c, UiRect r, int style, UiColor col, const char *s, float align) {
  if(nr<RP_ITEMS){rows[nr]=r;snprintf(rendered[nr],sizeof rendered[nr],"%s",s);nr++;}
  ui_text_fit(c,r,style,col,s,align);
}
#define ui_text_fit record_text
#include "../../port/src/port/ui/ui_reports.c"
#undef ui_text_fit
int ui_pages_draw(UiCtx *c,const RpSnap *s,SDL_Texture *const *art,RpAction *a,int max){return 0;}
static int checks,failures;
#define CHECK(x) do {checks++;if(!(x)){failures++;printf("FAIL line %d: %s\n",__LINE__,#x);}} while(0)
static int frame(UiCtx *ui,SDL_Renderer *r,RpSnap *s,int w,int h){
  RpAction a[8];nr=0;ui_begin(ui,NULL,w,h,h/1080.0f,NULL,100);
  int n=ui_reports_draw(ui,s,NULL,a,8);for(int i=0;i<n;i++)CHECK(a[i].kind==RP_A_CLOSE);
  ui_end(ui);SDL_RenderPresent(r);return n;
}
static void add(RpSnap *s,int x,int y,int align,const char *text){
  RpItem *it=&s->it[s->n++];it->type=RP_IT_TEXT;it->x=x;it->y=y;it->align=align;
  snprintf(it->s,sizeof it->s,"%s",text);
}
int main(int argc,char **argv){
  if(argc!=3)return 3;CHECK(SDL_Init(0)==0);
  for(int size=0;size<3;size++){
    int w=size==0?1280:size==1?1920:3840,h=size==0?720:size==1?1080:2160;
    SDL_Surface *sf=SDL_CreateRGBSurfaceWithFormat(0,w,h,32,SDL_PIXELFORMAT_ARGB8888);if(!sf)return 3;
    SDL_Renderer *r=SDL_CreateSoftwareRenderer(sf);if(!r)return 3;
    UiTokens t;ui_tokens_default(&t);UiCtx *ui=ui_create(r,&t,argv[1]);if(!ui)return 3;
    RpSnap s;memset(&s,0,sizeof s);s.kind=RP_LEADERBOARD;
    for(int i=0;i<36;i++){RpItem *it=&s.it[s.n++];it->type=RP_IT_TEXT;it->align=RP_AL_LEFT;it->y=45+11*i;snprintf(it->s,sizeof it->s,"%d. An original tournament golfer (+2)",i+1);}
    CHECK(frame(ui,r,&s,w,h)==0);frame(ui,r,&s,w,h);
    RpLayout layout;ui_reports_layout(&layout);
    CHECK(layout.panel.w<w*0.3f && layout.panel.x+layout.panel.w<w/2);
    CHECK(layout.panel.x>=0 && layout.panel.y>=0 && layout.panel.y+layout.panel.h<=h);
    UiEvent outside={UI_EV_DOWN,w/2.0f,h/2.0f,1};CHECK(ui_route_event(ui,&outside)==UI_ROUTE_GAME);
    outside.kind=UI_EV_UP;ui_route_event(ui,&outside);frame(ui,r,&s,w,h);
    UiEvent wheel={UI_EV_WHEEL,layout.panel.x+layout.panel.w/2,layout.panel.y+layout.panel.h*0.7f,0,-20};
    UiEvent move={UI_EV_MOVE,wheel.x,wheel.y};ui_route_event(ui,&move);frame(ui,r,&s,w,h);
    CHECK(ui_route_event(ui,&wheel)==UI_ROUTE_UI);frame(ui,r,&s,w,h);
    CHECK(*ui_state(ui,ui_id("leaderboard.scroll"))>0);
    UiEvent inside={UI_EV_DOWN,layout.panel.x+layout.panel.w/2,layout.panel.y+layout.panel.h/2,1};
    CHECK(ui_route_event(ui,&inside)==UI_ROUTE_UI);inside.kind=UI_EV_UP;ui_route_event(ui,&inside);frame(ui,r,&s,w,h);
    s.kind=RP_TOURNEY;snprintf(s.title,sizeof s.title,"Tournament Results");
    for(int i=0;i<s.n;i++){s.it[i].x=25;s.it[i].y=77+13*i;}
    frame(ui,r,&s,w,h);frame(ui,r,&s,w,h);ui_reports_layout(&layout);
    CHECK(fabsf(layout.panel.x+layout.panel.w/2-w/2.0f)<=1);
    CHECK(fabsf(layout.panel.y+layout.panel.h/2-h/2.0f)<=1);
    CHECK(layout.ntabs==0);
    UiEvent click[3]={{UI_EV_MOVE,layout.close_x,layout.close_y},{UI_EV_DOWN,layout.close_x,layout.close_y,1},{UI_EV_UP,layout.close_x,layout.close_y,1}};
    int acts=0;for(int i=0;i<3;i++){ui_route_event(ui,&click[i]);acts+=frame(ui,r,&s,w,h);}CHECK(acts==1);
    // The original course legend moves with the number of holes. Short courses
    // must not squeeze it into numeric table columns. A named hole is still data.
    for(int legend_y=100;legend_y<=460;legend_y+=180) {
      memset(&s,0,sizeof s);s.kind=RP_COURSE;
      snprintf(s.title,sizeof s.title,"Course Report");
      add(&s,151,76,RP_AL_RIGHT,"Yds");
      add(&s,15,90,RP_AL_LEFT,"Scenic Hole");
      add(&s,178,legend_y,RP_AL_LEFT,"Top 100 Hole");
      add(&s,335,legend_y,RP_AL_LEFT,"Top 18 Hole");
      add(&s,487,legend_y,RP_AL_LEFT,"Scenic Hole");
      frame(ui,r,&s,w,h);
      ui_reports_layout(&layout);
      const char *legend[]={"Top 100 Hole","Top 18 Hole","Scenic Hole"};
      for(int k=0;k<3;k++) {
        int footer_matches=0;
        for(int j=0;j<nr;j++)if(!strcmp(rendered[j],legend[k]) &&
          rows[j].y>layout.panel.y+layout.panel.h*.8f) {
          footer_matches++;
          CHECK(rows[j].w>=ui_text_width(ui,UI_TYPE_CAPTION,legend[k]));
        }
        CHECK(footer_matches==1);
      }
      int named_hole=0;
      for(int j=0;j<nr;j++)if(!strcmp(rendered[j],"Scenic Hole") &&
        rows[j].y<layout.panel.y+layout.panel.h*.5f)named_hole++;
      CHECK(named_hole==1);
    }
    ui_destroy(ui);SDL_DestroyRenderer(r);SDL_FreeSurface(sf);
  }
  SDL_Quit();printf("%s tournament report: %d checks, %d failures\n",failures?"FAIL":"PASS",checks,failures);return failures?1:0;
}

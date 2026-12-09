// Production pages on a software surface, with text geometry assertions.
#define SDL_MAIN_HANDLED
#include <SDL.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "port/reports_frosted.h"
#include "port/ui/ui_png.h"
static int checks, failures, goals, match_labels;
static float goal_bottom, goal_top, history_bottom;
#define CHECK(x) do{checks++;if(!(x)){failures++;printf("FAIL %d %s\n",__LINE__,#x);}}while(0)
static void record_text(UiCtx *c,UiRect r,int style,UiColor col,const char *text,float align) {
  if (!strncmp(text,"Goal ",5)) { goals++; if(r.y<goal_top)goal_top=r.y; if(r.y+r.h>goal_bottom)goal_bottom=r.y+r.h; }
  if (!strncmp(text,"Earned accomplishment",21) && r.y+r.h>history_bottom) history_bottom=r.y+r.h;
  if (!strncmp(text,"Against ",8))match_labels++;
  ui_text_fit(c,r,style,col,text,align);
}
#define ui_text_fit record_text
#include "../../port/src/port/ui/ui_pages.c"
#include "../../port/src/port/ui/ui_golfers.c"
#undef ui_text_fit
int main(int argc,char **argv) {
  if(argc!=3)return 2;SDL_Init(0);
  for(int size=0;size<3;size++) {
    int w=size==0?1280:size==1?1920:3840,h=w*9/16;
    SDL_Surface *surface=SDL_CreateRGBSurfaceWithFormat(0,w,h,32,SDL_PIXELFORMAT_ARGB8888);
    SDL_Renderer *renderer=SDL_CreateSoftwareRenderer(surface);UiTokens tokens;ui_tokens_default(&tokens);
    UiCtx *ui=ui_create(renderer,&tokens,argv[1]);CHECK(ui&&renderer);
    for(int earned=0;earned<=18;earned+=18) {
      RpSnap *s=calloc(1,sizeof *s);s->magic=RP_MAGIC;s->kind=RP_PHOTO;s->ext[1]=99;s->ext[5]=earned+1;
      for(int i=0;i<earned;i++){RpItem *it=&s->it[s->n++];it->type=RP_IT_RECT;it->art=i;it->x=i;snprintf(it->s,sizeof it->s,"Earned accomplishment %d",i);}
      for(int i=0;i<3;i++){RpItem *it=&s->it[s->n++];it->type=RP_IT_GOAL;snprintf(it->s,sizeof it->s,"Goal %d: First Grand Slam Victory",i);}
      goals=0;goal_bottom=0;goal_top=100000;history_bottom=0;RpAction a[8];
      SDL_SetRenderDrawColor(renderer,30,50,40,255);SDL_RenderClear(renderer);
      ui_begin(ui,NULL,w,h,h/1080.0f,NULL,0);ui_pages_draw(ui,s,NULL,a,8);ui_end(ui);SDL_RenderPresent(renderer);
      CHECK(goals==3);CHECK(goal_top>history_bottom);CHECK(goal_bottom<g_pf_layout.ctl_y[g_pf_layout.nctl-1]-ui_s(ui,20));
      CHECK(g_pf_layout.panel.y>=0&&g_pf_layout.panel.y+g_pf_layout.panel.h<=h+1);
      char file[512];snprintf(file,sizeof file,"%s/goals-%d-%d.png",argv[2],w,earned);CHECK(ui_png_write(file,surface->pixels,w,h,surface->pitch/4));free(s);
    }
    GwNote *note=calloc(1,sizeof *note);note->magic=GW_NOTE_MAGIC;GwOpts opts;ui_golfers_opts_default(&opts);opts.still=1;ui_golfers_set_opts(&opts);
    GwCard *g=&note->card;g->on=g->has_scores=g->has_opponent=1;g->ax=g->ay=-1;g->cur_hole=g->opponent_hole=12;g->total=46;g->opponent_total=48;
    snprintf(g->name,sizeof g->name,"Your pro");snprintf(g->opponent_name,sizeof g->opponent_name,"Direct opponent");
    for(int i=0;i<12;i++){g->score[i]=4;g->opponent_score[i]=i==11?3:4;}
    for(int i=0;i<GW_METERS;i++)g->meter[i]=700;
    SDL_SetRenderDrawColor(renderer,30,50,40,255);SDL_RenderClear(renderer);match_labels=0;
    SDL_Texture **art=calloc(GW_ART_MAX,sizeof *art);GwAction actions[8];
    ui_begin(ui,NULL,w,h,h/1080.0f,NULL,100);ui_golfers_draw(ui,note,art,0,0,1,0,0,actions,8);ui_end(ui);SDL_RenderPresent(renderer);
    CHECK(match_labels==1);const GwLayout *layout=ui_golfers_layout();CHECK(layout->card.y>=0&&layout->card.y+layout->card.h<=h+1);
    char file[512];snprintf(file,sizeof file,"%s/match-%d.png",argv[2],w);CHECK(ui_png_write(file,surface->pixels,w,h,surface->pitch/4));
    free(art);free(note);ui_course_map_clear(renderer);ui_destroy(ui);SDL_DestroyRenderer(renderer);SDL_FreeSurface(surface);
  }
  SDL_Quit();printf("October layouts: %d checks, %d failures\n",checks,failures);return failures?1:0;
}

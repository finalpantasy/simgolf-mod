// Render actual captured fields and reject lost content or unreadable numeric cells.
#define SDL_MAIN_HANDLED
#include <SDL.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <ctype.h>
#include "port/reports_frosted.h"
static char drawn[2097152], normalized[2097152];
static size_t used;
static int checks,failed,wide_numbers;
static void trace(UiCtx *c,UiRect r,int style,const char *text) {
  size_t n=strlen(text);if(used+n+2<sizeof drawn){memcpy(drawn+used,text,n);used+=n;drawn[used++]='\n';drawn[used]=0;}
  int number=0,other=0;for(const char *p=text;*p;p++)if(isdigit((unsigned char)*p))number++;else if(!strchr(" $-+.,%()/:",*p))other++;
  if(number && !other && ui_text_width(c,style,text)>r.w+1){wide_numbers++;printf("wide numeric cell %.1f/%.1f: %s\n",ui_text_width(c,style,text),r.w,text);}
}
static void traced_fit(UiCtx *c,UiRect r,int style,UiColor color,const char *text,float align){trace(c,r,style,text);ui_text_fit(c,r,style,color,text,align);}
static void traced_in(UiCtx *c,UiRect r,int style,UiColor color,const char *text,float align){trace(c,r,style,text);ui_text_in(c,r,style,color,text,align);}
#define ui_text_fit traced_fit
#define ui_text_in traced_in
#include "../../port/src/port/ui/ui_reports.c"
#undef ui_text_fit
#undef ui_text_in
int ui_pages_draw(UiCtx *c,const RpSnap *s,SDL_Texture *const *art,RpAction *a,int max){return 0;}
#include "report_fixture.h"
static void normalize(char *out,const char *in){while(*in){unsigned char x=(unsigned char)*in++;if(isspace(x))continue;*out++=(char)tolower(x);}*out=0;}
static void check(int ok,const char *what,int kind){checks++;if(!ok){failed++;printf("FAIL kind %d: %s\n",kind,what);}}
int main(int argc,char **argv){
  if(argc!=2)return 3;SDL_SetMainReady();if(SDL_Init(0))return 3;
  for(int size=0;size<3;size++){
    int w=size==0?1280:size==1?1920:3840,h=size==0?720:size==1?1080:2160;
    SDL_Surface *sf=SDL_CreateRGBSurfaceWithFormat(0,w,h,32,SDL_PIXELFORMAT_ARGB8888);SDL_Renderer *r=SDL_CreateSoftwareRenderer(sf);
    UiTokens t;ui_tokens_default(&t);UiCtx *ui=ui_create(r,&t,argv[1]);if(!ui)return 3;
    for(int f=0;f<FIXTURES;f++){
      RpSnap *s=calloc(1,sizeof *s);load_fixture(s,f);used=0;wide_numbers=0;drawn[0]=0;
      RpAction a[8];ui_begin(ui,NULL,w,h,h/1080.0f,NULL,100);ui_reports_draw(ui,s,NULL,a,8);ui_end(ui);SDL_RenderPresent(r);
      normalize(normalized,drawn);RpLayout layout;ui_reports_layout(&layout);
      check(layout.panel.x>=0 && layout.panel.y>=0 && layout.panel.x+layout.panel.w<=w+1 && layout.panel.y+layout.panel.h<=h+1,"panel fits viewport",s->kind);
      check(!wide_numbers,"all numeric cells fit without ellipsis",s->kind);
      for(int i=0;i<s->n;i++)if(s->it[i].type==RP_IT_TEXT && s->it[i].s[0]){
        char fixed[RP_TEXT*2],expected[RP_TEXT*2];fix_text(fixed,sizeof fixed,s->it[i].s);normalize(expected,fixed);
        if(!expected[0])continue;
        check(strstr(normalized,expected)!=NULL,fixed,s->kind);
      }
      free(s);
    }
    ui_destroy(ui);SDL_DestroyRenderer(r);SDL_FreeSurface(sf);
  }
  SDL_Quit();printf("report content: %d checks, %d failures\n",checks,failed);return failed?1:0;
}

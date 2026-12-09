#define SDL_MAIN_HANDLED
#include "port/course_lamps_native.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
static int checks;
#define CHECK(x) do{checks++;if(!(x)){fprintf(stderr,"FAIL renderer line %d: %s\n",__LINE__,#x);exit(1);}}while(0)
int hd_art_lamp_occluded(int x,int y,float base){(void)x;(void)y;(void)base;return 0;}
// The model path is exercised by the native four-view capture. This fixture
// retains the independently tested fallback and ground-spill invariants.
uint32_t *hd_art_load_png(const char *p,int *w,int *h){(void)p;(void)w;(void)h;return NULL;}
const char *port_host_path(const char *p){return p;}
const char *host_data_path(const char *p){return p;}
static uint32_t pixels[256*192];
static uint8_t ground[256*192];
static uint32_t sample(SDL_Renderer *r,int x,int y){CHECK(!SDL_RenderReadPixels(r,NULL,SDL_PIXELFORMAT_ARGB8888,pixels,256*4));return pixels[y*256+x]&0xffffff;}
static void clear(SDL_Renderer *r){SDL_RenderSetClipRect(r,NULL);SDL_SetRenderDrawColor(r,25,35,45,255);SDL_RenderClear(r);}
int main(void){
  CHECK(!SDL_Init(0));SDL_Surface *s=SDL_CreateRGBSurfaceWithFormat(0,256,192,32,SDL_PIXELFORMAT_ARGB8888);CHECK(s);
  SDL_Renderer *r=SDL_CreateSoftwareRenderer(s);CHECK(r);LampFrame f={0};f.enabled=1;f.zoom=4;f.selected=-1;
  CHECK(lamps_load_styles(f.styles,"data/course-lights.csv"));f.count=1;f.points[0]=(LampPoint){128,110,0};
  memset(ground,127,sizeof ground);clear(r);uint32_t base=sample(r,130,120);
  lamps_render(r,&f,(SDL_Rect){0,0,256,192},ground,256,192,0,0,1,1);uint32_t lit=sample(r,130,120);CHECK(lit!=base);CHECK(((lit>>16)&255)<=102);
  // New weather terrain receivers encode low-ground retention in 127..143.
  memset(ground,143,sizeof ground);clear(r);lamps_render(r,&f,(SDL_Rect){0,0,256,192},ground,256,192,0,0,1,1);CHECK(sample(r,130,120)==lit);
  f.points[1]=f.points[0];f.count=2;clear(r);lamps_render(r,&f,(SDL_Rect){0,0,256,192},ground,256,192,0,0,1,1);CHECK(sample(r,130,120)==lit);
  for(int i=0;i<LAMP_LIMIT;i++)f.points[i]=f.points[0];f.count=LAMP_LIMIT;clear(r);lamps_render(r,&f,(SDL_Rect){0,0,256,192},ground,256,192,0,0,1,1);CHECK(sample(r,130,120)==lit);
  f.count=1;clear(r);lamps_render(r,&f,(SDL_Rect){0,0,256,192},ground,256,192,0,0,1,0);CHECK(sample(r,130,120)==base);
  for(int kind=0;kind<3;kind++){memset(ground,(int[]){64,160,255}[kind],sizeof ground);clear(r);lamps_render(r,&f,(SDL_Rect){0,0,256,192},ground,256,192,0,0,1,1);CHECK(sample(r,130,120)==base);}
  memset(ground,127,sizeof ground);clear(r);SDL_Rect clip={0,0,100,192};SDL_RenderSetClipRect(r,&clip);lamps_render(r,&f,(SDL_Rect){0,0,256,192},ground,256,192,0,0,1,1);SDL_RenderSetClipRect(r,NULL);CHECK(sample(r,130,120)==base);
  clear(r);f.enabled=0;lamps_render(r,&f,(SDL_Rect){0,0,256,192},ground,256,192,0,0,1,1);CHECK(sample(r,128,85)==base);
  // A short bollard must retain a visible post rather than collapsing to a light dot.
  clear(r);f.enabled=1;f.points[0].style=4;lamps_render(r,&f,(SDL_Rect){0,0,256,192},ground,256,192,0,0,1,0);CHECK(sample(r,128,105)!=base);
  SDL_DestroyRenderer(r);SDL_FreeSurface(s);SDL_Quit();printf("PASS course lamps renderer: %d checks\n",checks);return 0;
}

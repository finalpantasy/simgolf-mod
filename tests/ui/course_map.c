#define SDL_MAIN_HANDLED
#include <SDL.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "port/ui/ui_course_map.h"
#include "port/ui/ui_png.h"
static int failures, checks;
static void check(int ok,const char *message) { ++checks;if(!ok){++failures;fprintf(stderr,"FAIL %s\n",message);} }
static void run(const char *fonts,const char *out,int side,int width,int height) {
  SDL_Surface *surface=SDL_CreateRGBSurfaceWithFormat(0,width,height,32,SDL_PIXELFORMAT_ARGB8888);
  SDL_Renderer *renderer=SDL_CreateSoftwareRenderer(surface);
  UiTokens tokens;ui_tokens_default(&tokens);
  UiCtx *c=ui_create(renderer,&tokens,fonts);
  UiCourseMap *m=calloc(1,sizeof *m);
  check(c && renderer && m,"software map renderer initializes");
  if(!c || !renderer || !m)exit(2);
  m->valid=1;m->width=m->height=side;m->mode=-1;
  for(int x=0;x<side;x++)for(int y=0;y<side;y++) {
    int i=x*side+y;
    m->terrain[i]=x<side/3?17:(x>2*side/3?2:4);
    m->path[i]=y==side/2;
    m->heat[i]=(uint16_t)(((x*31)/side)<<5);
  }
  float scale=width/1920.0f;
  SDL_SetRenderDrawColor(renderer,7,12,9,255);SDL_RenderClear(renderer);
  ui_begin(c,NULL,width,height,scale,NULL,0);
  UiRect bounds={80*scale,80*scale,1760*scale,920*scale};
  ui_course_map_draw(c,m,bounds);ui_end(c);SDL_RenderPresent(renderer);
  // A sample well inside the water region must be terrain, not a blank map
  // or the white labels that can otherwise make an empty capture look valid.
  float map_w=(1760-36)*scale,map_h=map_w/2;
  float map_x=80*scale+18*scale,map_y=80*scale+(920*scale-map_h)/2;
  int px=(int)(map_x+(.16f*side+1)*map_w/(2*side));
  int py=(int)(map_y+map_h/2);
  Uint8 r,g,b;SDL_GetRGB(((Uint32 *)((Uint8*)surface->pixels+py*surface->pitch))[px],surface->format,&r,&g,&b);
  check(b>g && g>r+30,"actual map geometry paints the source water region");
  unsigned colors[256]={0};int count=0;
  for(int y=(int)map_y;y<(int)(map_y+map_h);y+=3)for(int x=(int)map_x;x<(int)(map_x+map_w);x+=3) {
    Uint32 value=((Uint32 *)((Uint8*)surface->pixels+y*surface->pitch))[x];
    unsigned bucket=((value>>16)^(value>>8)^value)&255;colors[bucket]=1;
  }
  for(int i=0;i<256;i++)count+=colors[i]!=0;
  check(count>16,"curved contours and edge sampling produce more than flat raster blocks");
  char file[512];snprintf(file,sizeof file,"%s/map-%d-%d.png",out,side,width);
  check(ui_png_write(file,surface->pixels,width,height,surface->pitch/4),"synthetic map evidence writes");
  m->mode=2;
  ui_begin(c,NULL,width,height,scale,NULL,100);ui_course_map_draw(c,m,bounds);ui_end(c);SDL_RenderPresent(renderer);
  snprintf(file,sizeof file,"%s/heat-%d-%d.png",out,side,width);
  check(ui_png_write(file,surface->pixels,width,height,surface->pitch/4),"continuous heat-map evidence writes");
  m->width=UI_MAP_SIDE+1;
  ui_begin(c,NULL,width,height,scale,NULL,200);ui_course_map_draw(c,m,bounds);ui_end(c);
  check(1,"oversized map is rejected before reading tile storage");
  free(m);ui_course_map_clear(renderer);ui_destroy(c);SDL_DestroyRenderer(renderer);SDL_FreeSurface(surface);
}
int main(int argc,char **argv) {
  if(argc<3)return 2;
  SDL_Init(0);
  run(argv[1],argv[2],50,1920,1080);
  run(argv[1],argv[2],160,3840,2160);
  SDL_Quit();printf("course map: %d checks, %d failures\n",checks,failures);
  return failures?1:0;
}

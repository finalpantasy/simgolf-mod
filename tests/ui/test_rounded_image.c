// Actual software-rendered pixels: rounded previews must draw and clip corners.
#define SDL_MAIN_HANDLED
#include "port/ui/ui_draw.h"
#include <stdio.h>

int main(void) {
  int failed=0,checks=0;
  SDL_Surface *canvas=SDL_CreateRGBSurfaceWithFormat(0,160,160,32,SDL_PIXELFORMAT_ARGB8888);
  SDL_Surface *source=SDL_CreateRGBSurfaceWithFormat(0,256,256,32,SDL_PIXELFORMAT_ARGB8888);
  if(!canvas||!source)return 2;
  SDL_Renderer *renderer=SDL_CreateSoftwareRenderer(canvas);
  if(!renderer)return 2;
  SDL_FillRect(source,NULL,SDL_MapRGBA(source->format,80,170,50,255));
  SDL_Texture *texture=SDL_CreateTextureFromSurface(renderer,source);
  if(!texture)return 2;
  UiDraw draw;uid_init(&draw,renderer);
  const int sizes[]={62,64,124,128};
  for(int i=0;i<4;i++)for(int cropped=0;cropped<2;cropped++) {
    int size=sizes[i];
    uid_begin(&draw,NULL,160,160);
    SDL_SetRenderDrawColor(renderer,13,17,23,255);SDL_RenderClear(renderer);
    SDL_ClearError();
    SDL_Rect crop={64,64,128,128};
    uid_image(&draw,texture,cropped?&crop:NULL,ui_rect(8,8,size,size),size*.21f,(UiColor){255,255,255,255});
    if(SDL_GetError()[0]) {printf("render error: %s\n",SDL_GetError());failed++;}
    checks++;
    uint32_t pixels[160*160];
    if(SDL_RenderReadPixels(renderer,NULL,SDL_PIXELFORMAT_ARGB8888,pixels,160*4))return 2;
    const int points[][2]={{8+size/2,8+size/2},{8+size/2,9},{8,8}};
    for(int p=0;p<3;p++) {
      uint8_t r,g,b,a;
      SDL_GetRGBA(pixels[points[p][1]*160+points[p][0]],canvas->format,&r,&g,&b,&a);
      int ok=p==2?(r==13&&g==17&&b==23):(r==80&&g==170&&b==50);
      checks++;
      if(!ok) {failed++;printf("FAIL rounded image size %d crop %d point %d: %u,%u,%u\n",size,cropped,p,r,g,b);}
    }
  }
  uid_free(&draw);SDL_DestroyTexture(texture);SDL_DestroyRenderer(renderer);
  SDL_FreeSurface(source);SDL_FreeSurface(canvas);
  printf("%s rounded images: %d checks, %d failed\n",failed?"FAIL":"PASS",checks,failed);
  return failed?1:0;
}

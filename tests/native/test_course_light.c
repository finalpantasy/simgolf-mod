// Windowless checks of production sprite relighting and receiver-clipped lamps.
#include "port/course_light.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#undef main
static int checks;
#define CHECK(x) do{checks++;if(!(x)){fprintf(stderr,"FAIL line %d: %s (%s)\n",__LINE__,#x,SDL_GetError());exit(1);}}while(0)
static void pixel(SDL_Surface *s,int x,int y,Uint8 rgb[3]){Uint8 a;Uint32 p;memcpy(&p,(Uint8*)s->pixels+y*s->pitch+x*4,4);SDL_GetRGBA(p,s->format,rgb,rgb+1,rgb+2,&a);}
static void clear(SDL_Renderer *r){SDL_SetRenderDrawColor(r,20,20,20,255);SDL_RenderClear(r);}
int main(void){
  CourseWindows ps={0};CHECK(course_windows_load(&ps,"data/lighting-windows.csv"));CHECK(ps.count>30&&ps.count<=COURSE_WINDOW_LIMIT);
  CourseWindows before=ps;FILE *f=fopen("build/lighting-fidelity/invalid.csv","w");CHECK(f);fputs("x,0,nan,0,.2,.2,.5,.5\n",f);fclose(f);
  CHECK(!course_windows_load(&ps,"build/lighting-fidelity/invalid.csv"));CHECK(!memcmp(&ps,&before,sizeof ps));
  CHECK(!course_windows_load(&ps,"build/lighting-fidelity/missing.csv"));CHECK(!memcmp(&ps,&before,sizeof ps));
  f=fopen("build/lighting-fidelity/invalid.csv","w");CHECK(f);for(int i=0;i<129;i++)fputs("x,0,0,0,.2,.2,.5,.5\n",f);fclose(f);CHECK(!course_windows_load(&ps,"build/lighting-fidelity/invalid.csv"));CHECK(!memcmp(&ps,&before,sizeof ps));
  CourseLight light={.ambient=.7,.surfaces=.65,.contact=.6,.softness=1.8,.lamps=.8,.lamp_radius=22,.daylight=1,.strength=1,.elevation=.4,.light_x=1,.light_y=0};
  CHECK(course_light_night(&light)==0);light.daylight=0;CHECK(course_light_night(&light)==1);light.daylight=.3;CHECK(course_light_night(&light)>.3&&course_light_night(&light)<1);
  Uint8 left[3],right[3];course_light_color(&light,1,.1,.65,left);course_light_color(&light,1,.9,.65,right);CHECK(right[0]>left[0]);
  light.light_x=-1;course_light_color(&light,1,.1,.65,left);course_light_color(&light,1,.9,.65,right);CHECK(left[0]>right[0]);
  light.surfaces=0;light.ambient=0;course_light_color(&light,0,.1,.9,left);CHECK(left[0]==255&&left[1]==255&&left[2]==255);
  for(int i=0;i<100;i++){light.light_x=cos(i);light.light_y=sin(i);light.elevation=i*.01;light.surfaces=.65;light.ambient=.7;for(int b=0;b<2;b++){course_light_color(&light,b,i*.01,1-i*.01,left);CHECK(left[0]>170&&left[1]>170&&left[2]>170);}}
  CourseWindows one={.count=1};strcpy(one.windows[0].asset,"test");one.windows[0].w=one.windows[0].h=.5;
  Uint8 src[16*16*4];for(int i=0;i<256;i++){src[i*4]=40;src[i*4+1]=45;src[i*4+2]=50;src[i*4+3]=255;}
  src[3]=0;src[4]=240;src[5]=245;src[6]=250;src[8]=30;src[9]=100;src[10]=25;
  int lit=0;Uint8 *mask=course_light_windows(&one,"test",0,src,16,16,&lit);CHECK(mask);CHECK(lit==61);CHECK(!mask[3]&&!mask[7]&&!mask[11]);CHECK(mask[15]==210);CHECK(mask[(15*16+15)*4+3]==0);free(mask);
  CHECK(!course_light_windows(&one,"other",0,src,16,16,&lit));CHECK(lit==0);CHECK(!course_light_windows(&one,"test",1,src,16,16,&lit));CHECK(!course_light_windows(&one,"test",0,src,4097,16,&lit));
  CHECK(SDL_Init(0)==0);SDL_Surface *s=SDL_CreateRGBSurfaceWithFormat(0,100,80,32,SDL_PIXELFORMAT_RGBA32);CHECK(s);SDL_Renderer *r=SDL_CreateSoftwareRenderer(s);CHECK(r);
  Uint8 ground[100*80];memset(ground,127,sizeof ground);for(int y=0;y<80;y++){ground[y*100+48]=255;ground[y*100+49]=64;ground[y*100+50]=160;}
  SDL_Rect clip={5,5,85,70};SDL_RenderSetClipRect(r,&clip);SDL_SetRenderDrawBlendMode(r,SDL_BLENDMODE_MOD);clear(r);
  CHECK(course_light_spill(r,ground,100,80,0,0,1,50,40,22,.8));SDL_BlendMode blend;SDL_GetRenderDrawBlendMode(r,&blend);CHECK(blend==SDL_BLENDMODE_MOD);SDL_Rect got;SDL_RenderGetClipRect(r,&got);CHECK(!memcmp(&got,&clip,sizeof got));
  for(int x=48;x<=50;x++){pixel(s,x,40,left);CHECK(left[0]==20&&left[1]==20&&left[2]==20);}pixel(s,51,40,left);CHECK(left[0]>left[1]&&left[1]>left[2]&&left[2]>20);pixel(s,10,10,left);CHECK(left[0]==20);
  clear(r);CHECK(course_light_spill(r,ground,100,80,10,5,1,30,30,10,1));pixel(s,40,35,left);CHECK(left[0]>50);pixel(s,30,30,right);CHECK(right[0]==20);
  CHECK(!course_light_spill(r,ground,100,80,0,0,NAN,40,40,20,1));
  SDL_Texture *tx=SDL_CreateTexture(r,SDL_PIXELFORMAT_RGBA32,SDL_TEXTUREACCESS_STATIC,16,16);CHECK(tx);CHECK(SDL_UpdateTexture(tx,NULL,src,64)==0);SDL_SetTextureBlendMode(tx,SDL_BLENDMODE_BLEND);SDL_SetTextureColorMod(tx,121,141,161);SDL_SetTextureAlphaMod(tx,191);
  clear(r);CHECK(course_light_sprite(r,tx,(SDL_FRect){10,10,32,32},0,1,&light));Uint8 cr,cg,cb,ca;SDL_GetTextureColorMod(tx,&cr,&cg,&cb);SDL_GetTextureAlphaMod(tx,&ca);CHECK(cr==121&&cg==141&&cb==161&&ca==191);pixel(s,10,10,left);CHECK(left[0]==20);
  CHECK(!course_light_sprite(r,tx,(SDL_FRect){NAN,0,32,32},0,1,&light));
  light.linear=0;course_light_color(&light,0,.2,.8,left);
  light.linear=1;course_light_color(&light,0,.2,.8,right);
  for(int c=0;c<3;c++)CHECK(right[c]>left[c]&&right[c]<=255);
  light.surfaces=light.ambient=0;course_light_color(&light,0,.2,.8,right);
  CHECK(right[0]==255&&right[1]==255&&right[2]==255);
  SDL_DestroyTexture(tx);SDL_DestroyRenderer(r);SDL_FreeSurface(s);SDL_Quit();printf("PASS course lighting: %d checks\n",checks);return 0;
}

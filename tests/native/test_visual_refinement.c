#define SDL_MAIN_HANDLED
#include <SDL.h>
#include <stdio.h>
#include <math.h>
#include <string.h>
#include "port/scenery_reflect.h"
#include "port/rainbow.h"
#include "port/environment.h"
static int checks;
#define CHECK(x) do{checks++;if(!(x)){fprintf(stderr,"FAIL line%d: %s (%s)\n",__LINE__,#x,SDL_GetError());return 1;}}while(0)
static void pixel(SDL_Surface *s,int x,int y,Uint8 *r,Uint8 *g,Uint8 *b){Uint8 a;Uint32 p;memcpy(&p,(char*)s->pixels+y*s->pitch+x*4,4);SDL_GetRGBA(p,s->format,r,g,b,&a);}
int main(void){
 CHECK(SDL_Init(0)==0);SDL_Surface *s=SDL_CreateRGBSurfaceWithFormat(0,320,180,32,SDL_PIXELFORMAT_ARGB8888);CHECK(s);
 SDL_Renderer *r=SDL_CreateSoftwareRenderer(s);CHECK(r);
 SDL_Surface *src=SDL_CreateRGBSurfaceWithFormat(0,8,8,32,SDL_PIXELFORMAT_ARGB8888);CHECK(src);
 SDL_FillRect(src,NULL,SDL_MapRGB(src->format,240,20,10));SDL_Rect lower={0,4,8,4};SDL_FillRect(src,&lower,SDL_MapRGB(src->format,10,220,20));
 SDL_Texture *tx=SDL_CreateTextureFromSurface(r,src);CHECK(tx);SDL_FreeSurface(src);
 unsigned char mask[320*180];memset(mask,0,sizeof mask);
 for(int y=32;y<60;y++)for(int x=18;x<45;x++)mask[y*320+x]=160;
 for(int y=0;y<180;y++)mask[y*320+30]=127;
 SDL_SetRenderDrawColor(r,20,40,60,255);SDL_RenderClear(r);
 SDL_SetTextureColorMod(tx,230,240,250);SDL_SetTextureAlphaMod(tx,220);SDL_SetTextureBlendMode(tx,SDL_BLENDMODE_BLEND);
 SDL_FRect d={20,8,20,24};CHECK(scenery_reflect_draw(r,tx,d,32,0,mask,320,180,0,0,1,0,.6,0)>0);SDL_RenderFlush(r);
 Uint8 rr,gg,bb;pixel(s,24,35,&rr,&gg,&bb);CHECK(gg>rr+30);pixel(s,24,46,&rr,&gg,&bb);CHECK(rr>gg+8);
 for(int y=0;y<180;y++)for(int x=0;x<320;x++){if(mask[y*320+x]==160)continue;pixel(s,x,y,&rr,&gg,&bb);CHECK(rr==20&&gg==40&&bb==60);}
 Uint8 cr,cg,cb,ca;SDL_GetTextureColorMod(tx,&cr,&cg,&cb);SDL_GetTextureAlphaMod(tx,&ca);CHECK(cr==230&&cg==240&&cb==250&&ca==220);
 CHECK(scenery_reflect_draw(r,tx,d,32,0,mask,320,180,0,0,1,0,0,0)==0);
 CHECK(scenery_reflect_draw(r,tx,d,NAN,0,mask,320,180,0,0,1,0,.4,0)==-1);
 CHECK(scenery_reflect_draw(r,tx,d,32,0,mask,320,180,0,0,NAN,0,.4,0)==-1);
 SDL_SetRenderDrawColor(r,20,40,60,255);SDL_RenderClear(r);
 memset(mask,127,sizeof mask);for(int y=0;y<180;y++){for(int x=180;x<320;x++)mask[y*320+x]=255;mask[y*320+280]=64;}
 RainbowDraw draw={0};SDL_Rect view={0,0,320,180};CHECK(rainbow_draw(&draw,r,view,mask,320,180,0,0,1,.12,0)>0);SDL_RenderFlush(r);
 int changed=0;for(int y=0;y<180;y++)for(int x=0;x<320;x++){pixel(s,x,y,&rr,&gg,&bb);int diff=rr!=20||gg!=40||bb!=60;if(mask[y*320+x]!=255)CHECK(!diff);changed+=diff;}
 CHECK(changed>50&&changed<5000);CHECK(rainbow_draw(&draw,r,view,mask,320,180,0,0,1,0,0)==0);rainbow_destroy(&draw);CHECK(!draw.texture);
 int visible=0,absent=0;for(unsigned seed=0;seed<12;seed++){
  RainbowState a={0};for(int i=0;i<100;i++)rainbow_update(&a,1,1,1,.25,seed);CHECK(a.armed&&a.intensity==0);
  for(int i=0;i<40;i++)rainbow_update(&a,0,.25,1,.25,seed);
  visible+=a.intensity>.8;absent+=a.intensity==0;double age=a.age;rainbow_update(&a,0,.25,1,0,seed);CHECK(a.age==age);
  for(int i=0;i<300;i++)rainbow_update(&a,0,.25,1,.25,seed);CHECK(a.intensity==0);
 }CHECK(visible>0&&absent>0);
 RainbowState night={0};for(int i=0;i<100;i++)rainbow_update(&night,1,1,0,.25,0);for(int i=0;i<40;i++)rainbow_update(&night,0,0,0,.25,0);CHECK(night.intensity==0);
 EnvironmentConfig c=environment_defaults();c.enabled=1;c.hour=17.2;c.readability=0;EnvironmentSample before=environment_sample(&c,0);c.readability=.8;EnvironmentSample after=environment_sample(&c,0);CHECK(after.green>before.green&&after.blue>before.blue&&after.red>before.red);CHECK(after.red>210&&after.green>190&&after.blue>160);
 c.hour=0;c.readability=0;before=environment_sample(&c,0);c.readability=.8;after=environment_sample(&c,0);CHECK(after.red==before.red&&after.green==before.green&&after.blue==before.blue);
 SDL_DestroyTexture(tx);SDL_DestroyRenderer(r);SDL_FreeSurface(s);SDL_Quit();printf("PASS visual refinement: %d checks\n",checks);return 0;
}

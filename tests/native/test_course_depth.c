#include "port/course_relief.h"
#include "port/course_light.h"
#include "port/cast_shadow.h"
#include <stdio.h>
#include <stdlib.h>
#include <math.h>
#include <string.h>
#undef main
static int checks;
#define CHECK(x) do {checks++;if(!(x)){fprintf(stderr,"FAIL depth line%d: %s (%s)\n",__LINE__,#x,SDL_GetError());exit(1);}}while(0)
static void receivers(void){
  float verts[48]={0},world[18]={0},normals[18]={0};
  const float xy[12]={0,0,64,0,0,48,0,48,64,0,64,48};
  for(int i=0;i<6;i++){verts[i*8]=xy[i*2];verts[i*8+1]=48-xy[i*2+1];
    world[i*3]=xy[i*2];world[i*3+1]=xy[i*2]*.25f;world[i*3+2]=xy[i*2+1];normals[i*3+1]=1;}
  int32_t batches[5]={0,6,0,1,2};uint8_t materials[1]={1};
  HdtScene scene={0};scene.verts=verts;scene.world=world;scene.normals=normals;scene.batches=batches;scene.materials=materials;
  scene.nbatches=1;scene.tw=64;scene.th=48;scene.serial=1;scene.height_pixels=1;
  CourseRelief relief={0};CHECK(course_relief_build(&relief,&scene,64,48));CHECK(relief.max_lift>7);
  for(int y=1;y<47;y+=3)for(int x=1;x<63;x+=3){
    double expected=x*.25-relief.datum;CHECK(fabs(course_relief_sample(&relief,x,y)-expected)<.001);
    size_t p=((size_t)y*64+x)*3;CHECK(relief.features[p]==136);CHECK((relief.features[p+2]&3)==1);
  }
  float before=relief.lift[100];for(int i=0;i<6;i++)world[i*3+1]+=80;
  scene.serial++;CHECK(course_relief_build(&relief,&scene,64,48));CHECK(fabs(relief.lift[100]-before)<.0001);
  CHECK(course_relief_sample(&relief,-1,5)==0);CHECK(course_relief_sample(&relief,NAN,0)==0);
  float *old=relief.lift;CHECK(course_relief_build(&relief,&scene,64,48));CHECK(old==relief.lift);
  CHECK(!course_relief_build(&relief,&scene,4096,4096));CHECK(old==relief.lift);
  scene.serial++;batches[0]=-1;CHECK(!course_relief_build(&relief,&scene,64,48));batches[0]=0;
  CHECK(course_relief_material("Data/Textures/Grass/FairwayA.bmp")==1);
  CHECK(course_relief_material("sandA.bmp")==3);CHECK(course_relief_material("Pathway.bmp")==2);CHECK(course_relief_material(NULL)==0);
  course_relief_destroy(&relief);CHECK(!relief.lift&&!relief.features);
  float heights[49];uint8_t water[49]={0};for(int i=0;i<49;i++)heights[i]=40;
  scene.wheight=heights;scene.wcode=water;scene.map_w=scene.map_h=7;
  heights[24]=0;double valley=course_relief_valley(&scene,0,0);
  heights[24]=80;double ridge=course_relief_valley(&scene,0,0);CHECK(valley>ridge+.3);
  heights[24]=40;double dry=course_relief_valley(&scene,0,0);water[24]=water[23]=water[25]=1;
  CHECK(course_relief_valley(&scene,0,0)>dry+.15);
}
static void enclosure(void){
  CourseEnclosure field;course_enclosure_begin(&field,120,90);
  course_enclosure_add(&field,60,45,24,12);
  CHECK(course_enclosure_sample(&field,60,45,60,45,24,12)<.00001);
  CHECK(course_enclosure_sample(&field,60,45,0,0,0,0)<.03);
  course_enclosure_add(&field,65,45,24,12);course_enclosure_add(&field,54,43,24,12);
  CHECK(course_enclosure_sample(&field,60,45,60,45,24,12)>.35);
  CHECK(course_enclosure_sample(&field,60,45,0,0,0,0)>.25);
  CHECK(course_enclosure_sample(&field,0,0,0,0,0,0)<.001);
  CourseLight light={0};light.enclosure_left=light.enclosure_right=.7;
  Uint8 top[3],base[3];course_light_color(&light,0,.5,0,top);course_light_color(&light,0,.5,1,base);
  CHECK(base[0]<top[0]);light.enclosure_left=light.enclosure_right=0;course_light_color(&light,0,.5,1,base);CHECK(base[0]==255);
}
static int channel(SDL_Surface *surface,int x,int y){Uint8 c[4];SDL_GetRGBA(((Uint32 *)surface->pixels)[y*surface->w+x],surface->format,c,c+1,c+2,c+3);return c[0];}
static void shadow_receiving(void){
  CHECK(SDL_Init(0)==0);SDL_Surface *surface=SDL_CreateRGBSurfaceWithFormat(0,160,120,32,SDL_PIXELFORMAT_RGBA32);CHECK(surface);
  SDL_Renderer *r=SDL_CreateSoftwareRenderer(surface);CHECK(r);CastShadowRenderer cast={0};Uint8 ground[160*120];memset(ground,1,sizeof ground);
  float lifts[160*120];CourseRelief relief={0};relief.width=160;relief.height=120;relief.lift=lifts;
  Uint32 reference[160*120];
  for(int pass=0;pass<3;pass++){
    SDL_SetRenderDrawColor(r,200,200,200,255);SDL_RenderClear(r);
    CHECK(cast_shadow_begin(&cast,r,(SDL_Rect){0,0,160,120},1,1,1,.3,.4,.625));
    cast.relief=pass?&relief:NULL;
    for(int y=0;y<120;y++)for(int x=0;x<160;x++)lifts[y*160+x]=pass==1?10:x*.20f;
    SDL_SetRenderDrawColor(r,0,0,0,255);SDL_Rect box={50+(pass==1?10:0),50+(pass==1?13:0),30,30};SDL_RenderFillRect(r,&box);
    CHECK(cast_shadow_end(&cast,ground,160,120,0,0,1));SDL_RenderFlush(r);
    if(pass==0)memcpy(reference,surface->pixels,sizeof reference);
    else if(pass==1){int different=0;for(int i=0;i<160*120;i++)if(reference[i]!=((Uint32 *)surface->pixels)[i]){
        if(different<12)fprintf(stderr,"datum mismatch at %d,%d: %08x -> %08x\n",i%160,i/160,reference[i],((Uint32 *)surface->pixels)[i]);different++;}
      fprintf(stderr,"datum mismatched pixels: %d\n",different);CHECK(different==0);}
    else{CHECK(channel(surface,44,45)<180);CHECK(channel(surface,75,60)==200);}
  }
  memset(ground,0,sizeof ground);SDL_SetRenderDrawColor(r,200,200,200,255);SDL_RenderClear(r);
  CHECK(cast_shadow_reuse(&cast,r,(SDL_Rect){0,0,160,120},1,.4));CHECK(cast_shadow_end(&cast,ground,160,120,0,0,1));
  for(int i=0;i<160*120;i++)CHECK(channel(surface,i%160,i/160)==200);
  cast.relief=NULL;cast_shadow_destroy(&cast);SDL_DestroyRenderer(r);SDL_FreeSurface(surface);SDL_Quit();
}
static void enclosure_receiving(void){
  CHECK(SDL_Init(0)==0);SDL_Surface *s=SDL_CreateRGBSurfaceWithFormat(0,160,120,32,SDL_PIXELFORMAT_RGBA32);CHECK(s);
  SDL_Renderer *r=SDL_CreateSoftwareRenderer(s);CHECK(r);CourseEnclosure field;course_enclosure_begin(&field,160,120);
  for(int i=0;i<128*128;i++)field.ground[i]=1;
  CourseEnclosureDraw cache={0};uint8_t ground[160*120];memset(ground,1,sizeof ground);ground[60*160+80]=0;
  SDL_SetRenderDrawColor(r,200,200,200,255);SDL_RenderClear(r);SDL_SetRenderDrawBlendMode(r,SDL_BLENDMODE_ADD);
  CHECK(course_enclosure_draw(&cache,r,&field,ground,160,120,0,0,1,1,0));SDL_RenderFlush(r);
  CHECK(cache.uploads==1);CHECK(channel(s,80,60)==200);CHECK(abs(channel(s,40,40)-160)<=1);
  SDL_BlendMode blend;SDL_GetRenderDrawBlendMode(r,&blend);CHECK(blend==SDL_BLENDMODE_ADD);
  CHECK(course_enclosure_draw(&cache,r,&field,ground,160,120,0,0,1,1,0));CHECK(cache.uploads==1);
  memset(ground,0,sizeof ground);SDL_SetRenderDrawColor(r,200,200,200,255);SDL_RenderClear(r);
  CHECK(course_enclosure_draw(&cache,r,&field,ground,160,120,0,0,1,1,0));SDL_RenderFlush(r);CHECK(cache.uploads==1);
  for(int i=0;i<160*120;i++)CHECK(channel(s,i%160,i/160)==200);
  memset(ground,1,sizeof ground);for(int i=0;i<128*128;i++)field.ground[i]=.5;
  CHECK(course_enclosure_draw(&cache,r,&field,ground,160,120,0,0,1,1,0));SDL_RenderFlush(r);CHECK(cache.uploads==2);CHECK(channel(s,40,40)>175);
  CHECK(course_enclosure_draw(&cache,r,&field,ground,160,120,0,0,1,.5,1));CHECK(cache.uploads==3);
  CHECK(!course_enclosure_draw(&cache,r,&field,ground,160,120,0,0,NAN,.5,1));
  course_enclosure_draw_destroy(&cache);CHECK(!cache.texture&&!cache.valid);
  SDL_DestroyRenderer(r);SDL_FreeSurface(s);SDL_Quit();
}
int main(void){receivers();enclosure();shadow_receiving();enclosure_receiving();printf("PASS course depth: %d checks, terrain receivers, slope shadows, flat identity, enclosure and valley mist\n",checks);return 0;}

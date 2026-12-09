// Windowless software-renderer checks of the real shadow renderer.
#include "port/cast_shadow.h"
#include "port/hd_art_geom.h"
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#undef main
static int checks;
#define CHECK(x) do { checks++; if (!(x)) { fprintf(stderr,"FAIL %d: %s (%s)\n",__LINE__,#x,SDL_GetError()); exit(1); } } while (0)
static void clear(SDL_Renderer *r) {
  SDL_SetRenderTarget(r,NULL); SDL_RenderSetViewport(r,NULL); SDL_RenderSetScale(r,1,1); SDL_RenderSetClipRect(r,NULL);
  SDL_SetRenderDrawColor(r,200,200,200,255); SDL_RenderClear(r);
}
static int red(SDL_Surface *s,int x,int y) {
  Uint8 r,g,b,a; Uint32 p; memcpy(&p,(Uint8*)s->pixels+y*s->pitch+x*4,4);
  SDL_GetRGBA(p,s->format,&r,&g,&b,&a); return r;
}
static void centroid(SDL_Surface *s,double *x,double *y) {
  double mass=0; *x=*y=0;
  for(int j=0;j<s->h;j++) for(int i=0;i<s->w;i++) {
    int v=200-red(s,i,j); mass+=v; *x+=i*v; *y+=j*v;
  }
  CHECK(mass>0); *x/=mass; *y/=mass;
}
static void volume_regressions(void) {
  const int W=640,H=360,w=64,h=88;
  double shape_area[2]={0},shape_x[2]={0};
  for(int family=0;family<2;family++) {
  Uint8 pixels[64*88*4]={0};
  // An asymmetric lobed crown and a separate narrow trunk. This makes the
  // area test sensitive to crown shape, rather than a solid test rectangle.
  for(int y=0;y<h;y++) for(int x=0;x<w;x++) {
    double a=(x-29.0)/25, b=(y-32.0)/25;
    double c=(x-43.0)/17, e=(y-45.0)/18;
    int crown=a*a+b*b<1 || c*c+e*e<1;
    if(family==1) {
      double radius=3+(y-8)*0.27+2*sin((y-8)*0.65);
      crown=y>=8 && y<74 && fabs(x-32.0)<radius;
    }
    if(crown || (y>=48 && y<84 && x>=30 && x<34)) {
      Uint8 *p=pixels+(y*w+x)*4; p[0]=30;p[1]=110;p[2]=45;p[3]=255;
    }
  }
  uint8_t *ground=malloc(W*H); CHECK(ground!=NULL); memset(ground,1,W*H);
  const double directions[][2]={{1,0},{1,0.01},{1,-0.01},{-1,0},{2.4,0.01},{-1.6,-0.8},{0,1.2},{0,0}};
  for(int zoom=1;zoom<=4;zoom+=3) {
    SDL_Surface *surface=SDL_CreateRGBSurfaceWithFormat(0,W*zoom,H*zoom,32,SDL_PIXELFORMAT_RGBA32); CHECK(surface!=NULL);
    SDL_Renderer *r=SDL_CreateSoftwareRenderer(surface); CHECK(r!=NULL);
    SDL_Texture *body=SDL_CreateTexture(r,SDL_PIXELFORMAT_RGBA32,SDL_TEXTUREACCESS_STATIC,w,h); CHECK(body!=NULL);
    CHECK(SDL_UpdateTexture(body,NULL,pixels,w*4)==0); SDL_SetTextureBlendMode(body,SDL_BLENDMODE_BLEND);
    CastShadowRenderer state={0}; SDL_Rect clip={0,0,W*zoom,H*zoom};
    SDL_FRect d={(float)(230*zoom),(float)(90*zoom),(float)(w*zoom),(float)(h*zoom)};
    for(int direction=0;direction<8;direction++) {
      clear(r);
      double sx=directions[direction][0],sy=directions[direction][1];
      CHECK(cast_shadow_begin(&state,r,clip,zoom,1,sx,sy,0.4,0.625));
      CHECK(cast_shadow_draw(&state,777,body,w,h,32,84,d,0));
      CHECK(cast_shadow_end(&state,ground,W,H,0,0,zoom));
      double sumx=0,sumy=0,sumxx=0,sumyy=0,sumxy=0; int area=0;
      for(int y=0;y<surface->h;y++) for(int x=0;x<surface->w;x++) if(red(surface,x,y)<190) {
        area++; sumx+=x;sumy+=y;sumxx+=x*(double)x;sumyy+=y*(double)y;sumxy+=x*(double)y;
      }
      CHECK(area>=250*zoom*zoom);
      double vx=sumxx/area-pow(sumx/area,2),vy=sumyy/area-pow(sumy/area,2),cov=sumxy/area-sumx*sumy/(area*(double)area);
      double minor=sqrt(fmax(0,0.5*(vx+vy-hypot(vx-vy,2*cov))));
      CHECK(minor>=3*zoom);
      if(zoom==1 && direction==0) {shape_area[family]=area;shape_x[family]=sumx/area;}
      printf("%s direction %.2f,%.2f zoom %d: area %d, minor width %.2f\n",family?"conifer":"broadleaf",sx,sy,zoom,area,minor);
      // Label these as synthetic renderer fixtures, never actual gameplay.
      SDL_FRect standing={d.x,d.y,d.w,d.h}; SDL_RenderCopyF(r,body,NULL,&standing);
      char filename[160]; snprintf(filename,sizeof filename,"build/cast-shadow/synthetic-%s-%d-%d.bmp",family?"conifer":"broadleaf",zoom,direction);
      CHECK(SDL_SaveBMP(surface,filename)==0);
    }
    cast_shadow_destroy(&state); SDL_DestroyTexture(body); SDL_DestroyRenderer(r); SDL_FreeSurface(surface);
  }
  free(ground);
  }
  CHECK(shape_area[0]>shape_area[1]*1.15);
  printf("landing broad=%f conifer=%f\n",shape_x[0],shape_x[1]);
  CHECK(shape_x[0]>shape_x[1]+5); // high broadleaf crown must land farther from its foot
}
static void trunk_continuity(void) {
  const int W=2048,H=96,h=512;
  Uint8 pixels[512*4]; memset(pixels,255,sizeof pixels);
  uint8_t *ground=malloc(W*H); CHECK(ground!=NULL); memset(ground,1,W*H);
  SDL_Surface *surface=SDL_CreateRGBSurfaceWithFormat(0,W,H,32,SDL_PIXELFORMAT_RGBA32); CHECK(surface!=NULL);
  SDL_Renderer *r=SDL_CreateSoftwareRenderer(surface); CHECK(r!=NULL);
  SDL_Texture *body=SDL_CreateTexture(r,SDL_PIXELFORMAT_RGBA32,SDL_TEXTUREACCESS_STATIC,1,h); CHECK(body!=NULL);
  CHECK(SDL_UpdateTexture(body,NULL,pixels,4)==0);
  CastShadowRenderer state={0}; SDL_Rect clip={0,0,W,H}; SDL_FRect d={8,-480,1,512};
  const double directions[][2]={{2.4,0},{4,0},{2.4,0.01},{4,-0.01}};
  for(int direction=0;direction<4;direction++) {
    clear(r);
    double sx=directions[direction][0],sy=directions[direction][1];
    CHECK(cast_shadow_begin(&state,r,clip,1,1,sx,sy,0.4,0.625));
    CHECK(cast_shadow_draw(&state,901,body,1,h,0.5,512,d,0));
    CHECK(cast_shadow_end(&state,ground,W,H,0,0,1));
    int weakest=200,missing=0,longest=0,run=0;
    for(int x=(int)(8+64*sx);x<(int)(8+448*sx);x++) {
      int darkness=0;
      for(int y=0;y<H;y++) if(200-red(surface,x,y)>darkness) darkness=200-red(surface,x,y);
      if(darkness<weakest) weakest=darkness;
      if(darkness<3) { missing++;run++;if(run>longest)longest=run; } else run=0;
    }
    printf("trunk %.2f,%.2f: weakest %d/200, missing columns %d, longest gap %d\n",sx,sy,weakest,missing,longest);
    char filename[160];snprintf(filename,sizeof filename,"build/cast-shadow/synthetic-trunk-%d.bmp",direction);
    CHECK(SDL_SaveBMP(surface,filename)==0);
    CHECK(missing==0 && longest==0);
  }
  cast_shadow_destroy(&state);SDL_DestroyTexture(body);SDL_DestroyRenderer(r);SDL_FreeSurface(surface);free(ground);
}
static void canopy_contours(void) {
  // Two separated crown lobes, an upper connecting branch, and a central
  // window. A filled ellipse can pass area/thickness checks but fails this.
  const int W=240,H=160,w=64,h=88;
  Uint8 pixels[64*88*4]={0}, ground[240*160]; memset(ground,1,sizeof ground);
  for(int y=8;y<84;y++) for(int x=0;x<w;x++) {
    int body=(y<24 && x>=8 && x<56) ||
      (y>=24 && y<60 && ((x>=8 && x<24)||(x>=40 && x<56))) ||
      (y>=60 && x>=30 && x<34);
    if(body) pixels[(y*w+x)*4+3]=255;
  }
  for(int zoom=1;zoom<=4;zoom+=3) {
    SDL_Surface *surface=SDL_CreateRGBSurfaceWithFormat(0,W*zoom,H*zoom,32,SDL_PIXELFORMAT_RGBA32); CHECK(surface);
    SDL_Renderer *r=SDL_CreateSoftwareRenderer(surface); CHECK(r);
    SDL_Texture *body=SDL_CreateTexture(r,SDL_PIXELFORMAT_RGBA32,SDL_TEXTUREACCESS_STATIC,w,h); CHECK(body);
    CHECK(SDL_UpdateTexture(body,NULL,pixels,w*4)==0);
    CastShadowRenderer state={0}; SDL_Rect clip={0,0,W*zoom,H*zoom};
    SDL_FRect d={80*zoom,20*zoom,w*zoom,h*zoom};
    for(int direction=0;direction<4;direction++) {
      double sx=direction&1?-1:1, sy=direction&2?0.01:0, length=hypot(sx,sy/0.625);
      clear(r); CHECK(cast_shadow_begin(&state,r,clip,zoom,1,sx,sy,0.4,0.625));
      CHECK(cast_shadow_draw(&state,903,body,w,h,32,84,d,0));
      CHECK(cast_shadow_end(&state,ground,W,H,0,0,zoom));
      const int samples[][3]={{16,40,1},{48,40,1},{32,40,0},{32,16,1},{2,40,0},{62,40,0}};
      for(int i=0;i<6;i++) {
        double across=samples[i][0]-32, height=84-samples[i][1];
        int x=(int)lround((112+height*sx-sy/0.625/length*across)*zoom);
        int y=(int)lround((104+height*sy+sx*0.625/length*across)*zoom);
        if(samples[i][2]) CHECK(red(surface,x,y)<150); else CHECK(red(surface,x,y)>=195);
      }
    }
    cast_shadow_destroy(&state); SDL_DestroyTexture(body); SDL_DestroyRenderer(r); SDL_FreeSurface(surface);
  }
}
static void building_grounding(void){
  SDL_Surface *s=SDL_CreateRGBSurfaceWithFormat(0,320,240,32,SDL_PIXELFORMAT_RGBA32);CHECK(s);
  SDL_Renderer *r=SDL_CreateSoftwareRenderer(s);CHECK(r);uint8_t ground[320*240];memset(ground,1,sizeof ground);
  CastShadowRenderer state={0};SDL_Rect clip={0,0,320,240};SDL_FRect d={110,55,80,100};double centers[4][2];
  for(int dir=0;dir<4;dir++){
    clear(r);double sx=dir<2?(dir?-1:1):0,sy=dir<2?0:(dir==2?1:-1);
    CHECK(cast_shadow_begin(&state,r,clip,1,1,sx,sy,.4,.625));state.softness=2;state.contact=.6;
    CHECK(cast_shadow_building(&state,.5,.6,d,0));CHECK(cast_shadow_end(&state,ground,320,240,0,0,1));
    centroid(s,&centers[dir][0],&centers[dir][1]);CHECK(red(s,150,115)<150);
    int area=0;for(int y=0;y<240;y++)for(int x=0;x<320;x++)area+=red(s,x,y)<190;CHECK(area>2000&&area<6500);
  }
  CHECK(centers[0][0]>centers[1][0]+20);CHECK(centers[2][1]>centers[3][1]+20);
  // Explicit silhouette/contact A/B. A narrow trunk must stay planted even
  // when far crown edges gain a wider penumbra. Renderer resources stay bounded.
  Uint8 p[32*64*4]={0};for(int y=0;y<48;y++)for(int x=4;x<28;x++)p[(y*32+x)*4+3]=255;
  for(int y=48;y<60;y++)for(int x=15;x<17;x++)p[(y*32+x)*4+3]=255;
  SDL_Texture *tx=SDL_CreateTexture(r,SDL_PIXELFORMAT_RGBA32,SDL_TEXTUREACCESS_STATIC,32,64);CHECK(tx);CHECK(SDL_UpdateTexture(tx,NULL,p,128)==0);
  int contact[2],edge[2];
  for(int mode=0;mode<2;mode++){
    clear(r);CHECK(cast_shadow_begin(&state,r,clip,1,1,1,0,.4,.625));state.softness=mode?3:0;state.contact=mode?.8:0;
    CHECK(cast_shadow_draw(&state,999,tx,32,64,16,60,(SDL_FRect){90,50,32,64},0));CHECK(cast_shadow_end(&state,ground,320,240,0,0,1));
    contact[mode]=0;for(int y=108;y<112;y++)for(int x=102;x<106;x++)contact[mode]+=200-red(s,x,y);edge[mode]=red(s,165,119);CHECK(state.bytes<=CAST_SHADOW_CACHE_LIMIT);
  }
  CHECK(contact[1]>contact[0]);CHECK(edge[1]<edge[0]);
  cast_shadow_destroy(&state);SDL_DestroyTexture(tx);SDL_DestroyRenderer(r);SDL_FreeSurface(s);
}
int main(void) {
  double x,y;
  cast_shadow_project(10,0,40,1,0.5,&x,&y); CHECK(fabs(x-50)<0.001 && fabs(y-60)<0.001);
  cast_shadow_project(10,40,40,-2,-1,&x,&y); CHECK(x==10 && y==40);
  cast_shadow_project(10,44,40,2,2,&x,&y); CHECK(x==10 && y==44);
  CHECK(SDL_Init(0)==0);
  SDL_Surface *surface=SDL_CreateRGBSurfaceWithFormat(0,160,120,32,SDL_PIXELFORMAT_RGBA32); CHECK(surface!=NULL);
  SDL_Renderer *r=SDL_CreateSoftwareRenderer(surface); CHECK(r!=NULL);
  Uint8 pixels[24*44*4]={0};
  for(int j=0;j<40;j++) for(int i=6;i<18;i++) {
    Uint8 *p=pixels+(j*24+i)*4; p[0]=50; p[1]=180; p[2]=70; p[3]=255;
  }
  SDL_Texture *body=SDL_CreateTexture(r,SDL_PIXELFORMAT_RGBA32,SDL_TEXTUREACCESS_STATIC,24,44); CHECK(body!=NULL);
  CHECK(SDL_UpdateTexture(body,NULL,pixels,24*4)==0);
  SDL_SetTextureBlendMode(body,SDL_BLENDMODE_ADD); SDL_SetTextureAlphaMod(body,73); SDL_SetTextureColorMod(body,31,57,91);
  uint8_t ground[160*120]; memset(ground,1,sizeof ground);
  CastShadowRenderer s={0}; SDL_Rect clip={0,0,160,120}; SDL_FRect d={60,15,24,44};
  clear(r);
  CHECK(!cast_shadow_begin(&s,r,clip,1,0,1,0.3,0.4,0.625));
  CHECK(!s.target && !s.masks && s.bytes==0 && red(surface,70,60)==200);
  CHECK(cast_shadow_begin(&s,r,clip,1,1,1,0.3,0.4,0.625));
  CHECK(cast_shadow_draw(&s,1,body,24,44,12,40,d,0));
  CHECK(cast_shadow_end(&s,ground,160,120,0,0,1));
  double eastx,easty,westx,westy;
  centroid(surface,&eastx,&easty); CHECK(eastx>80 && easty>55);
  size_t imageBytes=(size_t)surface->pitch*surface->h;Uint8 *eastImage=malloc(imageBytes);CHECK(eastImage);
  memcpy(eastImage,surface->pixels,imageBytes);clear(r);
  CHECK(!cast_shadow_reuse(&s,r,clip,2,.4));
  SDL_Rect otherClip={1,0,159,120};CHECK(!cast_shadow_reuse(&s,r,otherClip,1,.4));
  CHECK(cast_shadow_reuse(&s,r,clip,1,.4));CHECK(s.builds==0);
  CHECK(cast_shadow_end(&s,ground,160,120,0,0,1));
  CHECK(!memcmp(eastImage,surface->pixels,imageBytes));
  // Current ownership still gates an old image. Cached shadows cannot leak
  // onto newly occupied pixels, and intensity can change without rebuilding.
  clear(r);memset(ground,0,sizeof ground);CHECK(cast_shadow_reuse(&s,r,clip,1,.4));
  CHECK(cast_shadow_end(&s,ground,160,120,0,0,1));CHECK(red(surface,90,60)==200);
  memset(ground,1,sizeof ground);clear(r);CHECK(cast_shadow_reuse(&s,r,clip,1,.1));
  CHECK(cast_shadow_end(&s,ground,160,120,0,0,1));
  int cachedMin=200;for(int j=0;j<120;j++)for(int i=0;i<160;i++)if(red(surface,i,j)<cachedMin)cachedMin=red(surface,i,j);
  CHECK(cachedMin>=179&&cachedMin<=181);free(eastImage);
  Uint8 cr,cg,cb,ca; SDL_BlendMode bm;
  SDL_GetTextureColorMod(body,&cr,&cg,&cb); SDL_GetTextureAlphaMod(body,&ca); SDL_GetTextureBlendMode(body,&bm);
  CHECK(cr==31 && cg==57 && cb==91 && ca==73 && bm==SDL_BLENDMODE_ADD);
  clear(r);
  CHECK(cast_shadow_begin(&s,r,clip,1,1,-1,0.3,0.4,0.625));
  CHECK(cast_shadow_draw(&s,1,body,24,44,12,40,d,0)); CHECK(cast_shadow_end(&s,ground,160,120,0,0,1));
  centroid(surface,&westx,&westy); CHECK(westx<65 && westy>55);
  clear(r);
  CHECK(cast_shadow_begin(&s,r,clip,1,1,2,0.3,0.4,0.625)); CHECK(cast_shadow_draw(&s,1,body,24,44,12,40,d,0));
  CHECK(cast_shadow_end(&s,ground,160,120,0,0,1)); centroid(surface,&x,&y); CHECK(x>eastx+10);
  clear(r);
  SDL_FRect twice={15,0,48,88};
  CHECK(cast_shadow_begin(&s,r,clip,1,1,1,0.3,0.4,0.625)); CHECK(cast_shadow_draw(&s,1,body,24,44,12,40,twice,0));
  CHECK(cast_shadow_end(&s,ground,160,120,0,0,1)); centroid(surface,&x,&y);
  CHECK(fabs(x-(15+2*(eastx-60)))<2 && fabs(y-2*(easty-15))<2);
  clear(r);
  CHECK(cast_shadow_begin(&s,r,clip,1,1,1,0.3,0.4,0.625));
  CHECK(cast_shadow_draw(&s,1,body,24,44,12,40,d,0)); CHECK(cast_shadow_draw(&s,1,body,24,44,12,40,d,0));
  CHECK(cast_shadow_end(&s,ground,160,120,0,0,1));
  int darkest=200; for(int j=0;j<120;j++) for(int i=0;i<160;i++) if(red(surface,i,j)<darkest) darkest=red(surface,i,j);
  CHECK(darkest>=119 && darkest<=122); // 40% maximum, even with overlapping casters
  clear(r);s.linear=1;
  CHECK(cast_shadow_begin(&s,r,clip,1,1,1,0.3,0.4,0.625));
  CHECK(cast_shadow_draw(&s,1,body,24,44,12,40,d,0));
  CHECK(cast_shadow_draw(&s,1,body,24,44,12,40,d,0));
  CHECK(cast_shadow_end(&s,ground,160,120,0,0,1));
  int linearDarkest=200;for(int j=0;j<120;j++)for(int i=0;i<160;i++)if(red(surface,i,j)<linearDarkest)linearDarkest=red(surface,i,j);
  CHECK(linearDarkest>=158&&linearDarkest<=161); // 60% linear transmission encoded for display.
  CHECK(linearDarkest>darkest);s.linear=0;
  clear(r); memset(ground,0,sizeof ground);
  CHECK(cast_shadow_begin(&s,r,clip,1,1,1,0.3,0.4,0.625)); CHECK(cast_shadow_draw(&s,1,body,24,44,12,40,d,0));
  CHECK(cast_shadow_end(&s,ground,160,120,0,0,1)); CHECK(red(surface,90,60)==200);
  memset(ground,1,sizeof ground);
  SDL_Rect viewport={2,3,150,110}, scissor={9,11,90,80};
  SDL_RenderSetViewport(r,&viewport); SDL_RenderSetScale(r,0.75f,0.5f); SDL_RenderSetClipRect(r,&scissor);
  SDL_RenderGetViewport(r,&viewport); SDL_RenderGetClipRect(r,&scissor);
  SDL_SetRenderDrawBlendMode(r,SDL_BLENDMODE_ADD); SDL_SetRenderDrawColor(r,11,22,33,44);
  CHECK(cast_shadow_begin(&s,r,clip,1,1,1,0.3,0.4,0.625)); CHECK(cast_shadow_draw(&s,2,body,24,44,12,40,d,1));
  CHECK(!cast_shadow_draw(&s,2,body,24,513,12,40,d,0));
  CHECK(cast_shadow_end(&s,ground,160,120,0,0,1));
  SDL_Rect got; float sx,sy; SDL_RenderGetViewport(r,&got); CHECK(!memcmp(&got,&viewport,sizeof got));
  SDL_RenderGetScale(r,&sx,&sy); CHECK(sx==0.75f && sy==0.5f);
  SDL_RenderGetClipRect(r,&got); CHECK(SDL_RenderIsClipEnabled(r) && !memcmp(&got,&scissor,sizeof got));
  SDL_GetRenderDrawBlendMode(r,&bm); SDL_GetRenderDrawColor(r,&cr,&cg,&cb,&ca);
  CHECK(bm==SDL_BLENDMODE_ADD && cr==11 && cg==22 && cb==33 && ca==44 && SDL_GetRenderTarget(r)==NULL);
  clear(r);
  // A walking, recolored golfer keeps one shadow pose. Repeated animation
  // cannot exhaust preparation or switch back to the painted shadow.
  CastShadowRenderer moving={0};size_t stable_bytes=0;
  uint64_t stable=hd_art_shadow_shape_key((123u<<16)|(3u<<8),3u<<28);
  CHECK(stable!=hd_art_shadow_shape_key((124u<<16)|(3u<<8),3u<<28));
  CHECK(stable!=hd_art_shadow_shape_key((123u<<16)|(4u<<8),3u<<28));
  CHECK(stable!=hd_art_shadow_shape_key((123u<<16)|(3u<<8),8u<<28));
  for(unsigned frame=0;frame<90;frame++){
    uint64_t key=hd_art_shadow_shape_key((123u<<16)|(3u<<8)|frame,(3u<<28)|(frame*173u));
    clear(r);CHECK(cast_shadow_begin(&moving,r,clip,1,1,1,.3,.4,.625));
    CHECK(cast_shadow_draw(&moving,key,body,24,44,12,40,d,0));
    CHECK(moving.builds==(frame==0?1:0));
    CHECK(cast_shadow_end(&moving,ground,160,120,0,0,1));
    if(!frame)stable_bytes=moving.bytes;
    CHECK(moving.bytes==stable_bytes);
  }
  cast_shadow_destroy(&moving);
  for(int batch=0;batch<20;batch++) {
    CHECK(cast_shadow_begin(&s,r,clip,1,1,1,0.3,0.4,0.625));
    for(int i=0;i<4;i++) CHECK(cast_shadow_draw(&s,100+batch*4+i,body,256,256,128,240,d,0));
    CHECK(!cast_shadow_draw(&s,9000+batch,body,256,256,128,240,d,0)); // bounded new masks/frame
    CHECK(s.bytes<=CAST_SHADOW_CACHE_LIMIT);
    CHECK(cast_shadow_end(&s,ground,160,120,0,0,1));
  }
  CHECK(!cast_shadow_begin(&s,r,clip,1,0,1,0.3,0.4,0.625)); CHECK(!s.target && !s.masks && !s.bytes);
  CHECK(!cast_shadow_begin(&s,r,clip,NAN,1,1,0.3,0.4,0.625)); CHECK(!s.target);
  SDL_DestroyTexture(body); SDL_DestroyRenderer(r); SDL_FreeSurface(surface);
  volume_regressions(); trunk_continuity(); canopy_contours(); building_grounding(); SDL_Quit();
  printf("PASS cast shadows: %d checks\n",checks); return 0;
}

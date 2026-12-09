"""Actual renderer, topology, texture lifetime and original fallback contracts."""
from pathlib import Path
import subprocess
import sys

root = Path(__file__).resolve().parents[2]
out = root / 'build/joined-pot-units'
out.mkdir(parents=True, exist_ok=True)
source = r'''
#include <assert.h>
#include <stdio.h>
#define SIMGOLF_PORT_FS
#include "platform/terrain_dll.cpp"
extern "C" {
int g_map_w=5,g_map_h=5;
static int enabled;
int mods_get_int(const char *key,int def) {
 return !strcmp(key,"terrain.joined_pot_bunkers")?enabled:def;
}
int fs_resolve(const char *,char *,int,int) { return 0; }
void terrain_hd_path_tile(int,int) {}
}
static int checks;
#define CHECK(x) do { ++checks; if(!(x)) { printf("FAIL line %d: %s\n",__LINE__,#x);return 1; } } while(0)
static unsigned maskAt(int x,int y) {
 unsigned m=0;
 for(int i=0;i<8;i++) {
  Tile *n=tileAt(x+joined_pot::dx[i],y-joined_pot::dy[i]);
  if(n&&n->type==9)m|=1u<<i;
 }
 return m;
}
static float oracle(unsigned mask,float x,float y) {
 float best=20;
 for(int yy=-2;yy<=2;yy++)for(int xx=-2;xx<=2;xx++) {
  bool present=xx==0&&yy==0;
  for(int i=0;i<8;i++)if(xx==joined_pot::dx[i]&&yy==joined_pot::dy[i])present=(mask&(1u<<i))!=0;
  if(present)continue;
  float ax=fmaxf(fmaxf(xx-x,x-(xx+1)),0),ay=fmaxf(fmaxf(yy-y,y-(yy+1)),0);
  best=fminf(best,sqrtf(ax*ax+ay*ay));
 }
 return best;
}
int main() {
 for(unsigned m=0;m<256;m++) {
  CHECK(joined_pot::rotate(m,4)==m);
  CHECK(joined_pot::connected(m)==((m&0x55)!=0));
  for(int y=0;y<=16;y++)for(int x=0;x<=16;x++) {
   float u=x/16.f,v=y/16.f,d=joined_pot::distance(m,u,v);
   CHECK(fabsf(fminf(d,.4f)-fminf(oracle(m,u,v),.4f))<.00001f);
   CHECK(fabsf(d-joined_pot::distance(joined_pot::rotate(m,1),v,1-u))<.00001f);
  }
 }
 static TerrainState state;
 // Rounded shoulders merge into the actual course ground, not a square
 // patch sampled from the original single pot's grass corners.
 uint8_t material[64*64*4],ground[64*64*4],art[64*64*4];
 memset(material,200,sizeof material);memset(ground,90,sizeof ground);
 joined_pot::pixels(4|8|16,material,64,64,art,64,0,ground,64,64);
 CHECK(art[(62*64+1)*4]==90);
 CHECK(art[(62*64+1)*4+3]==255);
 // Original-style art must copy material pixels, never synthesize lighting
 // gradients or fine random noise. A fully enclosed tile is exact floor art.
 uint8_t floorArt[64*64*4];memset(floorArt,230,sizeof floorArt);
 for(unsigned mask : {255u, 4u, 4u|8u|16u}) {
  joined_pot::pixels(mask,material,64,64,art,64,0,ground,64,64,floorArt,64,64);
  for(int pixel=0;pixel<64*64;pixel++) {
   CHECK(art[pixel*4]==90 || art[pixel*4]==200 || art[pixel*4]==230);
   CHECK(mask!=255 || art[pixel*4]==230);
  }
 }
 g_inst=&state;state.w=state.h=5;buildGrid(&state);
 // Four neighboring world cells must evaluate the same contour on their
 // shared edge, even though texture coordinates and phase rotate together.
 for(unsigned pattern=0;pattern<16;pattern++)for(int r=0;r<4;r++)for(int direction=0;direction<2;direction++)for(int step=0;step<=32;step++) {
  auto sample=[r](int x,int y,float u,float v) {
   unsigned mask=maskAt(x,y);
   const float *o=kUV[0][0][r],*a=kUV[1][0][r],*b=kUV[0][1][r];
   float tu=o[0]+u*(a[0]-o[0])+v*(b[0]-o[0]);
   float tv=o[1]+u*(a[1]-o[1])+v*(b[1]-o[1]);
   float nx,ny;
   return fminf(.4f,joined_pot::contour(joined_pot::rotate(mask,-r),tu,tv,joined_pot::phase(x,y,r),&nx,&ny));
  };
  // Includes concave three-tile bends and irregular two-tile ends.
  for(int yy=1;yy<=2;yy++)for(int xx=1;xx<=2;xx++)
   tileAt(xx,yy)->type=(pattern&(1u<<((yy-1)*2+xx-1)))?9:4;
  if(tileAt(1,1)->type!=9 || tileAt(direction==0?2:1,direction==0?1:2)->type!=9)continue;
  float p=step/32.f;
  float a=direction==0?sample(1,1,1,p):sample(1,1,p,0);
  float b=direction==0?sample(2,1,0,p):sample(1,2,p,1);
  CHECK(fabsf(a-b)<.00001f);
 }
 buildGrid(&state);
 tgl::Texture original;original.w=original.h=64;original.rgba.resize(64*64*4,200);
 // The bottom-up BMP sand patch is distinct from the upper painted wall.
 for(int y=16;y<24;y++)for(int x=26;x<38;x++)
  for(int c=0;c<3;c++)original.rgba[(y*64+x)*4+c]=211;
 unsigned originalId=g_gl.createTexture(std::move(original));
 g_tex[9][0][3]=originalId;
 Tile *t=tileAt(2,2);changeType(t,9);
 enabled=1;CHECK(!joinedPotTexture(t)); // isolated original
 changeType(tileAt(3,3),9);CHECK(!joinedPotTexture(t)); // diagonal contact
 changeType(tileAt(3,2),9);
 for(int r=0;r<4;r++) {
  g_rot=r;
  unsigned id=joinedPotTexture(t);CHECK(id&&id!=originalId);
  unsigned phase=joined_pot::phase(t->x,t->y,r);
  CHECK(id==g_joinedPotTex[4][0][phase][joined_pot::rotate(maskAt(2,2),-r)]);
  // Independent production UV-table oracle: transform each world neighbor
  // vector and find its bit in screen texture coordinates.
  unsigned uvMask=0;
  for(int bit=0;bit<8;bit++)if(maskAt(2,2)&(1u<<bit)) {
   int u=joined_pot::dx[bit],v=joined_pot::dy[bit];
   float a=kUV[1][0][r][0]-kUV[0][0][r][0];
   float b=kUV[0][1][r][0]-kUV[0][0][r][0];
   float c=kUV[1][0][r][1]-kUV[0][0][r][1];
   float d=kUV[0][1][r][1]-kUV[0][0][r][1];
   for(int k=0;k<8;k++)if(joined_pot::dx[k]==a*u+b*v&&joined_pot::dy[k]==c*u+d*v)uvMask|=1u<<k;
  }
  CHECK(id==g_joinedPotTex[4][0][phase][uvMask]);
  CHECK(id==joinedPotTexture(t));
 }
 enabled=0;CHECK(!joinedPotTexture(t));
 enabled=1;changeType(tileAt(3,2),4);CHECK(!joinedPotTexture(t));
 changeType(tileAt(3,2),9);CHECK(joinedPotTexture(t));
 Tile *grass=tileAt(2,1);
 updateTransitions(grass,4);
 TerrainTri saved[8];memcpy(saved,grass->tri,sizeof saved);
 updateTransitions(grass,4,true);
 for(int i=0;i<8;i++)CHECK(grass->tri[i].frame==0);
 memcpy(grass->tri,saved,sizeof saved);
 drawTile(grass);CHECK(!memcmp(saved,grass->tri,sizeof saved));
 enabled=0;drawTile(grass);CHECK(!memcmp(saved,grass->tri,sizeof saved));enabled=1;
 // All neighbors: no internal turf/rim, even at tile corners.
 for(int y=1;y<=3;y++)for(int x=1;x<=3;x++)changeType(tileAt(x,y),9);
 tgl::Texture potFloor;potFloor.w=potFloor.h=64;potFloor.rgba.resize(64*64*4,77);
 g_tex[9][0][0]=g_gl.createTexture(std::move(potFloor));
 tgl::Texture ordinaryFloor;ordinaryFloor.w=ordinaryFloor.h=64;ordinaryFloor.rgba.resize(64*64*4,230);
 g_tex[27][0][0]=g_gl.createTexture(std::move(ordinaryFloor));
 const tgl::Texture *interior=g_gl.texture(joinedPotTexture(t));
 CHECK(interior&&interior->w==64);
 for(int i=0;i<64*64;i++)CHECK(interior->rgba[i*4]==77&&interior->rgba[i*4+3]==255);
 // Other themes lack a plain pot-sand frame: their original single-pit
 // sand patch must supply the floor, never the ordinary-bunker white sand.
 for(int theme=1;theme<4;theme++) {
  g_courseType=theme;memset(g_joinedPotTex,0,sizeof g_joinedPotTex);
  const tgl::Texture *themed=g_gl.texture(joinedPotTexture(t));CHECK(themed);
  for(int i=0;i<64*64;i++)CHECK(themed->rgba[i*4]==211);
 }
 g_courseType=0;memset(g_joinedPotTex,0,sizeof g_joinedPotTex);
 changeType(tileAt(3,1),4);CHECK(maskAt(2,2)!=255);
 const tgl::Texture *concave=g_gl.texture(joinedPotTexture(t));CHECK(concave&&concave!=interior);
 CHECK(joined_pot::distance(maskAt(2,2),.99f,.99f)<.02f);
 // The HD recorder keeps these pointers as new masks are added mid-frame.
 const tgl::Texture *held=g_gl.texture(originalId);
 for(int i=0;i<8192;i++) { tgl::Texture a;a.w=a.h=1;a.rgba.resize(4,99);g_gl.createTexture(std::move(a)); }
 CHECK(held==g_gl.texture(originalId));CHECK(held->rgba[0]==200);
 state.texturesLoaded=1;freeTextures(&state);
 for(auto &b:g_joinedPotTex)for(auto &v:b)for(auto &p:v)for(unsigned id:p)CHECK(id==0);
 CHECK(!g_gl.texture(originalId));CHECK(!joinedPotTexture(t)); // missing theme art safely falls back
 printf("PASS joined pot renderer: %d checks, 256 masks, rotation covariance, corners/interiors, repaint, fallback, stable HD pointers, cache reset\n",checks);
}
'''
p = out / 'test.cpp'
p.write_text(source)
compiler = sys.argv[1] if len(sys.argv)>1 else 'F:/dev/tools_ext/llvm/bin/clang-cl.exe'
exe = out / 'test.exe'
subprocess.run([compiler, '/nologo', '/std:c++17', '/EHsc', '/O1', '/Gy', '/D_CRT_SECURE_NO_WARNINGS', '/D_USE_MATH_DEFINES',
               '/I'+str(root/'port/src'), '/I'+str(root/'port/src/compat/msvc'),
               str(p), str(root/'port/src/platform/terrain_gl.cpp'),
               '/Fe:'+str(exe), '/link', '/OPT:REF'], cwd=out, check=True)
result = subprocess.run([str(exe)], capture_output=True, text=True, creationflags=0x08000000)
print(result.stdout, end='')
(out/'result.txt').write_text(result.stdout+result.stderr)
sys.exit(result.returncode)

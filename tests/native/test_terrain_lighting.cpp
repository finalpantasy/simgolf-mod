#include "platform/terrain_lighting.h"
#include "port/light_transfer.h"
#include "platform/terrain_gl.h"
#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <limits>
#include <vector>

static int checks;
#define REQUIRE(c) do { ++checks; if (!(c)) { std::fprintf(stderr,"FAIL line %d: %s\n",__LINE__,#c); return 1; } } while (0)
static TerrainLightingModel model() {
  TerrainLightingModel m = {};
  for (int c=0;c<3;c++) { m.ambient[c]=.18f; m.diffuse[c]=.75f; m.specular[c]=.05f; }
  m.eye[1]=.8f; m.eye[2]=.6f; m.shininess=13;
  return m;
}
static bool recorded;
static void recorder(void *,const tgl::RecordedVertex v[3],const tgl::Texture *,bool,
                     const float world[9],const float normal[9]) {
  recorded = v[0].a==1 && world[3]==.8f && normal[1]==1 && normal[4]==1;
}
static void makeTerrain(int side, std::vector<float> &verts,std::vector<float> &world,std::vector<float> &normals) {
  const int corners[6][2]={{0,0},{1,0},{0,1},{1,0},{1,1},{0,1}};
  for (int z=0;z<side;z++) for (int x=0;x<side;x++) for (const auto &corner:corners) {
    float wx=(x+corner[0])*50.0f,wz=(z+corner[1])*50.0f;
    float y=45*std::sin(wx*.003f)*std::cos(wz*.003f);
    float v[8]={200+(wx-wz)*.6f,200+(wx+wz)*.35f-y*.5f,.7f,.7f,.7f,1,(float)corner[0],(float)corner[1]};
    verts.insert(verts.end(),v,v+8);
    world.insert(world.end(),{wx,y,wz}); normals.insert(normals.end(),{0,1,0});
  }
}
int main() {
  using namespace terrain_light;
  TerrainLightingModel m=model(); Config c; c.enabled=true;
  // Leave headroom so the directional comparison tests illumination, not clipping.
  for(int i=0;i<3;i++)m.diffuse[i]=.45f;
  float up[3]={0,1,0}, slope[3]={-.7071068f,.7071068f,0}, a[3],b[3];
  c.sun[0]=.8f;c.sun[1]=.6f;c.sun[2]=0;
  shade(m,c,up,1,1,a);shade(m,c,slope,1,1,b);
  REQUIRE(a[0]>b[0]+.25f);
  c.sun[0]=-.8f;shade(m,c,slope,1,1,b);
  REQUIRE(b[0]>a[0]+.2f);
  c.shadows=true;shade(m,c,up,0,1,b);REQUIRE(b[0]<a[0]-.2f);
  c.occlusion=true;shade(m,c,up,0,.5f,a);REQUIRE(a[0]<b[0]-.08f);
  m=model();
  Config daylight;daylight.sun[0]=daylight.sun[2]=0;daylight.sun[1]=1;
  float noon[3],evening[3],night[3];shade(m,daylight,up,1,1,noon);
  for(int step=1;step<=90;step++) {
    float elevation=step*.01745329252f;
    daylight.sun[0]=std::cos(elevation);daylight.sun[1]=std::sin(elevation);
    daylight.strength=std::min(1.0f,2*daylight.sun[1]);
    shade(m,daylight,up,1,1,evening);
    REQUIRE(evening[0]>=.75f*noon[0]);
    daylight.sun[0]=-daylight.sun[0];shade(m,daylight,up,1,1,a);
    REQUIRE(std::fabs(a[0]-evening[0])<.03f); // dawn and dusk both readable
  }
  daylight.sun[0]=0;daylight.sun[1]=-1;daylight.strength=0;
  shade(m,daylight,up,1,1,night);
  REQUIRE(night[0]>.35f && night[0]<.55f*noon[0]);
  daylight.sun[0]=.94f;daylight.sun[1]=.342f;daylight.strength=.6f;daylight.shadows=true;
  shade(m,daylight,up,1,1,evening);shade(m,daylight,up,0,1,a);
  REQUIRE(evening[0]-a[0]>.15f); // fill retains a real low-sun shadow response

  Config moon;moon.sun[0]=.8f;moon.sun[1]=.6f;moon.sun[2]=0;
  moon.strength=.18f;moon.sky_day=0;
  shade(m,moon,slope,1,1,a);moon.sun[0]=-.8f;shade(m,moon,slope,1,1,b);
  REQUIRE(b[0]>a[0]+.04f); // Moon reveals terrain orientation, not just blue tint.
  REQUIRE(b[0]<noon[0] && a[0]>.15f); // Readable night without daytime fill.
  moon.strength=0;shade(m,moon,slope,1,1,a);
  REQUIRE(a[0]<b[0]);

  const int size=25;std::vector<float> heights(size*size,0);HeightField flat,ridge;
  REQUIRE(flat.assign(size,size,0,0,50,heights.data()));
  float sun[3]={.94f,.342f,0};
  REQUIRE(flat.visibility(100,0,500,sun,2)>.95f);
  for(int z=0;z<size;z++)heights[z*size+8]=150;
  REQUIRE(ridge.assign(size,size,0,0,50,heights.data()));
  REQUIRE(ridge.visibility(100,0,500,sun,2)<.05f);
  Config bakedConfig;bakedConfig.shadows=bakedConfig.occlusion=true;
  std::memcpy(bakedConfig.sun,sun,sizeof sun);ridge.bake(bakedConfig);
  float bn[3],visibility,occlusion;
  REQUIRE(ridge.lightingSample(100,500,bn,visibility,occlusion) && visibility<.05f);
  bakedConfig.sun[0]=-.94f;ridge.bake(bakedConfig);
  REQUIRE(ridge.lightingSample(100,500,bn,visibility,occlusion) && visibility>.95f);
  bakedConfig.strength=.25f;ridge.bake(bakedConfig);
  REQUIRE(ridge.lightingSample(100,500,bn,visibility,occlusion) && visibility>.95f);
  sun[0]=-.94f;REQUIRE(ridge.visibility(100,0,500,sun,2)>.95f);
  sun[0]=0;sun[1]=1;REQUIRE(ridge.visibility(100,0,500,sun,2)==1);
  sun[1]=-1;REQUIRE(ridge.visibility(100,0,500,sun,2)==0);
  REQUIRE(flat.ambient(500,0,500)==1);
  REQUIRE(ridge.ambient(350,0,500)<.95f);
  float h=-1;REQUIRE(!ridge.sample(-1,0,h));REQUIRE(!ridge.sample(0,1300,h));
  REQUIRE(ridge.sample(1200,1200,h) && h==0);
  REQUIRE(!ridge.sample(std::numeric_limits<float>::quiet_NaN(),0,h));
  REQUIRE(!ridge.assign(0,size,0,0,50,heights.data()));
  REQUIRE(!ridge.assign(size,size,0,0,0,heights.data()));
  REQUIRE(!ridge.assign(100000,size,0,0,50,heights.data()));
  for(int z=0;z<size;z++)for(int x=0;x<size;x++)heights[z*size+x]=x*10.0f;
  REQUIRE(ridge.assign(size,size,0,0,50,heights.data()));
  float normal[3];REQUIRE(ridge.smoothNormal(500,500,normal));
  REQUIRE(normal[0]<-.19f && normal[1]>.97f);
  heights[12*size+12]=std::numeric_limits<float>::quiet_NaN();
  REQUIRE(ridge.assign(size,size,0,0,50,heights.data()));
  REQUIRE(!ridge.sample(600,600,h));
  std::vector<float> isolated(9,std::numeric_limits<float>::quiet_NaN());
  isolated[4]=0;HeightField incomplete;
  REQUIRE(incomplete.assign(3,3,0,0,50,isolated.data()));incomplete.bake(bakedConfig);
  REQUIRE(!incomplete.lightingSample(50,50,bn,visibility,occlusion)); // source normal fallback

  std::vector<float> vertices,world,normals;makeTerrain(4,vertices,world,normals);
  int n=(int)vertices.size()/8;int32_t batch[5]={0,n,0,17,2};
  std::vector<float> original=vertices;
  terrain_lighting_set(0,1,1,2,1,1,0,1);
  unsigned disabled=terrain_lighting_revision();
  terrain_lighting_sky(0);terrain_lighting_set(1,1,1,1,1,1,0,.18f);
  unsigned moon_revision=terrain_lighting_revision();
  terrain_lighting_sky(1);terrain_lighting_set(1,1,1,1,1,1,0,.18f);
  REQUIRE(terrain_lighting_revision()!=moon_revision);
  terrain_lighting_sky(-1);terrain_lighting_set(0,1,1,2,1,1,0,1);
  disabled=terrain_lighting_revision();
  REQUIRE(!terrain_lighting_rebuild(vertices.data(),world.data(),normals.data(),n,batch,1,&m,1));
  REQUIRE(vertices==original);
  terrain_lighting_set(0,0,0,0,0,1,0,0);
  REQUIRE(disabled==terrain_lighting_revision());
  terrain_lighting_set(1,1,1,1,1,1,0,1);
  REQUIRE(terrain_lighting_enabled());unsigned enabled=terrain_lighting_revision();
  terrain_lighting_set(1,1,1,1,1.00001f,1,0,1);
  REQUIRE(enabled==terrain_lighting_revision());
  REQUIRE(terrain_lighting_rebuild(vertices.data(),world.data(),normals.data(),n,batch,1,&m,1));
  REQUIRE(terrain_lighting_vertex_count()>n);
  REQUIRE(terrain_lighting_batches()[1]==terrain_lighting_vertex_count());
  REQUIRE(vertices==original);
  std::vector<float> first(terrain_lighting_vertices(),terrain_lighting_vertices()+terrain_lighting_vertex_count()*8);
  for(float value:first)REQUIRE(std::isfinite(value));
  terrain_lighting_set(1,1,1,1,-1,1,0,1);
  REQUIRE(enabled!=terrain_lighting_revision());
  REQUIRE(terrain_lighting_rebuild(vertices.data(),world.data(),normals.data(),n,batch,1,&m,1));
  REQUIRE(std::memcmp(first.data(),terrain_lighting_vertices(),first.size()*sizeof(float))!=0);
  batch[4]=8;REQUIRE(terrain_lighting_rebuild(vertices.data(),world.data(),normals.data(),n,batch,1,&m,2));
  REQUIRE(terrain_lighting_vertex_count()==n);
  REQUIRE(std::memcmp(original.data(),terrain_lighting_vertices(),original.size()*sizeof(float))==0);
  batch[0]=-1;REQUIRE(!terrain_lighting_rebuild(vertices.data(),world.data(),normals.data(),n,batch,1,&m,3));
  batch[0]=0;batch[1]=n+3;REQUIRE(!terrain_lighting_rebuild(vertices.data(),world.data(),normals.data(),n,batch,1,&m,3));
  batch[1]=n;vertices[0]=std::numeric_limits<float>::infinity();
  REQUIRE(!terrain_lighting_rebuild(vertices.data(),world.data(),normals.data(),n,batch,1,&m,3));vertices=original;
  terrain_lighting_set(1,1,1,1,0,0,0,1);REQUIRE(!terrain_lighting_enabled());

  // Recorder metadata addition must not change the software render's pixels.
  uint16_t before[64*64]={},after[64*64]={};tgl::Context gl;
  gl.setTarget(before,64,64,64);gl.viewport(0,0,64,64);gl.cullFace=false;
  tgl::Vertex va={{-.8f,-.8f,0},{0,1,0},{0,0}};
  tgl::Vertex vb={{.8f,-.8f,0},{0,1,0},{1,0}},vc={{0,.8f,0},{0,1,0},{.5f,1}};
  gl.triangle(va,vb,vc);gl.setTarget(after,64,64,64);gl.setRecorder(recorder,nullptr,true);
  terrain_lighting_set(0,0,0,0,0,1,0,1);gl.triangle(va,vb,vc);
  REQUIRE(recorded);REQUIRE(std::memcmp(before,after,sizeof before)==0);
  REQUIRE(std::count_if(before,before+64*64,[](uint16_t pixel){return pixel!=0;})>1000);

  // Vertical face uses source normals, even when heightfield neighbours exist.
  float wallVertices[24]={0,0,.7f,.7f,.7f,1,0,0, 40,0,.7f,.7f,.7f,1,1,0, 0,40,.7f,.7f,.7f,1,0,1};
  float wallWorld[9]={0,0,0, 0,100,0, 0,0,100},wallNormals[9]={1,0,0,1,0,0,1,0,0};
  int32_t wallBatch[5]={0,3,0,1,0};terrain_lighting_set(1,0,0,1,1,1,0,1);
  REQUIRE(terrain_lighting_rebuild(wallVertices,wallWorld,wallNormals,3,wallBatch,1,&m,4));
  Config wallConfig;wallConfig.sun[0]=wallConfig.sun[1]=.7071068f;wallConfig.sun[2]=0;
  float wallNormal[3]={1,0,0};shade(m,wallConfig,wallNormal,1,1,a);
  REQUIRE(std::fabs(terrain_lighting_vertices()[2]-a[0])<.003f);

  // Actual microtriangle stream darkens the receiver behind the ridge.
  vertices.clear();world.clear();normals.clear();makeTerrain(24,vertices,world,normals);
  n=(int)vertices.size()/8;batch[1]=n;batch[4]=2;
  for(int i=0;i<n;i++) {
    float *p=world.data()+(size_t)i*3;
    p[1]=p[0]==400?150.0f:0.0f;
    vertices[(size_t)i*8+1]=200+(p[0]+p[2])*.35f-p[1]*.5f;
  }
  terrain_lighting_set(1,0,0,1,.94f,.342f,0,1);
  REQUIRE(terrain_lighting_rebuild(vertices.data(),world.data(),normals.data(),n,batch,1,&m,20));
  auto receiver=[]() {
    const float *data=terrain_lighting_vertices();
    for(int i=0;i<terrain_lighting_vertex_count();i++)
      if(std::fabs(data[(size_t)i*8]+40)<.001f && std::fabs(data[(size_t)i*8+1]-410)<.001f)
        return data[(size_t)i*8+2];
    return -1.0f;
  };
  float unshadowed=receiver();REQUIRE(unshadowed>.3f);
  terrain_lighting_set(1,1,0,1,.94f,.342f,0,1);
  REQUIRE(terrain_lighting_rebuild(vertices.data(),world.data(),normals.data(),n,batch,1,&m,20));
  REQUIRE(receiver()<unshadowed-.1f && receiver()>.1f);
  terrain_lighting_set(1,1,0,1,-.94f,.342f,0,1);
  REQUIRE(terrain_lighting_rebuild(vertices.data(),world.data(),normals.data(),n,batch,1,&m,20));
  REQUIRE(receiver()>unshadowed-.01f);
  // Over-budget input is rejected before any pointer access or allocation.
  REQUIRE(!terrain_lighting_rebuild(wallVertices,wallWorld,wallNormals,750001,wallBatch,1,&m,21));

  vertices.clear();world.clear();normals.clear();makeTerrain(48,vertices,world,normals);
  n=(int)vertices.size()/8;batch[1]=n;batch[4]=2;
  terrain_lighting_set(1,1,1,1,.94f,.342f,0,1);
  auto t0=std::chrono::steady_clock::now();
  REQUIRE(terrain_lighting_rebuild(vertices.data(),world.data(),normals.data(),n,batch,1,&m,5));
  double ms=std::chrono::duration<double,std::milli>(std::chrono::steady_clock::now()-t0).count();
  t0=std::chrono::steady_clock::now();
  REQUIRE(terrain_lighting_rebuild(vertices.data(),world.data(),normals.data(),n,batch,1,&m,5));
  double repeat=std::chrono::duration<double,std::milli>(std::chrono::steady_clock::now()-t0).count();
  int medium_vertices=terrain_lighting_vertex_count();
  terrain_lighting_set(1,1,1,2,.94f,.342f,0,1);
  for(int i=0;i<n;i++) { vertices[(size_t)i*8]*=100;vertices[(size_t)i*8+1]*=100; }
  REQUIRE(terrain_lighting_rebuild(vertices.data(),world.data(),normals.data(),n,batch,1,&m,5));
  REQUIRE(terrain_lighting_vertex_count()<=750000);
  REQUIRE(terrain_lighting_vertex_count()==n*49); // global budget caps nominal 8x8 to 7x7
  terrain_light::Config colored;colored.enabled=true;colored.sky_day=1;colored.sun[1]=1;
  float base[3],fill[3],occluded[3];
  terrain_light::shade(m,colored,up,1,1,base);colored.ambient_fill=.7f;
  terrain_light::shade(m,colored,up,1,1,fill);colored.occlusion=true;
  terrain_light::shade(m,colored,up,1,.4f,occluded);
  REQUIRE(fill[0]>base[0]&&fill[1]>base[1]&&fill[2]>base[2]);
  REQUIRE(fill[2]-base[2]>fill[0]-base[0]);REQUIRE(occluded[0]<fill[0]);
  float previous=-1;
  for(int i=0;i<=10000;i++){
    float x=i/10000.f,encoded=light_display_encode(x);
    float reference=x<=.0031308f?12.92f*x:1.055f*std::pow(x,1/2.4f)-.055f;
    REQUIRE(std::fabs(encoded-reference)<.002f);REQUIRE(encoded>=previous);previous=encoded;
  }
  REQUIRE(light_display_encode(NAN)==0&&light_display_encode(-INFINITY)==0);
  REQUIRE(light_display_encode(INFINITY)==1&&light_display_encode(0)==0&&light_display_encode(1)==1);
  colored.occlusion=true;colored.linear=false;shade(m,colored,up,.3f,.4f,base);
  colored.linear=true;shade(m,colored,up,.3f,.4f,fill);
  for(int c=0;c<3;c++)REQUIRE(fill[c]>base[c]&&fill[c]<1);
  terrain_lighting_linear(0);terrain_lighting_set(1,1,1,1,1,.4f,0,1);auto linearRevision=terrain_lighting_revision();
  terrain_lighting_linear(1);terrain_lighting_set(1,1,1,1,1,.4f,0,1);REQUIRE(terrain_lighting_revision()>linearRevision);
  terrain_lighting_linear(0);
  terrain_lighting_ambient(0);terrain_lighting_set(1,1,1,1,1,.4f,0,1);auto fillRevision=terrain_lighting_revision();
  terrain_lighting_ambient(.7f);terrain_lighting_set(1,1,1,1,1,.4f,0,1);REQUIRE(terrain_lighting_revision()>fillRevision);
  std::printf("PASS: %d terrain lighting checks; flat/occluder, slope/sun, AO, walls, off identity, metadata, invalid data, cache invalidation and memory budget; medium 24x24 tiles %d -> %d vertices, %.2f ms initial / %.2f ms reused field; pathological high capped at %d vertices\n",checks,n,medium_vertices,ms,repeat,terrain_lighting_vertex_count());
  return 0;
}

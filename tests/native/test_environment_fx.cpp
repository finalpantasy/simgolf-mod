#include <windows.h>
#include <intrin.h>
#define CINTERFACE
#define COBJMACROS
#define D3D11_NO_HELPERS
#include <d3d11.h>
#include "port/environment_fx.h"
#include "port/environment_view.h"
#include "port/sprite_alpha.h"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <vector>

#undef main

static int checks;
#define CHECK(condition) do { \
  ++checks; \
  if (!(condition)) { \
    std::fprintf(stderr, "FAIL line %d: %s (%s)\n", __LINE__, #condition, SDL_GetError()); \
    std::exit(1); \
  } \
} while (0)

static Uint32 pixel(SDL_Surface *surface, int x, int y) {
  Uint32 value = 0;
  std::memcpy(&value, (Uint8 *)surface->pixels + y * surface->pitch + x * 4, sizeof value);
  return value;
}

static void clear(SDL_Renderer *renderer, Uint8 r, Uint8 g, Uint8 b) {
  SDL_RenderSetClipRect(renderer, nullptr);
  SDL_SetRenderDrawBlendMode(renderer, SDL_BLENDMODE_NONE);
  SDL_SetRenderDrawColor(renderer, r, g, b, 255);
  CHECK(SDL_RenderClear(renderer) == 0);
}

static int max_neighbor_jump(const std::vector<Uint32> &image,int width,SDL_Rect region) {
  int largest=0;
  for(int y=region.y+1;y<region.y+region.h;y++)for(int x=region.x+1;x<region.x+region.w;x++) {
    Uint32 a=image[(size_t)y*width+x];
    for(int offset:{1,width}) {
      Uint32 b=image[(size_t)y*width+x-offset];
      for(int shift:{0,8,16}) {
        int jump=std::abs(int((a>>shift)&255)-int((b>>shift)&255));
        if(jump>largest)largest=jump;
      }
    }
  }
  return largest;
}

static int count_changed(SDL_Surface *surface, const std::vector<Uint32> &before,
                         SDL_Rect region, Uint32 background) {
  int changed = 0;
  for (int y = region.y; y < region.y + region.h; ++y) {
    for (int x = region.x; x < region.x + region.w; ++x) {
      size_t i = (size_t)y * surface->w + x;
      if (pixel(surface, x, y) != before[i] && pixel(surface, x, y) != background) ++changed;
    }
  }
  return changed;
}

static void snapshot(SDL_Surface *surface, std::vector<Uint32> &out) {
  out.resize((size_t)surface->w * surface->h);
  for (int y = 0; y < surface->h; ++y)
    for (int x = 0; x < surface->w; ++x)
      out[(size_t)y * surface->w + x] = pixel(surface, x, y);
}

static bool bright_moon_pixel(Uint32 value) {
  return ((value >> 16) & 0xff) >= 120 && ((value >> 8) & 0xff) >= 120 && (value & 0xff) >= 120;
}

static SDL_Rect moon_core_bounds(const std::vector<Uint32> &image, int width, int height,
                                 SDL_Rect clip) {
  const double center_x = clip.x + clip.w * 0.80;
  const double center_y = clip.y + clip.h * 0.18;
  const int search_radius = 4;
  int seed_x = -1, seed_y = -1;
  double seed_distance = 1.0e9;
  for (int y = (int)std::floor(center_y) - search_radius;
       y <= (int)std::floor(center_y) + search_radius; ++y) {
    for (int x = (int)std::floor(center_x) - search_radius;
         x <= (int)std::floor(center_x) + search_radius; ++x) {
      if (x < clip.x || y < clip.y || x >= clip.x + clip.w || y >= clip.y + clip.h ||
          x < 0 || y < 0 || x >= width || y >= height ||
          !bright_moon_pixel(image[(size_t)y * width + x])) continue;
      const double dx = x + 0.5 - center_x;
      const double dy = y + 0.5 - center_y;
      const double distance = dx * dx + dy * dy;
      if (distance < seed_distance) {
        seed_distance = distance;
        seed_x = x;
        seed_y = y;
      }
    }
  }
  if (seed_x < 0) return SDL_Rect{0, 0, 0, 0};

  int left = seed_x, right = seed_x, top = seed_y, bottom = seed_y;
  std::vector<uint8_t> seen(image.size(), 0);
  std::vector<int> queue = {seed_y * width + seed_x};
  seen[(size_t)queue[0]] = 1;
  for (size_t i = 0; i < queue.size(); ++i) {
    const int x = queue[i] % width;
    const int y = queue[i] / width;
    if (x < left) left = x;
    if (x > right) right = x;
    if (y < top) top = y;
    if (y > bottom) bottom = y;
    for (int oy = -1; oy <= 1; ++oy) {
      for (int ox = -1; ox <= 1; ++ox) {
        const int nx = x + ox, ny = y + oy;
        if ((!ox && !oy) || nx < clip.x || ny < clip.y || nx >= clip.x + clip.w ||
            ny >= clip.y + clip.h || nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const size_t index = (size_t)ny * width + nx;
        if (!seen[index] && bright_moon_pixel(image[index])) {
          seen[index] = 1;
          queue.push_back(ny * width + nx);
        }
      }
    }
  }
  return SDL_Rect{left, top, right - left + 1, bottom - top + 1};
}

static void check_moon_aspect(SDL_Rect bounds, int width, int height) {
  const int shorter_side = width < height ? width : height;
  CHECK(bounds.w >= 3 && bounds.h >= 3);
  CHECK(std::abs(bounds.w - bounds.h) <= 2);
  CHECK(bounds.w <= shorter_side / 6 && bounds.h <= shorter_side / 6);
}

static void test_sdl_moon_aspect() {
  const int dimensions[][2] = {{320, 180}, {320, 240}};
  for (int i = 0; i < 2; ++i) {
    const int width = dimensions[i][0], height = dimensions[i][1];
    SDL_Surface *surface = SDL_CreateRGBSurfaceWithFormat(0, width, height, 32, SDL_PIXELFORMAT_ARGB8888);
    CHECK(surface != nullptr);
    SDL_Renderer *renderer = SDL_CreateSoftwareRenderer(surface);
    CHECK(renderer != nullptr);
    std::vector<uint8_t> sky_pixels((size_t)width * height, 255);
    EnvironmentFxReceiver receiver = {sky_pixels.data(), width, height, width, (uint64_t)(20 + i), 0, 0, 1.0};
    WeatherState weather = {};
    weather.enabled = 1;
    weather.night = 1.0;
    EnvironmentFxState *fx = nullptr;
    clear(renderer, 8, 12, 20);
    environment_fx_draw(&fx, renderer, SDL_Rect{0, 0, width, height}, &receiver, &weather,
                        0.0, 0.0, 1.0, 3, 0, 1, 0, 0);
    std::vector<Uint32> image;
    snapshot(surface, image);
    check_moon_aspect(moon_core_bounds(image, width, height, SDL_Rect{0, 0, width, height}), width, height);
    environment_fx_destroy(&fx);
    SDL_DestroyRenderer(renderer);
    SDL_FreeSurface(surface);
  }
  std::printf("PASS SDL moon aspect fixture: circular at 16:9 and 4:3\n");
}

static uint64_t image_energy(SDL_Surface *surface, const std::vector<Uint32> &reference) {
  uint64_t energy = 0;
  for (int y = 0; y < surface->h; ++y) {
    for (int x = 0; x < surface->w; ++x) {
      Uint8 r0, g0, b0, a0, r1, g1, b1, a1;
      Uint32 before = reference[(size_t)y * surface->w + x];
      Uint32 after = pixel(surface, x, y);
      SDL_GetRGBA(before, surface->format, &r0, &g0, &b0, &a0);
      SDL_GetRGBA(after, surface->format, &r1, &g1, &b1, &a1);
      energy += (uint64_t)std::abs((int)r1 - r0) + (uint64_t)std::abs((int)g1 - g0) +
                (uint64_t)std::abs((int)b1 - b0);
    }
  }
  return energy;
}

static int changed_pixels(SDL_Surface *surface, const std::vector<Uint32> &reference, SDL_Rect region) {
  int count = 0;
  for (int y = region.y; y < region.y + region.h; ++y)
    for (int x = region.x; x < region.x + region.w; ++x)
      if (pixel(surface, x, y) != reference[(size_t)y * surface->w + x]) ++count;
  return count;
}

struct GpuSnapshot {
  ID3D11VertexShader *vs = nullptr;
  ID3D11PixelShader *ps = nullptr;
  ID3D11InputLayout *layout = nullptr;
  ID3D11Buffer *ps_cb = nullptr;
  ID3D11ShaderResourceView *ps_srv = nullptr;
  ID3D11BlendState *blend = nullptr;
  ID3D11DepthStencilState *depth = nullptr;
  ID3D11RasterizerState *raster = nullptr;
  ID3D11RenderTargetView *targets[D3D11_SIMULTANEOUS_RENDER_TARGET_COUNT] = {};
  ID3D11DepthStencilView *depth_target = nullptr;
  D3D11_PRIMITIVE_TOPOLOGY topology = D3D11_PRIMITIVE_TOPOLOGY_UNDEFINED;
  UINT sample_mask = 0;
  UINT stencil_ref = 0;
  UINT viewport_count = D3D11_VIEWPORT_AND_SCISSORRECT_OBJECT_COUNT_PER_PIPELINE;
  UINT scissor_count = D3D11_VIEWPORT_AND_SCISSORRECT_OBJECT_COUNT_PER_PIPELINE;
  D3D11_VIEWPORT viewports[D3D11_VIEWPORT_AND_SCISSORRECT_OBJECT_COUNT_PER_PIPELINE] = {};
  D3D11_RECT scissors[D3D11_VIEWPORT_AND_SCISSORRECT_OBJECT_COUNT_PER_PIPELINE] = {};
  FLOAT blend_factor[4] = {};
};

static void capture_gpu(ID3D11DeviceContext *context, GpuSnapshot *snapshot) {
  ID3D11DeviceContext_VSGetShader(context, &snapshot->vs, nullptr, nullptr);
  ID3D11DeviceContext_PSGetShader(context, &snapshot->ps, nullptr, nullptr);
  ID3D11DeviceContext_IAGetInputLayout(context, &snapshot->layout);
  ID3D11DeviceContext_IAGetPrimitiveTopology(context, &snapshot->topology);
  ID3D11DeviceContext_PSGetConstantBuffers(context, 0, 1, &snapshot->ps_cb);
  ID3D11DeviceContext_PSGetShaderResources(context, 0, 1, &snapshot->ps_srv);
  ID3D11DeviceContext_OMGetBlendState(context, &snapshot->blend, snapshot->blend_factor, &snapshot->sample_mask);
  ID3D11DeviceContext_OMGetDepthStencilState(context, &snapshot->depth, &snapshot->stencil_ref);
  ID3D11DeviceContext_RSGetState(context, &snapshot->raster);
  ID3D11DeviceContext_OMGetRenderTargets(context, D3D11_SIMULTANEOUS_RENDER_TARGET_COUNT,
                                         snapshot->targets, &snapshot->depth_target);
  ID3D11DeviceContext_RSGetViewports(context, &snapshot->viewport_count, snapshot->viewports);
  ID3D11DeviceContext_RSGetScissorRects(context, &snapshot->scissor_count, snapshot->scissors);
}

static void release_gpu(GpuSnapshot *snapshot) {
#define RELEASE_GPU(p) do { if ((p)) { (p)->lpVtbl->Release(p); (p) = nullptr; } } while (0)
  RELEASE_GPU(snapshot->vs);
  RELEASE_GPU(snapshot->ps);
  RELEASE_GPU(snapshot->layout);
  RELEASE_GPU(snapshot->ps_cb);
  RELEASE_GPU(snapshot->ps_srv);
  RELEASE_GPU(snapshot->blend);
  RELEASE_GPU(snapshot->depth);
  RELEASE_GPU(snapshot->raster);
  for (ID3D11RenderTargetView *&target : snapshot->targets) RELEASE_GPU(target);
  RELEASE_GPU(snapshot->depth_target);
#undef RELEASE_GPU
}

static void read_target_pixels(SDL_Renderer *renderer, int width, int height,
                               std::vector<Uint32> *pixels) {
  pixels->resize((size_t)width * height);
  SDL_Rect region = {0, 0, width, height};
  CHECK(SDL_RenderReadPixels(renderer, &region, SDL_PIXELFORMAT_ARGB8888,
                             pixels->data(), width * (int)sizeof(Uint32)) == 0);
}

static uint64_t image_energy(const std::vector<Uint32> &image,
                             const std::vector<Uint32> &reference) {
  uint64_t energy = 0;
  for (size_t i = 0; i < image.size(); ++i) {
    energy += (uint64_t)std::abs((int)((image[i] >> 16) & 0xff) - (int)((reference[i] >> 16) & 0xff));
    energy += (uint64_t)std::abs((int)((image[i] >> 8) & 0xff) - (int)((reference[i] >> 8) & 0xff));
    energy += (uint64_t)std::abs((int)(image[i] & 0xff) - (int)(reference[i] & 0xff));
  }
  return energy;
}

static int changed_pixels(const std::vector<Uint32> &image,
                          const std::vector<Uint32> &reference,
                          int width, SDL_Rect region) {
  int count = 0;
  for (int y = region.y; y < region.y + region.h; ++y)
    for (int x = region.x; x < region.x + region.w; ++x)
      if (image[(size_t)y * width + x] != reference[(size_t)y * width + x]) ++count;
  return count;
}

static void check_gpu_state_restored(const GpuSnapshot &before, const GpuSnapshot &after) {
  CHECK(before.vs == after.vs && before.ps == after.ps && before.layout == after.layout);
  CHECK(before.topology == after.topology && before.ps_cb == after.ps_cb && before.ps_srv == after.ps_srv);
  CHECK(before.blend == after.blend && before.depth == after.depth && before.raster == after.raster);
  CHECK(before.depth_target == after.depth_target && before.sample_mask == after.sample_mask &&
        before.stencil_ref == after.stencil_ref);
  CHECK(std::memcmp(before.targets, after.targets, sizeof before.targets) == 0);
  CHECK(before.viewport_count == after.viewport_count && before.scissor_count == after.scissor_count);
  CHECK(std::memcmp(before.viewports, after.viewports, before.viewport_count * sizeof(D3D11_VIEWPORT)) == 0);
  CHECK(std::memcmp(before.scissors, after.scissors, before.scissor_count * sizeof(D3D11_RECT)) == 0);
  CHECK(std::memcmp(before.blend_factor, after.blend_factor, sizeof before.blend_factor) == 0);
}


// A fixed world point must sample the same weather coordinates through camera
// steps, sub-tile offsets, output sizes and the existing zoom glide transform.
static void test_environment_view() {
  int cases=0;
  const double axes[4][4]={{-8,5,-8,-5},{8,5,-8,5},{8,-5,8,5},{-8,-5,8,-5}};
  for (int rot=0;rot<4;++rot) for(int zoom: {1,2,4,8})
  for(double output: {.75,1.0,1.5,3.0}) for(double stretch: {.5,1.0,1.75})
  for(int step: {-2,0,3}) {
    HdUiCamera cam={};cam.x=21+step;cam.y=18-step;cam.zoom=zoom;
    cam.ax=axes[rot][0]*zoom;cam.ay=axes[rot][1]*zoom;
    cam.bx=axes[rot][2]*zoom;cam.by=axes[rot][3]*zoom;
    cam.ox=step*3;cam.oy=-step*2;
    double tx=17.25-step,ty=-8.5+step;
    EnvironmentView v=environment_view_camera(&cam,1280,720,output,stretch,tx,ty);
    // Forward projection of world tile(20,19), including the renderer's
    // source centre and live content transform. Weather must invert it.
    double px=640+(cam.x-20)*cam.ax+(cam.y-19)*cam.bx+cam.ox;
    double py=360+(cam.x-20)*cam.ay+(cam.y-19)*cam.by+cam.oy;
    double x=(px*stretch+tx)*output/v.scale+v.x;
    double y=(py*stretch+ty)*output/v.scale+v.y;
    CHECK(std::fabs(x+4*(20*axes[rot][0]+19*axes[rot][2]))<1e-9);
    CHECK(std::fabs(y+4*(20*axes[rot][1]+19*axes[rot][3]))<1e-9);
    ++cases;
  }
  std::printf("PASS weather view: %d fixed-world pan/zoom/rotation/scale/glide cases\n",cases);
}

static void test_black_background_scene_flash(SDL_Renderer *renderer, int gpu) {
  std::vector<uint8_t> mask(64*64);
  for(int y=0;y<64;++y)for(int x=0;x<64;++x)mask[y*64+x]=x<16?255:x<32?64:x<48?127:0;
  EnvironmentFxReceiver receiver={mask.data(),64,64,64,991,0,0,1};
  WeatherState weather={};weather.enabled=1;weather.black_background=1;
  EnvironmentFxState *fx=nullptr;
  environment_fx_draw(&fx,renderer,SDL_Rect{0,0,64,64},&receiver,&weather,0,0,1,2,0,1,0,gpu);
  const auto paint=[&](){
    clear(renderer,0,0,0);
    const Uint8 colors[3][3]={{30,70,25},{65,90,40},{170,160,150}};
    for(int i=0;i<3;++i){SDL_Rect r={16+i*16,0,16,64};SDL_SetRenderDrawColor(renderer,colors[i][0],colors[i][1],colors[i][2],255);CHECK(SDL_RenderFillRect(renderer,&r)==0);}
  };
  weather.seconds=30.25;weather.night=1;weather.cloud=1;weather.rain=1;weather.storm=1;
  weather.strike_age=.08;weather.event_id=0x13579bdf;
  paint();environment_fx_draw(&fx,renderer,SDL_Rect{0,0,64,64},&receiver,&weather,0,0,1,2,0,1,0,gpu);
  std::vector<Uint32> before,flash,reduced;
  read_target_pixels(renderer,64,64,&before);
  weather.lightning=.30;
  paint();environment_fx_draw(&fx,renderer,SDL_Rect{0,0,64,64},&receiver,&weather,0,0,1,2,0,1,0,gpu);
  read_target_pixels(renderer,64,64,&flash);
  EnvironmentFxStatus status={};environment_fx_get_status(fx,&status);
  CHECK(status.backend==(gpu?ENVIRONMENT_FX_BACKEND_D3D11:ENVIRONMENT_FX_BACKEND_SDL));
  paint();environment_fx_draw(&fx,renderer,SDL_Rect{0,0,64,64},&receiver,&weather,0,0,1,2,0,1,1,gpu);
  read_target_pixels(renderer,64,64,&reduced);
  long normal[2]={0,0},low[2]={0,0};
  for(int y=0;y<64;++y)for(int x=0;x<64;++x){
    size_t p=y*64+x;
    if(x<16) { CHECK((before[p]&0xffffff)==0);CHECK((flash[p]&0xffffff)==0);CHECK((reduced[p]&0xffffff)==0); }
    else if(x>=48) { CHECK(before[p]==0xffaaa096U);CHECK(flash[p]==before[p]);CHECK(reduced[p]==before[p]); }
    else {int k=x<32?0:1;normal[k]+=int((flash[p]>>16)&255)-int((before[p]>>16)&255);low[k]+=int((reduced[p]>>16)&255)-int((before[p]>>16)&255);}
  }
  CHECK(normal[0]>8*1024 && normal[1]>8*1024); // Both object sprites and terrain visibly brighten.
  CHECK(low[0]>0 && low[1]>0 && low[0]*2<normal[0] && low[1]*2<normal[1]);
  environment_fx_destroy(&fx);
  std::printf("PASS %s black background under rain/clouds/night/flash; objects+ground lit; UI untouched\n",gpu?"D3D":"SDL");
}

static void test_wet_surfaces(SDL_Renderer *r,int gpu) {
  std::vector<uint8_t> mask(64*64);
  for(int y=0;y<64;++y)for(int x=0;x<64;++x)mask[y*64+x]=x<16?255:x<32?64:x<48?127:160;
  EnvironmentFxReceiver receiver={mask.data(),64,64,64,8881,0,0,1};
  WeatherState w={};w.enabled=1;w.black_background=1;w.seconds=21.3;
  EnvironmentFxState *fx=nullptr;
  const auto paint=[&](){clear(r,0,0,0);SDL_SetRenderDrawBlendMode(r,SDL_BLENDMODE_NONE);
    const Uint8 c[3][3]={{155,151,145},{77,125,60},{30,98,150}};
    for(int i=0;i<3;++i){SDL_Rect box={16+i*16,0,16,64};SDL_SetRenderDrawColor(r,c[i][0],c[i][1],c[i][2],255);CHECK(SDL_RenderFillRect(r,&box)==0);}
  };
  const auto frame=[&](std::vector<Uint32> &pixels){paint();environment_fx_draw(&fx,r,SDL_Rect{0,0,64,64},&receiver,&w,0,0,1,2,0,0,0,gpu);read_target_pixels(r,64,64,&pixels);};
  std::vector<Uint32> dry,wet,off,on;frame(dry);frame(dry);
  w.wetness=.95;w.puddles=.8;frame(wet);
  long hard=0,grass=0;
  for(int y=0;y<64;++y)for(int x=0;x<64;++x){int p=y*64+x;
    if(x<16){CHECK((wet[p]&0xffffff)==0);continue;}
    if(x<32)hard+=int((dry[p]>>8)&255)-int((wet[p]>>8)&255);
    else if(x<48)grass+=int((dry[p]>>8)&255)-int((wet[p]>>8)&255);
  }
  CHECK(hard>5*1024&&grass>5*1024);
  w.wetness=0;w.puddles=0;frame(off);CHECK(off==dry);
  if(gpu){
    w.readability=.8;frame(on);
    for(int y=0;y<64;++y)for(int x=0;x<64;++x){int p=y*64+x;
      if(x<16)CHECK(on[p]==dry[p]);
      else CHECK(((on[p]>>8)&255)>((dry[p]>>8)&255));
    }
    w.readability=0;frame(off);CHECK(off==dry);
  }
  // Compare only the impact switch at identical rain/time, so falling drops
  // cannot be mistaken for splashes. Background and object pixels stay equal.
  int ground_hits=0,water_hits=0;
  w.rain=1;
  for(int i=0;i<20;++i){w.seconds=20+i*.071;w.impact_strength=0;frame(off);w.impact_strength=1;frame(on);
    for(int y=0;y<64;++y)for(int x=0;x<64;++x){int p=y*64+x;
      if(x<16)CHECK((on[p]&0xffffff)==0);
      else if(x<32)CHECK(on[p]==off[p]);
      else if(on[p]!=off[p]){if(x<48)++ground_hits;else++water_hits;}
    }
  }
  std::printf("Impact counts %s: %d ground, %d water\n",gpu?"D3D":"SDL",ground_hits,water_hits);
  CHECK(ground_hits>10&&water_hits>20);
  w.rain=0;w.impact_strength=0;w.wetness=.7;w.puddles=.3;int haze_pixels=0;
  for(int i=0;i<5;++i){w.seconds=20+i*5;w.evaporation=0;frame(off);w.evaporation=.2;frame(on);
    for(int y=0;y<64;++y)for(int x=0;x<64;++x){int p=y*64+x;
      if(gpu){if(x<32||x>=48)CHECK(on[p]==off[p]);else if(on[p]!=off[p])++haze_pixels;}
    }
  }
  if(gpu)CHECK(haze_pixels>0);
  environment_fx_destroy(&fx);
  std::printf("PASS %s wet material/dry restoration, %d land impacts, %d water ripples, %d drying haze pixels\n",gpu?"D3D":"SDL",ground_hits,water_hits,haze_pixels);
}

static void test_terrain_features(SDL_Renderer *r,int gpu){
  EnvironmentFxState *fx=nullptr;std::vector<uint8_t> mask(4096,127),features(4096*3);
  for(int y=0;y<64;y++)for(int x=0;x<64;x++){size_t p=y*64+x;if(x<8)mask[p]=255;features[p*3]=136;features[p*3+1]=255;features[p*3+2]=254;}
  EnvironmentFxReceiver receiver={mask.data(),64,64,64,4001,0,0,1,features.data()};
  WeatherState w={};w.enabled=1;w.black_background=1;w.wetness=1;w.material_wetness=1;w.light_strength=1;
  w.eye[1]=w.light[1]=.6;w.eye[2]=.8;w.light[2]=-.8;
  auto paint=[&](){clear(r,0,0,0);SDL_SetRenderDrawColor(r,100,100,100,255);SDL_Rect box={8,0,56,64};CHECK(SDL_RenderFillRect(r,&box)==0);SDL_RenderFlush(r);};
  auto frame=[&](std::vector<Uint32>&image){paint();receiver.serial++;environment_fx_draw(&fx,r,SDL_Rect{0,0,64,64},&receiver,&w,0,0,1,2,0,0,0,gpu);read_target_pixels(r,64,64,&image);};
  auto set_material=[&](int m){for(int p=0;p<4096;p++)features[p*3+2]=(uint8_t)(252+m);};
  std::vector<Uint32> path_high,path_low,grass_high,grass_low,sand_high,sand_low,dry,base;
  frame(path_high);frame(path_high);w.light[1]=0;w.light[2]=0;w.light[0]=1;frame(path_low);
  set_material(1);w.light[0]=0;w.light[1]=.6;w.light[2]=-.8;frame(grass_high);w.light[0]=1;w.light[1]=w.light[2]=0;frame(grass_low);
  set_material(3);w.light[0]=0;w.light[1]=.6;w.light[2]=-.8;frame(sand_high);w.light[0]=1;w.light[1]=w.light[2]=0;frame(sand_low);
  auto ep=image_energy(path_high,path_low),eg=image_energy(grass_high,grass_low),es=image_energy(sand_high,sand_low);
  printf("Terrain wet %s angle energy: path%llu grass%llu sand%llu\n",gpu?"D3D":"SDL",(unsigned long long)ep,(unsigned long long)eg,(unsigned long long)es);
  CHECK(ep>eg*2&&eg>es*2&&ep>5);
  w.wetness=0;frame(dry);paint();read_target_pixels(r,64,64,&base);CHECK(dry==base);
  w.mist=.4;w.seconds=16;w.cloud_seed=72;w.valley_mist=1;w.light_strength=0;
  for(int y=0;y<64;y++)for(int x=0;x<64;x++)features[(y*64+x)*3+1]=x<32?0:255;
  std::vector<Uint32> fog,repeat;frame(fog);frame(repeat);CHECK(fog==repeat);
  uint64_t ridge=0,valley=0;
  for(int y=0;y<64;y++)for(int x=0;x<64;x++){
    int p=y*64+x;if(x<8)CHECK((fog[p]&0xffffff)==0);
    else for(int shift:{0,8,16}){int d=std::abs(int((fog[p]>>shift)&255)-int((base[p]>>shift)&255));if(x<32)ridge+=d;else valley+=d;}
  }
  CHECK(valley>ridge*8+100);printf("Terrain fog %s energy: ridge%llu valley%llu\n",gpu?"D3D":"SDL",(unsigned long long)ridge,(unsigned long long)valley);
  for(int p=0;p<4096;p++){if(mask[p]!=255)mask[p]=64;features[p*3+1]=255;features[p*3+2]=0;}
  frame(dry);CHECK(dry==base);
  for(int p=0;p<4096;p++)features[p*3+2]=252;
  frame(fog);CHECK(image_energy(fog,base)>100);
  w.mist=0;frame(dry);CHECK(dry==base);
  environment_fx_destroy(&fx);printf("PASS %s terrain normals/material sheen, valley/ridge fog, object-height fade, dry/off identity\n",gpu?"D3D":"SDL");
}

static void test_cloud_variation(SDL_Renderer *r,int gpu) {
  std::vector<uint8_t> mask(64*64,127);
  EnvironmentFxReceiver receiver={mask.data(),64,64,64,9971,0,0,1};
  EnvironmentFxState *fx=nullptr;
  WeatherState w={};w.enabled=1;w.cloud=1;w.black_background=1;
  int seeded=0,morphed=0;
  for(int tile=0;tile<8;++tile) {
    std::vector<Uint32> base,other,later,repeat;
    auto draw=[&](uint32_t seed,double seconds,std::vector<Uint32> &pixels){
      w.cloud_seed=seed;w.seconds=seconds;
      // Cancel the ordinary drift so only slow outline morphing remains.
      for(int warm=0;warm<2;++warm){
        clear(r,180,190,170);
        environment_fx_draw(&fx,r,SDL_Rect{0,0,64,64},&receiver,&w,
          tile*128+seconds*.035*165,tile*96+seconds*.012*115,1,2,0,0,1,gpu);
        SDL_RenderFlush(r);
      }
      read_target_pixels(r,64,64,&pixels);
    };
    draw(7,0,base);draw(99,0,other);draw(7,30,later);draw(7,0,repeat);
    CHECK(base==repeat);
    for(size_t i=0;i<base.size();++i){
      int before=(base[i]>>16)&255;
      seeded+=abs(before-int((other[i]>>16)&255))>3;
      morphed+=abs(before-int((later[i]>>16)&255))>3;
    }
  }
  std::printf("Cloud variation %s: %d seed changes, %d slow outline changes of32768pixels\n",gpu?"D3D":"SDL",seeded,morphed);
  CHECK(seeded>4096);
  CHECK(morphed>20&&morphed<8*4096*.3);
  // Fixed clear weather can be fully sunny, without a permanent cloud veil.
  w.cloud=.13;w.seconds=0;
  clear(r,180,190,170);SDL_RenderFlush(r);std::vector<Uint32> sun,clear_sun;
  read_target_pixels(r,64,64,&sun);
  environment_fx_draw(&fx,r,SDL_Rect{0,0,64,64},&receiver,&w,0,0,1,2,0,0,1,gpu);
  SDL_RenderFlush(r);read_target_pixels(r,64,64,&clear_sun);CHECK(sun==clear_sun);
  environment_fx_destroy(&fx);
}

static void test_mist_and_lingering_pools(SDL_Renderer *r,int gpu){
  EnvironmentFxState *fx=nullptr;std::vector<uint8_t> mask(4096,143);
  for(int y=0;y<64;y++)for(int x=32;x<64;x++)mask[y*64+x]=255;
  mask[10*64+10]=255;mask[11*64+11]=0;
  EnvironmentFxReceiver receiver={mask.data(),64,64,64,901,0,0,1};
  WeatherState w={};w.enabled=1;w.black_background=1;w.mist=.26;w.haze=.065;w.seconds=16;w.cloud_seed=72;
  std::vector<Uint32> before,fog,repeat,off;
  auto frame=[&](std::vector<Uint32>&pixels){clear(r,40,65,35);environment_fx_draw(&fx,r,SDL_Rect{0,0,64,64},&receiver,&w,0,0,1,2,0,0,1,gpu);read_target_pixels(r,64,64,&pixels);};
  clear(r,40,65,35);read_target_pixels(r,64,64,&before);frame(fog);frame(fog);frame(repeat);CHECK(fog==repeat);
  int changed=0;
  for(int y=0;y<64;y++)for(int x=0;x<64;x++){
    if(mask[y*64+x]==255||mask[y*64+x]==0)CHECK(fog[y*64+x]==before[y*64+x]);
    else {if(fog[y*64+x]!=before[y*64+x])changed++;CHECK(((fog[y*64+x]>>16)&255)<100);}
  }
  CHECK(changed>1000);w.mist=w.haze=0;frame(off);CHECK(off==before);
  w.puddles=.7;w.wetness=0;int pool_changes=0;
  for(int i=0;i<8;i++){
    clear(r,40,65,35);environment_fx_draw(&fx,r,SDL_Rect{0,0,64,64},&receiver,&w,i*117,i*73,1,2,0,0,1,gpu);
    read_target_pixels(r,64,64,&off);
    for(int j=0;j<4096;j++)if(mask[j]==143&&off[j]!=before[j])pool_changes++;
  }
  CHECK(pool_changes>0);environment_fx_destroy(&fx);
  printf("PASS %s patchy mist, black/unknown clipping, off identity and puddles after sheen dries\n",gpu?"D3D":"SDL");
}

static void test_night_weather_shelter(SDL_Renderer *r,int gpu){
  const int w=64,h=64;std::vector<uint8_t> mask(w*h);
  const uint8_t classes[6]={127,143,160,64,255,0};
  for(int y=0;y<h;y++)for(int x=0;x<w;x++)mask[y*w+x]=classes[(x/4)%6];
  EnvironmentFxReceiver receiver={mask.data(),w,h,w,0x4e494748,0,0,1};
  EnvironmentFxState *fx=nullptr;WeatherState weather={};weather.enabled=1;weather.night=1;weather.seconds=12.5;weather.black_background=1;
  uint64_t energies[5]={};
  for(int stage=0;stage<5;stage++){
    weather.rain=stage==1?.25:stage>=3?1:0;
    weather.wind=stage==2?.7:stage>=3?.9:0;weather.storm=stage>=3?1:0;weather.wildlife_legacy=stage==4;
    std::vector<Uint32> off,on;
    for(int bugs=0;bugs<=1;bugs++){
      for(int warm=0;warm<2;warm++){
        clear(r,26,37,48);environment_fx_draw(&fx,r,SDL_Rect{0,0,w,h},&receiver,&weather,0,0,.25,3,bugs,0,0,gpu);
      }
      read_target_pixels(r,w,h,bugs?&on:&off);
    }
    EnvironmentFxStatus status={};environment_fx_get_status(fx,&status);CHECK(status.backend==(gpu?ENVIRONMENT_FX_BACKEND_D3D11:ENVIRONMENT_FX_BACKEND_SDL));
    for(int i=0;i<w*h;i++){
      if(mask[i]<127||mask[i]>143)CHECK(off[i]==on[i]);
      for(int shift:{0,8,16})energies[stage]+=std::abs(int((off[i]>>shift)&255)-int((on[i]>>shift)&255));
    }
  }
  CHECK(energies[0]>0);CHECK(energies[1]>0&&energies[1]<energies[0]);CHECK(energies[2]<energies[1]);
  CHECK(energies[3]==0);CHECK(energies[4]>0);
  printf("PASS %s night wildlife calm/drizzle/wind/storm/legacy energy %llu/%llu/%llu/%llu/%llu; land-only glow\n",gpu?"D3D":"SDL",
    (unsigned long long)energies[0],(unsigned long long)energies[1],(unsigned long long)energies[2],(unsigned long long)energies[3],(unsigned long long)energies[4]);
  environment_fx_destroy(&fx);
}

static void test_sprite_alpha(SDL_Renderer *r) {
  uint8_t original[5*5*4],fixed[sizeof original];
  for(int i=0;i<25;i++){original[i*4]=255;original[i*4+1]=0;original[i*4+2]=255;original[i*4+3]=0;}
  original[12*4]=20;original[12*4+1]=160;original[12*4+2]=25;original[12*4+3]=255;
  memcpy(fixed,original,sizeof fixed);CHECK(!sprite_alpha_extrude(fixed,5,5,0));CHECK(!memcmp(fixed,original,sizeof fixed));
  CHECK(sprite_alpha_extrude(fixed,5,5,1)==8);
  for(int i=0;i<25;i++)CHECK(fixed[i*4+3]==original[i*4+3]);
  CHECK(!memcmp(fixed+12*4,original+12*4,4));CHECK(!memcmp(fixed,original,4));
  uint8_t blossoms[8]={200,25,170,255,255,0,255,0};
  CHECK(sprite_alpha_extrude(blossoms,2,1,1)==1);CHECK(blossoms[0]==200&&blossoms[1]==25&&blossoms[2]==170&&blossoms[3]==255);
  CHECK(blossoms[4]==200&&blossoms[5]==25&&blossoms[6]==170&&blossoms[7]==0);
  CHECK(!sprite_alpha_extrude(nullptr,2,1,1));CHECK(!sprite_alpha_extrude(fixed,8193,5,1));
  uint8_t leaf[8]={20,160,25,255,255,0,255,0};std::vector<Uint32> frames[2];
  for(int mode=0;mode<2;mode++){
    if(mode)CHECK(sprite_alpha_extrude(leaf,2,1,1)==1);
    SDL_Texture *tx=SDL_CreateTexture(r,SDL_PIXELFORMAT_RGBA32,SDL_TEXTUREACCESS_STATIC,2,1);CHECK(tx);
    CHECK(SDL_UpdateTexture(tx,nullptr,leaf,8)==0);CHECK(SDL_SetTextureScaleMode(tx,SDL_ScaleModeLinear)==0);CHECK(SDL_SetTextureBlendMode(tx,SDL_BLENDMODE_BLEND)==0);
    clear(r,40,50,30);SDL_FRect dst={8,8,32,16};CHECK(SDL_RenderCopyF(r,tx,nullptr,&dst)==0);SDL_RenderFlush(r);
    read_target_pixels(r,64,64,&frames[mode]);SDL_DestroyTexture(tx);
  }
  Uint32 bad=frames[0][16*64+26],good=frames[1][16*64+26];
  CHECK(((bad>>16)&255)>((good>>16)&255)+15);CHECK((bad&255)>(good&255)+15);
  CHECK(frames[0][16*64+10]==frames[1][16*64+10]);
  std::printf("PASS sprite alpha: actual filtered magenta bleed removed; alpha, opaque foliage and pink blossoms preserved\n");
}

static void test_edge_resolve(SDL_Renderer *r) {
  const int w=64,h=64;
  std::vector<uint8_t> mask(w*h,127);
  for(int y=0;y<h;y++)for(int x=0;x<w;x++)if(x<8)mask[y*w+x]=0;else if(x>=56)mask[y*w+x]=255;
  EnvironmentFxReceiver receiver={mask.data(),w,h,w,1751,0,0,1};
  WeatherState weather={};weather.enabled=1;weather.black_background=1;
  EnvironmentFxState *fx=nullptr;SDL_Rect clip={4,4,56,56};
  std::vector<Uint32> baseline,resolved;
  auto fixture=[&](){
    clear(r,0,0,0);
    for(int y=0;y<h;y++)for(int x=8;x<56;x++){
      int v=x>y*.6+12?200:50;
      // One-pixel axis-aligned line must survive; uniform regions stay exact.
      if(y==50)v=240;
      SDL_SetRenderDrawColor(r,v,v,v,255);CHECK(SDL_RenderDrawPoint(r,x,y)==0);
    }
    SDL_RenderFlush(r);
  };
  fixture();read_target_pixels(r,w,h,&baseline);
  for(int pass=0;pass<3;pass++){
    fixture();weather.edge_aa=pass? .65:0;
    environment_fx_draw(&fx,r,clip,&receiver,&weather,0,0,1,2,0,0,0,1);
    SDL_RenderFlush(r);read_target_pixels(r,w,h,&resolved);
    if(!pass){CHECK(resolved==baseline);continue;}
    EnvironmentFxStatus status={};environment_fx_get_status(fx,&status);CHECK(status.backend==ENVIRONMENT_FX_BACKEND_D3D11);
    int intermediates=0,unchanged=0;
    for(int y=0;y<h;y++)for(int x=0;x<w;x++){
      int i=y*w+x;
      if(x<8||x>=56||x<clip.x||x>=clip.x+clip.w||y<clip.y||y>=clip.y+clip.h)CHECK(resolved[i]==baseline[i]);
      if(y>6&&y<43&&x>=10&&x<54){int c=resolved[i]&255;if(c>55&&c<195)intermediates++;else if(resolved[i]==baseline[i])unchanged++;}
      if(x>=12&&x<18&&y>=10&&y<16)CHECK(resolved[i]==baseline[i]);
      if(y==50&&x>=10&&x<54)CHECK((resolved[i]&255)>=220);
    }
    CHECK(intermediates>30);CHECK(unchanged>1000);
  }
  fixture();weather.edge_aa=0;
  environment_fx_draw(&fx,r,clip,&receiver,&weather,0,0,1,2,0,0,0,1);
  SDL_RenderFlush(r);read_target_pixels(r,w,h,&resolved);CHECK(resolved==baseline);
  environment_fx_destroy(&fx);
  std::printf("PASS D3D edge resolve: diagonal coverage, sharp interiors/lines, disable identity, black/ownership/clip guards\n");
}

static void try_d3d_runtime() {
  if (SDL_InitSubSystem(SDL_INIT_VIDEO) != 0) {
    std::printf("SKIP D3D runtime: video subsystem unavailable: %s\n", SDL_GetError());
    return;
  }
  SDL_SetHint(SDL_HINT_RENDER_DRIVER, "direct3d11");
  SDL_Window *window = SDL_CreateWindow("environment FX test", 0, 0, 320, 240, SDL_WINDOW_HIDDEN);
  if (!window) {
    std::printf("SKIP D3D runtime: hidden test window unavailable: %s\n", SDL_GetError());
    SDL_QuitSubSystem(SDL_INIT_VIDEO);
    return;
  }
  SDL_Renderer *renderer = SDL_CreateRenderer(window, -1, SDL_RENDERER_ACCELERATED | SDL_RENDERER_TARGETTEXTURE);
  if (!renderer) {
    std::printf("SKIP D3D runtime: accelerated renderer unavailable: %s\n", SDL_GetError());
    SDL_DestroyWindow(window);
    SDL_QuitSubSystem(SDL_INIT_VIDEO);
    return;
  }
  SDL_Texture *target = SDL_CreateTexture(renderer, SDL_PIXELFORMAT_ARGB8888,
                                          SDL_TEXTUREACCESS_TARGET, 64, 64);
  if (!target || SDL_SetRenderTarget(renderer, target) != 0) {
    std::printf("SKIP D3D runtime: target texture unavailable: %s\n", SDL_GetError());
    if (target) SDL_DestroyTexture(target);
    SDL_DestroyRenderer(renderer);
    SDL_DestroyWindow(window);
    SDL_QuitSubSystem(SDL_INIT_VIDEO);
    return;
  }
  SDL_SetRenderDrawColor(renderer, 22, 28, 35, 255);
  SDL_RenderClear(renderer);
  SDL_RenderFlush(renderer);
  ID3D11Device *device = SDL_RenderGetD3D11Device(renderer);
  if (!device) {
    std::printf("SKIP D3D runtime: SDL selected a non-D3D11 backend\n");
    SDL_SetRenderTarget(renderer, nullptr);
    SDL_DestroyTexture(target);
    SDL_DestroyRenderer(renderer);
    SDL_DestroyWindow(window);
    SDL_QuitSubSystem(SDL_INIT_VIDEO);
    return;
  }
  ID3D11DeviceContext *context = nullptr;
  ID3D11Device_GetImmediateContext(device, &context);
  SDL_SetRenderDrawBlendMode(renderer, SDL_BLENDMODE_BLEND);
  SDL_SetRenderDrawColor(renderer, 0, 0, 0, 0);
  CHECK(SDL_RenderDrawPoint(renderer, 0, 0) == 0);
  CHECK(SDL_RenderFlush(renderer) == 0);
  SDL_SetRenderDrawBlendMode(renderer, SDL_BLENDMODE_NONE);
  SDL_SetRenderDrawColor(renderer, 22, 28, 35, 255);
  uint8_t pixels[64 * 64];
  for (int y = 0; y < 64; ++y)
    for (int x = 0; x < 64; ++x)
      pixels[y * 64 + x] = x < 32 ? 127 : 255;
  EnvironmentFxReceiver receiver = {pixels, 64, 64, 64, 1, 0, 0, 1.0};
  WeatherState weather = {};
  weather.enabled = 1;
  weather.seconds = 4.0;
  weather.night = 1.0;
  weather.cloud = 0.3;
  weather.rain = 0.2;
  EnvironmentFxState *fx = nullptr;
  GpuSnapshot before = {}, after = {};
  // The first ordinary SDL frame safely binds the new target. This is not a
  // shader warm-up: the next call must be the first actual D3D draw.
  environment_fx_draw(&fx, renderer, SDL_Rect{0, 0, 64, 64}, &receiver, &weather,
                      2.0, 3.0, 1.0, 2, 1, 1, 1, 1);
  EnvironmentFxStatus transition_status = {};
  environment_fx_get_status(fx, &transition_status);
  CHECK(transition_status.backend == ENVIRONMENT_FX_BACKEND_SDL);
  SDL_RenderFlush(renderer);
  capture_gpu(context, &before);
  environment_fx_draw(&fx, renderer, SDL_Rect{0, 0, 64, 64}, &receiver, &weather,
                      2.0, 3.0, 1.0, 2, 1, 1, 1, 1);
  capture_gpu(context, &after);
  EnvironmentFxStatus status = {};
  environment_fx_get_status(fx, &status);
  if (status.backend != ENVIRONMENT_FX_BACKEND_D3D11) {
    std::printf("SKIP D3D runtime: %s\n", status.detail);
  } else {
    CHECK(status.shader_compile_attempted && status.shader_compiled && status.receiver_uploaded);
    check_gpu_state_restored(before, after);
    release_gpu(&before);
    release_gpu(&after);

    environment_fx_draw(&fx, renderer, SDL_Rect{0, 0, 64, 64}, &receiver, &weather,
                        2.0, 3.0, 1.0, 2, 1, 1, 1, 0);
    environment_fx_get_status(fx, &status);
    CHECK(status.backend == ENVIRONMENT_FX_BACKEND_SDL);
    CHECK(status.shader_compile_attempted && status.shader_compiled);

    CHECK(SDL_RenderFlush(renderer) == 0);
    capture_gpu(context, &before);
    environment_fx_draw(&fx, renderer, SDL_Rect{0, 0, 64, 64}, &receiver, &weather,
                        2.0, 3.0, 1.0, 2, 1, 1, 1, 1);
    SDL_RenderFlush(renderer);
    capture_gpu(context, &after);
    environment_fx_get_status(fx, &status);
    CHECK(status.backend == ENVIRONMENT_FX_BACKEND_D3D11);
    CHECK(status.shader_compile_attempted && status.shader_compiled && status.receiver_uploaded);
    check_gpu_state_restored(before, after);
    std::printf("PASS D3D runtime: shader toggle reuse and preserved SDL pipeline state\n");
    test_sprite_alpha(renderer);
    test_edge_resolve(renderer);
    test_black_background_scene_flash(renderer,1);
    test_wet_surfaces(renderer,1);
    test_terrain_features(renderer,1);
    test_cloud_variation(renderer,1);
    test_mist_and_lingering_pools(renderer,1);
    test_night_weather_shelter(renderer,1);
    // SDL caches shader/resource bindings internally. A native restoration
    // can pass pointer checks yet poison the next ordinary SDL draw.
    SDL_Texture *probe = SDL_CreateTexture(renderer, SDL_PIXELFORMAT_ARGB8888,
                                            SDL_TEXTUREACCESS_STATIC, 1, 1);
    CHECK(probe != nullptr);
    Uint32 probe_color = 0xffe6283cU;
    CHECK(SDL_UpdateTexture(probe, nullptr, &probe_color, sizeof probe_color) == 0);
    SDL_Rect probe_rect = {8, 8, 3, 3};
    CHECK(SDL_RenderCopy(renderer, probe, nullptr, &probe_rect) == 0);
    SDL_RenderFlush(renderer);
    WeatherState plain = {};
    plain.enabled = 1;
    environment_fx_draw(&fx, renderer, SDL_Rect{0, 0, 64, 64}, &receiver, &plain,
                        0.0, 0.0, 1.0, 1, 0, 0, 0, 1);
    SDL_SetRenderDrawBlendMode(renderer, SDL_BLENDMODE_NONE);
    SDL_SetRenderDrawColor(renderer, 18, 52, 86, 255);
    CHECK(SDL_RenderDrawPoint(renderer, 4, 4) == 0);
    CHECK(SDL_RenderCopy(renderer, probe, nullptr, &probe_rect) == 0);
    std::vector<Uint32> probe_result;
    read_target_pixels(renderer, 64, 64, &probe_result);
    CHECK(probe_result[4 * 64 + 4] == 0xff123456U);
    CHECK(probe_result[8 * 64 + 8] == probe_color);
    SDL_Texture *transition_target = SDL_CreateTexture(renderer, SDL_PIXELFORMAT_ARGB8888,
                                                        SDL_TEXTUREACCESS_TARGET, 67, 61);
    CHECK(transition_target != nullptr);
    CHECK(SDL_SetRenderTarget(renderer, transition_target) == 0);
    SDL_SetRenderDrawColor(renderer, 0, 0, 0, 255);
    CHECK(SDL_RenderClear(renderer) == 0);
    CHECK(SDL_RenderCopy(renderer, probe, nullptr, &probe_rect) == 0);
    SDL_RenderFlush(renderer);
    environment_fx_draw(&fx, renderer, SDL_Rect{0, 0, 67, 61}, nullptr, &plain,
                        0.0, 0.0, 1.0, 1, 0, 0, 0, 1);
    environment_fx_get_status(fx, &status);
    CHECK(status.backend == ENVIRONMENT_FX_BACKEND_SDL);
    SDL_SetRenderDrawBlendMode(renderer, SDL_BLENDMODE_NONE);
    SDL_SetRenderDrawColor(renderer, 18, 52, 86, 255);
    CHECK(SDL_RenderDrawPoint(renderer, 4, 4) == 0);
    read_target_pixels(renderer, 67, 61, &probe_result);
    CHECK(probe_result[4 * 67 + 4] == 0xff123456U);
    CHECK(probe_result[8 * 67 + 8] == probe_color);
    CHECK(SDL_SetRenderTarget(renderer, target) == 0);
    environment_fx_destroy(&fx);
    SDL_DestroyTexture(transition_target);
    SDL_DestroyTexture(probe);
    std::printf("PASS D3D SDL cache coherence: stable shader and transition fallback both preserve subsequent color/texture draws\n");


    std::vector<uint8_t> lightning_pixels(64 * 64, 0);
    std::fill(lightning_pixels.begin(), lightning_pixels.begin() + 32 * 64, 255);
    EnvironmentFxReceiver lightning_receiver = {lightning_pixels.data(), 64, 64, 64, 2, 0, 0, 1.0};
    WeatherState lightning_weather = {};
    lightning_weather.enabled = 1;
    lightning_weather.seconds = 30.25;
    lightning_weather.storm = 0.65;
    lightning_weather.strike_age = 0.25;
    lightning_weather.event_id = 0x13579bdfU;
    std::vector<Uint32> no_flash, normal_flash, reduced_flash;
    SDL_SetRenderDrawBlendMode(renderer, SDL_BLENDMODE_NONE);
    SDL_SetRenderDrawColor(renderer, 22, 28, 35, 255);
    CHECK(SDL_RenderClear(renderer) == 0);
    SDL_RenderFlush(renderer);
    read_target_pixels(renderer, 64, 64, &no_flash);
    environment_fx_draw(&fx, renderer, SDL_Rect{0, 0, 64, 64}, &lightning_receiver, &lightning_weather,
                        0.0, 0.0, 1.0, 2, 0, 0, 0, 1);
    SDL_RenderFlush(renderer);
    std::vector<Uint32> no_strike;
    read_target_pixels(renderer, 64, 64, &no_strike);
    CHECK(image_energy(no_strike, no_flash) == 0);

    lightning_weather.lightning = 0.15;
    SDL_SetRenderDrawColor(renderer, 22, 28, 35, 255);
    CHECK(SDL_RenderClear(renderer) == 0);
    SDL_RenderFlush(renderer);
    read_target_pixels(renderer, 64, 64, &no_flash);
    environment_fx_draw(&fx, renderer, SDL_Rect{0, 0, 64, 64}, &lightning_receiver, &lightning_weather,
                        0.0, 0.0, 1.0, 2, 0, 0, 0, 1);
    SDL_RenderFlush(renderer);
    read_target_pixels(renderer, 64, 64, &normal_flash);
    CHECK(changed_pixels(normal_flash, no_flash, 64, SDL_Rect{0, 0, 64, 32}) > 0);
    CHECK(changed_pixels(normal_flash, no_flash, 64, SDL_Rect{0, 32, 64, 32}) == 0);
    uint64_t normal_energy = image_energy(normal_flash, no_flash);
    CHECK(normal_energy > 0);

    // Actual consecutive native storm IDs must vary the GPU path. Also keep
    // high ID bits: truncating to 24 bits silently aliases separate events.
    const uint32_t event_ids[] = {1863474291U, 1745640281U, 1863474291U ^ 0x01000000U,
                                  1863474291U, 0xff000000U, 0xffffffffU};
    std::vector<Uint32> event_frames[6];
    for (int event = 0; event < 6; ++event) {
      lightning_weather.event_id = event_ids[event];
      SDL_SetRenderDrawColor(renderer, 22, 28, 35, 255);
      CHECK(SDL_RenderClear(renderer) == 0);
      SDL_RenderFlush(renderer);
      environment_fx_draw(&fx, renderer, SDL_Rect{0, 0, 64, 64}, &lightning_receiver, &lightning_weather,
                          0.0, 0.0, 1.0, 2, 0, 0, 0, 1);
      environment_fx_get_status(fx, &status);
      CHECK(status.backend == ENVIRONMENT_FX_BACKEND_D3D11);
      SDL_RenderFlush(renderer);
      read_target_pixels(renderer, 64, 64, &event_frames[event]);
    }
    CHECK(max_neighbor_jump(event_frames[0],64,SDL_Rect{0,0,64,32})<=6);
    CHECK(event_frames[0] != event_frames[1]);
    CHECK(event_frames[0] != event_frames[2]);
    CHECK(event_frames[0] == event_frames[3]);
    CHECK(image_energy(event_frames[4], no_flash) > 0);
    CHECK(event_frames[4] != event_frames[5]);
    lightning_weather.event_id = 0x13579bdfU;
    std::printf("PASS D3D sheet flashes: broad illumination without bolt lines, distinct events, repeat deterministic\n");

    SDL_SetRenderDrawColor(renderer, 22, 28, 35, 255);
    CHECK(SDL_RenderClear(renderer) == 0);
    SDL_RenderFlush(renderer);
    read_target_pixels(renderer, 64, 64, &no_flash);
    environment_fx_draw(&fx, renderer, SDL_Rect{0, 0, 64, 64}, &lightning_receiver, &lightning_weather,
                        0.0, 0.0, 1.0, 2, 0, 0, 1, 1);
    SDL_RenderFlush(renderer);
    read_target_pixels(renderer, 64, 64, &reduced_flash);
    CHECK(normal_energy > image_energy(reduced_flash, no_flash) * 2);

    std::fill(lightning_pixels.begin() + 32 * 64, lightning_pixels.end(), 127);
    lightning_receiver.serial = 3;
    lightning_weather.lightning = 0.0;
    SDL_SetRenderDrawColor(renderer, 22, 28, 35, 255);
    CHECK(SDL_RenderClear(renderer) == 0);
    SDL_RenderFlush(renderer);
    read_target_pixels(renderer, 64, 64, &no_flash);
    lightning_weather.lightning = 0.15;
    environment_fx_draw(&fx, renderer, SDL_Rect{0, 0, 64, 64}, &lightning_receiver, &lightning_weather,
                        0.0, 0.0, 1.0, 2, 0, 0, 0, 1);
    SDL_RenderFlush(renderer);
    read_target_pixels(renderer, 64, 64, &normal_flash);
    CHECK(changed_pixels(normal_flash, no_flash, 64, SDL_Rect{0, 32, 64, 32}) > 0);
    std::printf("PASS D3D lightning fixture: sheet flash, course illumination, reduced energy\n");

    std::vector<uint8_t> firefly_pixels(64 * 64, 127);
    EnvironmentFxReceiver firefly_receiver = {firefly_pixels.data(), 64, 64, 64, 4, 0, 0, 1.0};
    WeatherState firefly_weather = {};
    firefly_weather.enabled = 1;
    firefly_weather.seconds = 12.5;
    firefly_weather.night = 1.0;
    SDL_SetRenderDrawColor(renderer, 22, 28, 35, 255);
    CHECK(SDL_RenderClear(renderer) == 0);
    SDL_RenderFlush(renderer);
    read_target_pixels(renderer, 64, 64, &no_flash);
    environment_fx_draw(&fx, renderer, SDL_Rect{0, 0, 64, 64}, &firefly_receiver, &firefly_weather,
                        0.0, 0.0, 0.25, 3, 1, 0, 0, 1);
    SDL_RenderFlush(renderer);
    read_target_pixels(renderer, 64, 64, &normal_flash);
    int firefly_count = changed_pixels(normal_flash, no_flash, 64, SDL_Rect{0, 0, 64, 64});
    CHECK(firefly_count > 0 && firefly_count < 64 * 64 / 4);

    SDL_SetRenderDrawColor(renderer, 22, 28, 35, 255);
    CHECK(SDL_RenderClear(renderer) == 0);
    SDL_RenderFlush(renderer);
    read_target_pixels(renderer, 64, 64, &no_flash);
    environment_fx_draw(&fx, renderer, SDL_Rect{0, 0, 64, 64}, &firefly_receiver, &firefly_weather,
                        0.0, 0.0, 0.25, 3, 1, 0, 0, 1);
    SDL_RenderFlush(renderer);
    read_target_pixels(renderer, 64, 64, &reduced_flash);
    CHECK(reduced_flash == normal_flash);
    std::printf("PASS D3D firefly fixture: sparse, deterministic ground glow\n");

    std::vector<uint8_t> rain_pixels(64*64,127);
    EnvironmentFxReceiver rain_receiver={rain_pixels.data(),64,64,64,88,0,0,1};
    WeatherState rain_weather={};rain_weather.enabled=1;
    uint64_t rain_energy[3]={};
    const double levels[3]={.25,.65,1};
    for(int level=0;level<3;level++)for(int frame=0;frame<8;frame++) {
      rain_weather.rain=levels[level];rain_weather.seconds=12+frame*.13;
      SDL_SetRenderDrawColor(renderer,22,28,35,255);CHECK(SDL_RenderClear(renderer)==0);
      SDL_RenderFlush(renderer);std::vector<Uint32> base,result;read_target_pixels(renderer,64,64,&base);
      environment_fx_draw(&fx,renderer,SDL_Rect{0,0,64,64},&rain_receiver,&rain_weather,0,0,1,2,0,0,1,1);
      SDL_RenderFlush(renderer);read_target_pixels(renderer,64,64,&result);
      rain_energy[level]+=image_energy(result,base);
    }
    CHECK(rain_energy[0]>0&&rain_energy[1]>rain_energy[0]*1.4&&rain_energy[2]>rain_energy[1]*1.2);
    rain_weather.rain=0;rain_weather.cloud=1;
    int dark_cloud=0,clear_gap=0,feather=0,moving_cloud=0,min_cloud=255;
    // Firm interiors can cover one whole 64px tile. Require movement and both
    // dark banks and clear gaps across the same representative course extent.
    for(int location=0;location<8;location++) {
      std::vector<Uint32> cloud_first,cloud_later;
      for(int frame=0;frame<2;frame++) {
        rain_weather.seconds=frame*20;
        SDL_SetRenderDrawColor(renderer,180,190,170,255);CHECK(SDL_RenderClear(renderer)==0);
        SDL_RenderFlush(renderer);
        environment_fx_draw(&fx,renderer,SDL_Rect{0,0,64,64},&rain_receiver,&rain_weather,location*128,location*96,1,2,0,0,1,1);
        SDL_RenderFlush(renderer);read_target_pixels(renderer,64,64,frame?&cloud_later:&cloud_first);
      }
      moving_cloud+=cloud_first!=cloud_later;
      for(Uint32 p:cloud_later){int r=(p>>16)&255;dark_cloud+=r<170;clear_gap+=r>=179;feather+=r>=145&&r<174;min_cloud=r<min_cloud?r:min_cloud;}
    }
    std::printf("Cloud bank pixels: %d shaded, %d clear, %d soft, %d moving areas, minimum%d\n",dark_cloud,clear_gap,feather,moving_cloud,min_cloud);
    CHECK(moving_cloud>0);
    CHECK(dark_cloud>4096&&clear_gap>4096);
    // the owner superseded the firm dark-bank direction with lighter fluffy cover.
    CHECK(feather>1000&&min_cloud>=130);
    std::printf("PASS D3D rain density grows across three levels; moving cloud field darkens receiving ground\n");

    // Average moving drops over equal areas. Random individual particles should
    // retain broad rainy/lighter patches rather than converge to uniform coverage.
    SDL_Texture *curtain_target=SDL_CreateTexture(renderer,SDL_PIXELFORMAT_ARGB8888,
                                                 SDL_TEXTUREACCESS_TARGET,320,240);
    CHECK(curtain_target!=nullptr);
    CHECK(SDL_SetRenderTarget(renderer,curtain_target)==0);
    std::vector<uint8_t> curtain_pixels(320*240,255); // Sky excludes ground splashes.
    EnvironmentFxReceiver curtain_receiver={curtain_pixels.data(),320,240,320,901,0,0,1};
    WeatherState curtain_weather={};curtain_weather.enabled=1;curtain_weather.rain=1;
    uint64_t patch_energy[12]={};
    std::vector<Uint32> curtain_frame;
    for(int frame=0;frame<61;frame++) {
      curtain_weather.seconds=12+frame/60.0;
      SDL_SetRenderDrawColor(renderer,0,0,0,255);CHECK(SDL_RenderClear(renderer)==0);
      environment_fx_draw(&fx,renderer,SDL_Rect{0,0,320,240},&curtain_receiver,&curtain_weather,
                          0,0,1,2,0,0,1,1);
      SDL_RenderFlush(renderer);
      if(frame==0)continue; // Target transition uses fallback for one frame.
      environment_fx_get_status(fx,&status);CHECK(status.backend==ENVIRONMENT_FX_BACKEND_D3D11);
      read_target_pixels(renderer,320,240,&curtain_frame);
      for(int y=0;y<240;y++)for(int x=0;x<320;x++) {
        Uint32 p=curtain_frame[y*320+x];
        patch_energy[(y/80)*4+x/80]+=(p&255)+((p>>8)&255)+((p>>16)&255);
      }
    }
    auto range=std::minmax_element(patch_energy,patch_energy+12);
    std::printf("Rain equal-area energy range: %llu..%llu\n",
                (unsigned long long)*range.first,(unsigned long long)*range.second);
    CHECK(*range.first>0); // Lulls retain rain instead of leaving empty holes.
    CHECK(*range.second>*range.first*1.8);
    CHECK(SDL_SetRenderTarget(renderer,target)==0);
    environment_fx_destroy(&fx);
    SDL_DestroyTexture(curtain_target);
    std::printf("PASS D3D rain retains uneven patches over moving-drop average\n");

    const int moon_dimensions[][2] = {{320, 180}, {320, 240}};
    for (int i = 0; i < 2; ++i) {
      const int moon_width = moon_dimensions[i][0], moon_height = moon_dimensions[i][1];
      SDL_Texture *moon_target = SDL_CreateTexture(renderer, SDL_PIXELFORMAT_ARGB8888,
                                                   SDL_TEXTUREACCESS_TARGET, moon_width, moon_height);
      CHECK(moon_target != nullptr);
      CHECK(SDL_SetRenderTarget(renderer, moon_target) == 0);
      std::vector<uint8_t> moon_pixels((size_t)moon_width * moon_height, 255);
      EnvironmentFxReceiver moon_receiver = {moon_pixels.data(), moon_width, moon_height,
                                              moon_width, (uint64_t)(30 + i), 0, 0, 1.0};
      WeatherState moon_weather = {};
      moon_weather.enabled = 1;
      moon_weather.night = 1.0;
      SDL_SetRenderDrawBlendMode(renderer, SDL_BLENDMODE_NONE);
      SDL_SetRenderDrawColor(renderer, 8, 12, 20, 255);
      CHECK(SDL_RenderClear(renderer) == 0);
      SDL_RenderFlush(renderer);
      read_target_pixels(renderer, moon_width, moon_height, &no_flash);
      environment_fx_draw(&fx, renderer, SDL_Rect{0, 0, moon_width, moon_height}, &moon_receiver,
                          &moon_weather, 0.0, 0.0, 1.0, 3, 0, 1, 0, 1);
      environment_fx_get_status(fx, &status);
      CHECK(status.backend == ENVIRONMENT_FX_BACKEND_SDL);
      // Transition fallback is visible, but the measured disc must be D3D.
      SDL_SetRenderDrawColor(renderer, 8, 12, 20, 255);
      CHECK(SDL_RenderClear(renderer) == 0);
      environment_fx_draw(&fx, renderer, SDL_Rect{0, 0, moon_width, moon_height}, &moon_receiver,
                          &moon_weather, 0.0, 0.0, 1.0, 3, 0, 1, 0, 1);
      SDL_RenderFlush(renderer);
      read_target_pixels(renderer, moon_width, moon_height, &normal_flash);
      environment_fx_get_status(fx, &status);
      CHECK(status.backend == ENVIRONMENT_FX_BACKEND_D3D11);
      CHECK(status.receiver_uploaded);
      SDL_Rect moon_bounds = moon_core_bounds(normal_flash, moon_width, moon_height,
                                               SDL_Rect{0, 0, moon_width, moon_height});
      check_moon_aspect(moon_bounds, moon_width, moon_height);
      CHECK(SDL_SetRenderTarget(renderer, target) == 0);
      // The owner invalidates FX before destroying/reusing its active target.
      environment_fx_destroy(&fx);
      SDL_DestroyTexture(moon_target);
    }
    std::printf("PASS D3D moon aspect fixture: circular at 16:9 and 4:3\n");
  }
  release_gpu(&before);
  release_gpu(&after);
  if (context) context->lpVtbl->Release(context);
  environment_fx_destroy(&fx);
  SDL_SetRenderTarget(renderer, nullptr);
  SDL_DestroyTexture(target);
  SDL_DestroyRenderer(renderer);
  SDL_DestroyWindow(window);
  SDL_QuitSubSystem(SDL_INIT_VIDEO);
}

int main() {
  char shader_detail[160] = {};
  int shader_compiled = environment_fx_test_compile_shader(shader_detail, sizeof shader_detail);
  if (!shader_compiled) std::fprintf(stderr, "HLSL diagnostic: %s\n", shader_detail);
  CHECK(shader_compiled);
  CHECK(std::strstr(shader_detail, "D3DCompile passed") != nullptr);

  test_environment_view();
  CHECK(SDL_Init(0) == 0);
  test_sdl_moon_aspect();
  constexpr int width = 320, height = 240;
  SDL_Surface *surface = SDL_CreateRGBSurfaceWithFormat(0, width, height, 32, SDL_PIXELFORMAT_ARGB8888);
  CHECK(surface != nullptr);
  SDL_Renderer *renderer = SDL_CreateSoftwareRenderer(surface);
  CHECK(renderer != nullptr);
  test_black_background_scene_flash(renderer,0);
  test_wet_surfaces(renderer,0);
  test_terrain_features(renderer,0);
  test_cloud_variation(renderer,0);
  test_mist_and_lingering_pools(renderer,0);
  test_night_weather_shelter(renderer,0);

  std::vector<uint8_t> receiver_pixels((size_t)width * height);
  for (int y = 0; y < height; ++y) {
    for (int x = 0; x < width; ++x) {
      uint8_t value = x < width / 2 ? 127 : 255;
      if (y >= height - 18 && x >= 10 && x < 70) value = 0;
      receiver_pixels[(size_t)y * width + x] = value;
    }
  }
  EnvironmentFxReceiver receiver = {receiver_pixels.data(), width, height, width, 7, 0, 0, 1.0};
  WeatherState weather = {};
  weather.enabled = 1;
  weather.seconds = 12.5;
  weather.night = 1.0;
  weather.cloud = 0.0;
  weather.rain = 0.0;
  weather.storm = 0.0;
  weather.lightning = 0.0;

  EnvironmentFxState *state = nullptr;
  const Uint32 background = SDL_MapRGBA(surface->format, 26, 37, 48, 255);
  std::vector<Uint32> before;
  clear(renderer, 26, 37, 48);
  snapshot(surface, before);
  weather.enabled = 0;
  environment_fx_draw(&state, renderer, SDL_Rect{0, 0, width, height}, &receiver, &weather,
                      0.0, 0.0, 1.0, 3, 1, 1, 1, 1);
  CHECK(state == nullptr);
  CHECK(count_changed(surface, before, SDL_Rect{0, 0, width, height}, background) == 0);
  weather.enabled = 1;
  environment_fx_draw(&state, renderer, SDL_Rect{0, 0, width, height}, &receiver, &weather,
                      0.0, 0.0, 1.0, 3, 0, 1, 1, 1);
  CHECK(count_changed(surface, before, SDL_Rect{0, 0, width / 2, height}, background) == 0);
  CHECK(count_changed(surface, before, SDL_Rect{width / 2, 0, width / 2, height}, background) > 0);

  EnvironmentFxStatus status = {};
  environment_fx_get_status(state, &status);
  CHECK(status.backend == ENVIRONMENT_FX_BACKEND_SDL);
  CHECK(status.shader_compile_attempted == 0);
  CHECK(status.shader_compiled == 0);
  CHECK(status.receiver_uploaded == 0);
  CHECK(std::strstr(status.detail, "SDL") != nullptr || std::strstr(status.detail, "renderer") != nullptr);

  clear(renderer, 26, 37, 48);
  snapshot(surface, before);
  environment_fx_draw(&state, renderer, SDL_Rect{0, 0, width, height}, &receiver, &weather,
                      0.0, 0.0, 1.0, 3, 1, 0, 0, 0);
  std::vector<Uint32> fireflies;
  snapshot(surface, fireflies);
  int firefly_pixels = changed_pixels(surface, before, SDL_Rect{0, 0, width / 2, height});
  CHECK(firefly_pixels > 0 && firefly_pixels < (width / 2 * height) / 8);
  CHECK(changed_pixels(surface, before, SDL_Rect{width / 2, 0, width / 2, height}) == 0);

  clear(renderer, 26, 37, 48);
  snapshot(surface, before);
  environment_fx_draw(&state, renderer, SDL_Rect{0, 0, width, height}, &receiver, &weather,
                      0.0, 0.0, 1.0, 3, 1, 0, 0, 0);
  std::vector<Uint32> repeated_fireflies;
  snapshot(surface, repeated_fireflies);
  CHECK(repeated_fireflies == fireflies);

  clear(renderer, 26, 37, 48);
  snapshot(surface, before);
  environment_fx_draw(&state, renderer, SDL_Rect{0, 0, width, height}, &receiver, &weather,
                      0.0, 0.0, 1.0, 3, 1, 0, 1, 1);
  CHECK(count_changed(surface, before, SDL_Rect{width / 2, 0, width / 2, height}, background) == 0);
  CHECK(count_changed(surface, before, SDL_Rect{0, 0, width / 2, height}, background) > 0);

  clear(renderer, 26, 37, 48);
  snapshot(surface, before);
  SDL_Rect draw_clip = {32, 20, 180, 160};
  SDL_Rect old_viewport = {3, 4, 300, 220};
  SDL_Rect old_clip = {12, 13, 80, 70};
  CHECK(SDL_RenderSetViewport(renderer, &old_viewport) == 0);
  CHECK(SDL_RenderSetScale(renderer, 0.75f, 1.25f) == 0);
  CHECK(SDL_RenderSetClipRect(renderer, &old_clip) == 0);
  CHECK(SDL_SetRenderDrawBlendMode(renderer, SDL_BLENDMODE_ADD) == 0);
  CHECK(SDL_SetRenderDrawColor(renderer, 7, 8, 9, 10) == 0);
  SDL_RenderGetViewport(renderer, &old_viewport);
  SDL_RenderGetClipRect(renderer, &old_clip);
  environment_fx_draw(&state, renderer, draw_clip, &receiver, &weather,
                      4.0, -3.0, 2.0, 2, 1, 1, 1, 1);

  int changed_inside = count_changed(surface, before, draw_clip, background);
  CHECK(changed_inside > 0);
  int changed_outside = 0;
  for (int y = 0; y < height; ++y) {
    for (int x = 0; x < width; ++x) {
      if (x >= draw_clip.x && x < draw_clip.x + draw_clip.w &&
          y >= draw_clip.y && y < draw_clip.y + draw_clip.h) continue;
      if (pixel(surface, x, y) != before[(size_t)y * width + x]) ++changed_outside;
    }
  }
  CHECK(changed_outside == 0);
  SDL_Rect got = {};
  SDL_RenderGetViewport(renderer, &got);
  CHECK(std::memcmp(&got, &old_viewport, sizeof got) == 0);
  float scale_x = 0.0f, scale_y = 0.0f;
  SDL_RenderGetScale(renderer, &scale_x, &scale_y);
  CHECK(std::fabs(scale_x - 0.75f) < 0.001f && std::fabs(scale_y - 1.25f) < 0.001f);
  SDL_RenderGetClipRect(renderer, &got);
  CHECK(SDL_RenderIsClipEnabled(renderer) && std::memcmp(&got, &old_clip, sizeof got) == 0);
  SDL_BlendMode blend = SDL_BLENDMODE_NONE;
  CHECK(SDL_GetRenderDrawBlendMode(renderer, &blend) == 0 && blend == SDL_BLENDMODE_ADD);
  Uint8 red = 0, green = 0, blue = 0, alpha = 0;
  CHECK(SDL_GetRenderDrawColor(renderer, &red, &green, &blue, &alpha) == 0);
  CHECK(red == 7 && green == 8 && blue == 9 && alpha == 10);

  clear(renderer, 26, 37, 48);
  snapshot(surface, before);
  environment_fx_draw(&state, renderer, SDL_Rect{0, 0, width, height}, nullptr, &weather,
                      0.0, 0.0, 1.0, 3, 1, 1, 1, 0);
  CHECK(count_changed(surface, before, SDL_Rect{0, 0, width, height}, background) == 0);

  std::vector<uint8_t> lightning_pixels((size_t)width * height, 0);
  for (int y = 0; y < height / 2; ++y)
    std::fill(lightning_pixels.begin() + (size_t)y * width,
              lightning_pixels.begin() + (size_t)(y + 1) * width, 255);
  EnvironmentFxReceiver sky_receiver = {lightning_pixels.data(), width, height, width, 8, 0, 0, 1.0};
  WeatherState lightning_weather = {};
  lightning_weather.enabled = 1;
  lightning_weather.seconds = 30.25;
  lightning_weather.storm = 0.65;
  lightning_weather.strike_age = 0.25;
  lightning_weather.event_id = 0x13579bdfU;

  clear(renderer, 26, 37, 48);
  snapshot(surface, before);
  environment_fx_draw(&state, renderer, SDL_Rect{0, 0, width, height}, &sky_receiver, &lightning_weather,
                      0.0, 0.0, 1.0, 2, 0, 0, 0, 0);
  CHECK(image_energy(surface, before) == 0);

  lightning_weather.lightning = 0.15;
  clear(renderer, 26, 37, 48);
  snapshot(surface, before);
  environment_fx_draw(&state, renderer, SDL_Rect{0, 0, width, height}, &sky_receiver, &lightning_weather,
                      0.0, 0.0, 1.0, 2, 0, 0, 0, 0);
  CHECK(changed_pixels(surface, before, SDL_Rect{0, 0, width, height / 2}) > 0);
  CHECK(changed_pixels(surface, before, SDL_Rect{0, height / 2, width, height / 2}) == 0);
  std::vector<Uint32> normal_lightning((size_t)width * height);
  snapshot(surface, normal_lightning);
  CHECK(max_neighbor_jump(normal_lightning,width,SDL_Rect{0,0,width,height/2})<=6);
  uint64_t normal_sky_energy = image_energy(surface, before);
  CHECK(normal_sky_energy > 0);

  clear(renderer, 26, 37, 48);
  snapshot(surface, before);
  environment_fx_draw(&state, renderer, SDL_Rect{0, 0, width, height}, &sky_receiver, &lightning_weather,
                      0.0, 0.0, 1.0, 2, 0, 0, 0, 0);
  std::vector<Uint32> repeated_lightning((size_t)width * height);
  snapshot(surface, repeated_lightning);
  CHECK(repeated_lightning == normal_lightning);

  std::fill(lightning_pixels.begin() + (size_t)(height / 2) * width, lightning_pixels.end(), 127);
  EnvironmentFxReceiver course_receiver = {lightning_pixels.data(), width, height, width, 9, 0, 0, 1.0};
  clear(renderer, 26, 37, 48);
  snapshot(surface, before);
  environment_fx_draw(&state, renderer, SDL_Rect{0, 0, width, height}, &course_receiver, &lightning_weather,
                      0.0, 0.0, 1.0, 2, 0, 0, 0, 0);
  uint64_t normal_course_energy = image_energy(surface, before);
  CHECK(changed_pixels(surface, before, SDL_Rect{0, height / 2, width, height / 2}) > 0);

  clear(renderer, 26, 37, 48);
  snapshot(surface, before);
  environment_fx_draw(&state, renderer, SDL_Rect{0, 0, width, height}, &course_receiver, &lightning_weather,
                      0.0, 0.0, 1.0, 2, 0, 0, 1, 0);
  uint64_t reduced_course_energy = image_energy(surface, before);
  CHECK(normal_course_energy > reduced_course_energy * 2);

  environment_fx_destroy(&state);
  CHECK(state == nullptr);
  SDL_DestroyRenderer(renderer);
  SDL_FreeSurface(surface);
  try_d3d_runtime();
  SDL_Quit();
  std::printf("PASS environment FX: %d assertions, D3DCompile shader pair and software fallback mask, clip, and state restoration\n", checks);
  return 0;
}

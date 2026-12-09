#include "port/environment.h"
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#undef main
static int checks;
#define CHECK(x) do { checks++; if (!(x)) { fprintf(stderr, "FAIL line %d: %s\n", __LINE__, #x); exit(1); } } while (0)
static Uint32 pixel(SDL_Surface *s, int x, int y) {
  return ((Uint32 *)((Uint8 *)s->pixels + y * s->pitch))[x];
}
static void clear(SDL_Renderer *r) {
  SDL_RenderSetClipRect(r, NULL);
  SDL_SetRenderDrawColor(r, 160, 190, 90, 255);
  SDL_RenderClear(r);
}
int main(void) {
  EnvironmentConfig c = environment_defaults();
  EnvironmentSample s = environment_sample(&c, 1e9);
  CHECK(!c.enabled && !c.day_night);
  CHECK(!c.regional_weather && !c.overlay_suppressed);
  CHECK(s.red == 255 && s.green == 255 && s.blue == 255 && s.rain == 0 && s.cloud == 0);
  c.enabled = 1; c.hour = 12;
  s = environment_sample(&c, 0);
  CHECK(s.red == 255 && s.green == 255 && s.blue == 255);
  c.hour = 0;
  s = environment_sample(&c, 0);
  CHECK(s.red >= 100 && s.blue > s.red && s.red < 150);
  EnvironmentSample midnight = s;
  c.hour = 24; s = environment_sample(&c, 0);
  CHECK(s.red == midnight.red && s.green == midnight.green && s.blue == midnight.blue);
  c.hour = 12; c.day_night = 1; c.cycle_minutes = 1;
  CHECK(environment_sample(&c, 0).hour == 6);
  CHECK(environment_sample(&c, 600).hour == 12);
  CHECK(environment_sample(&c, 1200).hour == 18);
  CHECK(environment_sample(&c, 1500).hour == 0);
  CHECK(environment_sample(&c, 1800).hour == 6); // Old preview length cannot accelerate it.
  unsigned daylight=0, night=0;
  for (unsigned second=0; second<5400; ++second) {
    double hour=environment_sample(&c,second).hour;
    CHECK(hour>=0 && hour<24);
    CHECK(fabs(hour-environment_cycle_hour(&c,second+1800))<1e-10);
    if(second<1800) { if(hour>=6 && hour<18)daylight++;else night++; }
    double next=environment_cycle_hour(&c,second+1), delta=fmod(next-hour+24,24);
    CHECK(delta>0 && delta<.021); // Smooth dawn, dusk, midnight and loop rollover.
    EnvironmentSample a=environment_sample(&c,second),b=environment_sample(&c,second+1);
    CHECK(abs(a.red-b.red)<=2 && abs(a.green-b.green)<=2 && abs(a.blue-b.blue)<=2);
  }
  CHECK(daylight==1200 && night==600);
  CHECK(environment_sample(&c,0).hour==environment_sample(&c,1800*1000).hour);
  c.day_minutes=NAN;c.night_minutes=INFINITY;
  CHECK(environment_sample(&c,600).hour==12);
  c.cycle_minutes = 0; c.hour = NAN; c.cloud_strength = INFINITY;
  s = environment_sample(&c, INFINITY);
  CHECK(isfinite(s.hour) && isfinite(s.cloud));
  c = environment_defaults(); c.enabled = 1; c.hour = 12;
  double clear_cloud = environment_sample(&c, 0).cloud;
  c.weather = 1;
  CHECK(environment_sample(&c, 0).cloud > clear_cloud && environment_sample(&c, 0).rain == 0);
  c.weather = 2; CHECK(environment_sample(&c, 0).rain > 0);
  double dx, dy;
  c.hour = 9;
  EnvironmentSample morning = environment_sample(&c, 0);
  c.hour = 15;
  EnvironmentSample afternoon = environment_sample(&c, 0);
  CHECK(fabs(morning.sun_x*morning.sun_x + morning.sun_y*morning.sun_y + morning.sun_z*morning.sun_z - 1) < 1e-6);
  CHECK(morning.sun_x > 0 && afternoon.sun_x < 0 && morning.sun_y > 0);
  CHECK(environment_shadow_slope(&morning, -16, -8, 16, -8, &dx, &dy));
  double morning_dx = dx;
  CHECK(environment_shadow_slope(&afternoon, -16, -8, 16, -8, &dx, &dy));
  CHECK(dx > morning_dx);
  CHECK(!environment_shadow_slope(&afternoon, 0, 0, 0, 0, &dx, &dy) && dx == 0 && dy == 0);
  c.hour = 0; s = environment_sample(&c, 0);
  CHECK(s.sun_strength>0 && s.sun_strength<.2 && s.sun_y>0 && s.daylight==0);
  CHECK(environment_shadow_slope(&s,-16,-8,16,-8,&dx,&dy));
  c.moon_strength=0;s=environment_sample(&c,0);
  CHECK(s.sun_strength==0 && !environment_shadow_slope(&s,-16,-8,16,-8,&dx,&dy));
  c.rain_strength = 0; CHECK(environment_sample(&c, 0).rain == 0);
  c.regional_weather = 1; c.regional_cloud = .8; c.regional_rain = .6; c.regional_storm = .4;
  s = environment_sample(&c, 0);
  CHECK(s.cloud == .8 && s.rain == .6 && s.red < 255);
  c.overlay_suppressed = 1;
  EnvironmentSample suppressed = environment_sample(&c, 0);
  CHECK(suppressed.red == s.red && suppressed.cloud == s.cloud && suppressed.rain == s.rain);
  c.regional_weather = c.overlay_suppressed = 0;
  EnvironmentConfig timed=environment_defaults();timed.enabled=timed.day_night=1;
  for(int i=0;i<18000;i++){
    double now=i*.1+.027,held=environment_light_seconds(&timed,now);
    CHECK(held<=now+1e-9&&now-held<1.0/15+1e-9);
    EnvironmentSample exact=environment_sample(&timed,now),bounded=environment_sample(&timed,held);
    CHECK(abs((int)exact.red-bounded.red)<=1&&abs((int)exact.green-bounded.green)<=1&&abs((int)exact.blue-bounded.blue)<=1);
    // The sun/moon direction flips at the horizon while key energy is zero.
    // Bound actual directional energy, including that legitimate transition.
    CHECK(fabs(exact.sun_x*exact.sun_strength-bounded.sun_x*bounded.sun_strength)<.002&&
          fabs(exact.sun_y*exact.sun_strength-bounded.sun_y*bounded.sun_strength)<.002&&
          fabs(exact.sun_z*exact.sun_strength-bounded.sun_z*bounded.sun_strength)<.002);
  }
  timed.shadow_cache=0;CHECK(environment_light_seconds(&timed,12.345)==12.345);
  timed.shadow_cache=1;timed.day_night=0;CHECK(environment_light_seconds(&timed,12.345)==12.345);
  timed.day_night=1;timed.lighting_hz=NAN;CHECK(isfinite(environment_light_seconds(&timed,INFINITY)));
  CHECK(SDL_Init(0) == 0);
  SDL_Surface *surface = SDL_CreateRGBSurfaceWithFormat(0, 320, 240, 32, SDL_PIXELFORMAT_ARGB8888);
  CHECK(surface != NULL);
  EnvironmentConfig weather_shadow=environment_defaults();EnvironmentSample weather_light={0};
  double previous=1,softness=0;
  for(int i=0;i<=100;i++){
    weather_light.cloud=i/100.;double transmission=environment_shadow_transmission(&weather_shadow,&weather_light);
    double soft=environment_shadow_softness(&weather_shadow,&weather_light);
    CHECK(transmission<=previous&&transmission>=0);CHECK(soft>=softness);previous=transmission;softness=soft;
  }
  CHECK(previous==0);weather_shadow.weather_shadows=0;weather_light.cloud=1;
  CHECK(fabs(environment_shadow_transmission(&weather_shadow,&weather_light)-.35)<.000001);
  CHECK(environment_shadow_softness(&weather_shadow,&weather_light)==weather_shadow.shadow_softness);
  SDL_Renderer *r = SDL_CreateSoftwareRenderer(surface);
  CHECK(r != NULL);
  EnvironmentRenderer state = {0};
  SDL_Rect course = {20, 30, 280, 180};
  clear(r);
  Uint32 original = pixel(surface, 100, 100);
  c.enabled = 0; environment_draw(&state, r, course, &c, 10, 0, 0, 1);
  CHECK(pixel(surface, 100, 100) == original && state.cloud == NULL);
  c.enabled = 1; c.hour = 0; c.weather = 0; c.cloud_strength = 0;
  SDL_Rect clip = {40, 40, 200, 150};
  SDL_RenderSetClipRect(r, &clip);
  SDL_SetRenderDrawBlendMode(r, SDL_BLENDMODE_ADD);
  SDL_SetRenderDrawColor(r, 1, 2, 3, 4);
  environment_draw(&state, r, course, &c, 10, 0, 0, 1);
  CHECK(pixel(surface, 100, 100) != original);
  CHECK(pixel(surface, 0, 0) == original && pixel(surface, 25, 35) == original);
  SDL_Rect restored; SDL_RenderGetClipRect(r, &restored);
  CHECK(SDL_RenderIsClipEnabled(r) && memcmp(&clip, &restored, sizeof clip) == 0);
  SDL_BlendMode blend; SDL_GetRenderDrawBlendMode(r, &blend);
  CHECK(blend == SDL_BLENDMODE_ADD);
  Uint8 red, green, blue, alpha; SDL_GetRenderDrawColor(r, &red, &green, &blue, &alpha);
  CHECK(red == 1 && green == 2 && blue == 3 && alpha == 4);
  c.hour = 12; c.weather = 2; c.cloud_strength = 1; c.rain_strength = 1;
  clear(r); environment_draw(&state, r, course, &c, 10, 0, 0, 1);
  CHECK(state.cloud != NULL);
  Uint32 snapshot[320*240]; memcpy(snapshot, surface->pixels, sizeof snapshot);
  clear(r); environment_draw(&state, r, course, &c, 10, 0, 0, 1);
  CHECK(memcmp(snapshot, surface->pixels, sizeof snapshot) == 0);
  clear(r); environment_draw(&state, r, course, &c, 10.25, 0, 0, 1);
  CHECK(memcmp(snapshot, surface->pixels, sizeof snapshot) != 0);
  CHECK(pixel(surface, 0, 0) == original);
  environment_destroy(&state); CHECK(state.cloud == NULL);
  SDL_DestroyRenderer(r); SDL_FreeSurface(surface); SDL_Quit();
  printf("PASS environment: %d assertions, software render with no window\n", checks);
  return 0;
}

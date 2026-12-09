#include "port/weather_state.h"
#include <assert.h>
#include <math.h>
#include <stdio.h>
#include <string.h>
int main(void) {
  int count = 0;
  WeatherState off = weather_state_sample(0, 3, 1, 10, 0, 7);
  assert(!off.enabled && off.rain == 0 && off.lightning == 0); count++;
  WeatherState invalid = weather_state_sample(1, 99, NAN, NAN, NAN, 7);
  assert(isfinite(invalid.seconds) && isfinite(invalid.hour) && invalid.rain == 0); count++;
  WeatherState day = weather_state_sample(1, 0, 1, 0, 12, 7);
  WeatherState night = weather_state_sample(1, 0, 1, 0, 0, 7);
  assert(day.night == 0 && night.night == 1); count++;
  WeatherState wildlife={0};wildlife.enabled=1;wildlife.night=1;
  assert(weather_night_activity(&wildlife)==1);count++;
  wildlife.night=0;assert(weather_night_activity(&wildlife)==0);count++;
  wildlife.night=1;double previous_activity=1;
  for(int i=0;i<=1000;i++){
    wildlife.rain=i/1000.;double a=weather_night_activity(&wildlife);
    assert(a>=0&&a<=previous_activity&&previous_activity-a<.0021);count++;
    previous_activity=a;
  }
  assert(previous_activity==0);count++;wildlife.rain=.25;
  assert(weather_night_activity(&wildlife)>.5&&weather_night_activity(&wildlife)<.6);count++;
  wildlife.wind=.7;assert(weather_night_activity(&wildlife)<.06);count++;
  wildlife.storm=1;assert(weather_night_activity(&wildlife)==0);count++;
  wildlife.wildlife_legacy=1;assert(weather_night_activity(&wildlife)==1);count++;
  wildlife.wildlife_legacy=0;wildlife.rain=wildlife.storm=wildlife.wind=0;
  wildlife.night=.5;assert(weather_night_activity(&wildlife)==.5);count++;
  wildlife.night=1;wildlife.rain=NAN;assert(weather_night_activity(&wildlife)==0);count++;
  wildlife.rain=0;wildlife.wind=INFINITY;assert(weather_night_activity(&wildlife)==0);count++;
  wildlife.enabled=0;assert(weather_night_activity(&wildlife)==0&&weather_night_activity(NULL)==0);count++;
  uint32_t last = 0; double flash_time = -100, previous_flash = -100;
  int events = 0, thunder = 0, lit = 0;
  for (int i = 0; i < 18000; i++) {
    double t = i * 0.01;
    WeatherState s = weather_state_sample(1, 3, 1, t, 20, 7);
    WeatherState same = weather_state_sample(1, 3, 1, t, 20, 7);
    assert(!memcmp(&s, &same, sizeof s)); count++;
    assert(s.rain == 1 && s.storm == 1 && s.lightning >= 0 && s.lightning <= 1); count++;
    assert(hypot(s.wind_x, s.wind_z) <= 1); count++;
    if (s.event_id && s.event_id != last) {
      last = s.event_id; events++; previous_flash = flash_time; flash_time = t - s.strike_age;
      assert(flash_time - previous_flash >= 13); count++;
      assert(s.thunder_age < 0); count++;
    }
    if (s.lightning > .01) { lit++; assert(s.thunder_age < 0); count++; }
    if (s.thunder_age >= 0 && s.thunder_age < .01) { thunder++; assert(t - flash_time >= 1.19); count++; }
  }
  assert(events == 10 && thunder == 10 && lit > 100); count++;
  uint32_t checked=0;double prior_peak=-1;int varied=0;
  for(int i=0;i<18000;i++) {
    WeatherState event=weather_state_sample(1,3,1,i*.01,20,7);
    if(!event.event_id||event.event_id==checked)continue;
    checked=event.event_id;double start=event.seconds-event.strike_age,peak=0;
    int pulses=0,on=0;
    for(int j=0;j<400;j++) {
      WeatherState frame=weather_state_sample(1,3,1,start+j*.002,20,7);
      int bright=frame.lightning>.002;
      if(bright&&!on)pulses++;on=bright;
      if(frame.lightning>peak)peak=frame.lightning;
    }
    assert(pulses==2);count++;
    if(prior_peak>=0&&fabs(peak-prior_peak)>.005)varied=1;
    prior_peak=peak;
  }
  assert(varied);count++;
  WeatherState zero = weather_state_sample(1, 3, 0, 50, 0, 7);
  assert(zero.rain == 0 && zero.storm == 0 && zero.event_id == 0); count++;
  WeatherSurfaceTuning tuning=weather_surface_defaults();
  assert(weather_surface_load(&tuning,"data/weather-surfaces.csv"));count++;
  WeatherSurfaceState wet={0},slow={0},fast={0};
  for(int i=0;i<1800;i++)weather_surface_update(&wet,&tuning,1,1,0,.5,.01);
  assert(wet.wetness>.94&&wet.puddles>.1&&wet.puddles<wet.wetness);count++;
  for(int i=0;i<180;i++)weather_surface_update(&slow,&tuning,1,1,0,.5,.1);
  assert(fabs(slow.wetness-wet.wetness)<1e-9&&fabs(slow.puddles-wet.puddles)<.003);count++;
  double previous=wet.wetness;weather_surface_update(&wet,&tuning,0,0,0,1,0);
  assert(wet.wetness==previous);count++;
  fast=wet;slow=wet;
  for(int i=0;i<1000;i++){weather_surface_update(&fast,&tuning,0,0,0,1,.1);weather_surface_update(&slow,&tuning,0,1,1,0,.1);}
  assert(fast.wetness<.05&&slow.wetness>fast.wetness*3&&fast.evaporation>0);count++;
  for(int i=0;i<2000;i++)weather_surface_update(&fast,&tuning,0,0,0,1,.1);
  assert(fast.wetness==0&&fast.puddles==0&&fast.evaporation==0);count++;
  weather_surface_update(&fast,&tuning,NAN,NAN,NAN,NAN,NAN);
  assert(isfinite(fast.wetness)&&isfinite(fast.puddles));count++;
  WeatherState strike=weather_state_sample(1,3,1,6,14,7);
  double start=strike.seconds-strike.strike_age;
  WeatherState sharp=weather_state_sample(1,3,1,start+.012,14,7);
  assert(sharp.lightning>.12);count++;
  WeatherState condition={0};condition.enabled=1;
  assert(weather_condition(NULL)==0&&weather_condition(&condition)==0);count++;
  condition.cloud=.4;assert(weather_condition(&condition)==1);count++;
  condition.cloud=.8;assert(weather_condition(&condition)==2);count++;
  condition.rain=.3;assert(weather_condition(&condition)==3);count++;
  condition.rain=.9;assert(weather_condition(&condition)==4);count++;
  condition.storm=.8;assert(weather_condition(&condition)==5);count++;
  condition.rain=0;assert(weather_condition(&condition)==2);count++;
  condition.enabled=0;assert(weather_condition(&condition)==0);count++;
  printf("PASS weather state: %d checks, %d separated lightning/thunder events\n", count, events);
  return 0;
}

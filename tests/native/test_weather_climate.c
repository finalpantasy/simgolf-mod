#include "port/weather_climate.h"
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
static int checks;
#define CHECK(x) do { ++checks; if (!(x)) { fprintf(stderr,"FAIL line %d: %s\n",__LINE__,#x); return 1; } } while(0)
int main(void) {
  WeatherClimateTable table = {0};
  CHECK(weather_climate_load(&table,"data/weather-climate.csv") == 60);
  WeatherClimateTable before = table;
  CHECK(!weather_climate_load(&table,"does-not-exist.csv"));
  CHECK(!memcmp(&before,&table,sizeof table));
  FILE *bad = fopen("build/weather-climate/invalid.csv","w"); CHECK(bad != NULL);
  fputs("Links,0,100,0,0,0,0,1\n",bad); fclose(bad);
  CHECK(!weather_climate_load(&table,"build/weather-climate/invalid.csv"));
  CHECK(!memcmp(&before,&table,sizeof table));
  int counts[3][4] = {{0}};
  for (unsigned seed = 1; seed <= 10000; ++seed) {
    WeatherClimate a = {0}, b = {0}, c = {0};
    weather_climate_update(&a,&table,"Scotland",3,0,seed,0,4);
    weather_climate_update(&b,&table,"Las Vegas",1,0,seed,0,4);
    weather_climate_update(&c,&table,"Las Vegas",1,3*1024,seed,0,4);
    counts[0][a.kind]++; counts[1][b.kind]++; counts[2][c.kind]++;
    CHECK(a.rain >= 0 && a.rain <= 1 && a.cloud >= 0 && a.cloud <= 1 && a.storm <= a.rain);
    CHECK(a.season == 0 && c.season == 1);
  }
  for (int r=0;r<3;++r) for(int k=0;k<4;++k) CHECK(counts[r][k] > 25);
  CHECK(counts[0][0] > 2000 && counts[0][0] < 3600); // Scotland has real clear spells.
  CHECK(counts[1][0] > 7000 && counts[1][0] < 8200); // Desert is often dry, occasionally wet.
  CHECK(counts[0][2] > counts[1][2]*2);
  CHECK(counts[2][0] > counts[1][0]+250); // Summer changes the odds.
  WeatherClimate a={0},b={0};
  weather_climate_update(&a,&table,"Scotland",3,0,17,100,1);
  b=a;
  weather_climate_update(&a,&table,"Scotland",3,0,17,100,1);
  CHECK(!memcmp(&a,&b,sizeof a)); // Pause preserves the front and fade.
  CHECK(a.next >= 145 && a.next <= 175);
  double max_step=0;
  for (unsigned run=1;run<=10;++run) {
  memset(&a,0,sizeof a);
  weather_climate_update(&a,&table,"Scotland",3,0,run,100,1); b=a;
  double previous=a.rain;
  for(int i=1;i<=3000;++i) {
    double seconds=100+i*.1;
    weather_climate_update(&a,&table,"Scotland",3,0,run,seconds,1);
    weather_climate_update(&b,&table,"Scotland",3,0,run,seconds,1);
    CHECK(!memcmp(&a,&b,sizeof a));
    double step=fabs(a.rain-previous); if(step>max_step)max_step=step;
    CHECK(step < .007 && a.storm <= a.rain+1e-12);
    previous=a.rain;
  }
  CHECK(a.front >= 4);
  }
  CHECK(max_step > 0);
  double wettest=0, driest=2;
  for (unsigned year=0;year<100;++year) {
    WeatherClimate year_weather={0};
    weather_climate_update(&year_weather,&table,"Scotland",3,year*8192,17,0,4);
    if (year_weather.year_rain_scale>wettest) wettest=year_weather.year_rain_scale;
    if (year_weather.year_rain_scale<driest) driest=year_weather.year_rain_scale;
  }
  CHECK(driest < .8 && wettest > 1.2);
  weather_climate_update(&a,&table,"Las Vegas",1,0,17,401,4);
  CHECK(a.front == 1); // Course identity invalidates the previous region.
  weather_climate_update(&a,&table,"Unknown custom course",3,6*1024,17,402,4);
  CHECK(a.initialized && a.season == 2); // Theme fallback, original autumn.
  b=a; weather_climate_update(&a,&table,"Unknown custom course",3,6*1024,17,NAN,NAN);
  CHECK(!memcmp(&a,&b,sizeof a));
  WeatherAirTable air={0};CHECK(weather_air_load(&air,"data/weather-air.csv")==20);
  WeatherAirTable air_before=air;CHECK(!weather_air_load(&air,"missing-air.csv"));CHECK(!memcmp(&air,&air_before,sizeof air));
  bad=fopen("build/weather-climate/invalid-air.csv","w");CHECK(bad!=NULL);
  fputs("Parkland,14,24,15,65,67,72,7,nan\n",bad);fclose(bad);
  CHECK(!weather_air_load(&air,"build/weather-climate/invalid-air.csv"));CHECK(!memcmp(&air,&air_before,sizeof air));
  double sc_cool=100,sc_warm=-100,vegas_cool=100,vegas_warm=-100;
  for(unsigned seed=1;seed<=1000;++seed) {
    WeatherAir sc={0},vegas={0};
    weather_air_update(&sc,&air,"Scotland",3,3*1024,seed,1,0,15,0,0);
    weather_air_update(&vegas,&air,"Las Vegas",1,3*1024,seed,1,0,15,0,0);
    CHECK(sc.initialized&&vegas.initialized&&sc.c<vegas.c&&sc.rh>vegas.rh);
    CHECK(sc.c>=-45&&sc.c<=55&&vegas.c>=-45&&vegas.c<=55&&sc.rh>=5&&sc.rh<=100&&vegas.rh>=5&&vegas.rh<=100);
    sc_cool=fmin(sc_cool,sc.c);sc_warm=fmax(sc_warm,sc.c);
    vegas_cool=fmin(vegas_cool,vegas.c);vegas_warm=fmax(vegas_warm,vegas.c);
  }
  CHECK(sc_cool<15&&sc_warm>20&&vegas_cool<33&&vegas_warm>40);
  WeatherAir dry={0},wet={0},night={0};
  weather_air_update(&dry,&air,"Parkland",0,0,7,1,0,15,0,0);
  weather_air_update(&wet,&air,"Parkland",0,0,7,1,0,15,1,1);
  weather_air_update(&night,&air,"Parkland",0,0,7,1,0,3,0,0);
  CHECK(wet.rh>dry.rh&&wet.c<dry.c&&night.c<dry.c&&night.rh>dry.rh);
  WeatherAir frozen=wet;weather_air_update(&wet,&air,"Parkland",0,0,7,1,0,15,1,1);CHECK(!memcmp(&wet,&frozen,sizeof wet));
  weather_air_update(&wet,&air,"Parkland",0,0,7,1,NAN,15,1,1);CHECK(!memcmp(&wet,&frozen,sizeof wet));
  WeatherAir fast=dry,slow=dry;
  for(int i=1;i<=1800;++i)weather_air_update(&fast,&air,"Parkland",0,0,7,1,i/30.0,15,1,1);
  for(int i=1;i<=3600;++i)weather_air_update(&slow,&air,"Parkland",0,0,7,1,i/60.0,15,1,1);
  CHECK(fabs(fast.c-slow.c)<1e-8&&fabs(fast.rh-slow.rh)<1e-8);
  CHECK(fast.rh>dry.rh&&fast.rh<96&&fast.c<dry.c);
  WeatherAir custom={0};weather_air_update(&custom,&air,"Unknown course",3,7*1024,1,4,0,14,NAN,NAN);
  CHECK(custom.initialized&&isfinite(custom.c)&&isfinite(custom.rh));
  printf("PASS weather climate: %d checks; Scotland clear/rain %d/%d, desert spring %d/%d, summer %d/%d of10000\n",
    checks,counts[0][0],counts[0][2],counts[1][0],counts[1][2],counts[2][0],counts[2][2]);
  return 0;
}

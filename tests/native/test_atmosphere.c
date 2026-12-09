#include "port/atmosphere.h"
#include "port/weather_state.h"
#include "port/weather_climate.h"
#include <stdio.h>
#include <stdlib.h>
#include <math.h>
#include <string.h>
static int checks;
#define CHECK(x) do{checks++;if(!(x)){fprintf(stderr,"FAIL atmosphere line%d: %s\n",__LINE__,#x);exit(1);}}while(0)
int main(void){
  AtmosphereTuning t=atmosphere_defaults();CHECK(atmosphere_load(&t,"data/weather-atmosphere.csv"));
  AtmosphereSample dawn=atmosphere_sample(&t,0,6,8,96,.4,0,.15,72);
  AtmosphereSample dry=atmosphere_sample(&t,0,6,8,40,.4,0,.15,72);
  AtmosphereSample noon=atmosphere_sample(&t,0,12,20,96,.4,0,.15,72);
  AtmosphereSample gust=atmosphere_sample(&t,0,6,8,96,.4,0,1.4,72);
  CHECK(dawn.mist>.1&&dry.mist==0&&noon.mist==0&&gust.mist<dawn.mist*.1);
  CHECK(atmosphere_sample(&t,0,17.2,18,60,0,0,0,72).golden>.25);
  CHECK(atmosphere_sample(&t,0,17.2,18,60,1,1,0,72).golden<.02);
  double min=9,max=0;
  for(int i=0;i<12000;i++){
    double sec=i/60.0;AtmosphereSample a=atmosphere_sample(&t,sec,6,8,96,.4,0,.15,72);
    AtmosphereSample b=atmosphere_sample(&t,sec+.0001,6,8,96,.4,0,.15,72);
    CHECK(a.gust>=.6&&a.gust<=1.4&&isfinite(a.drift));
    CHECK(fabs((b.drift-a.drift)/.0001-a.gust)<.0001);
    if(a.gust<min)min=a.gust;if(a.gust>max)max=a.gust;
    AtmosphereSample repeat=atmosphere_sample(&t,sec,6,8,96,.4,0,.15,72);CHECK(!memcmp(&repeat,&a,sizeof a));
  }
  CHECK(max-min>.4);CHECK(atmosphere_sample(&t,11,6,8,96,.4,0,.15,72).gust!=atmosphere_sample(&t,11,6,8,96,.4,0,.15,91).gust);
  float height[25];for(int i=0;i<25;i++)height[i]=40;height[12]=0;
  double basin=atmosphere_basin(height,5,5,0,0);height[12]=80;
  CHECK(basin>.9&&atmosphere_basin(height,5,5,0,0)<.2);
  CHECK(atmosphere_basin(height,5,5,-400,0)==0&&atmosphere_basin(NULL,5,5,0,0)==0);
  height[12]=0;uint8_t mask[64];memset(mask,127,sizeof mask);mask[0]=255;mask[1]=64;mask[2]=160;
  float verts[24]={0,8,0,0,0,0,0,0, 8,8,0,0,0,0,0,0, 0,0,0,0,0,0,0,0};
  float world[9]={-10,0,-10,10,0,-10,-10,0,10};int32_t batches[5]={0,3,0,0,2};
  atmosphere_receivers(mask,8,8,verts,world,batches,1,3,8,8,height,5,5);
  CHECK(mask[0]==255&&mask[1]==64&&mask[2]==160&&mask[8]>=140&&mask[63]==127);
  AtmosphereTuning saved=t;FILE *f=fopen("build/weather-atmosphere/invalid.csv","w");CHECK(f);fputs("mist_strength,nan\n",f);fclose(f);
  CHECK(!atmosphere_load(&t,"build/weather-atmosphere/invalid.csv")&&!memcmp(&t,&saved,sizeof t));
  WeatherSurfaceTuning surface=weather_surface_defaults();surface.puddle_drain=t.puddle_drain;
  WeatherSurfaceState wet={1,.7,0};for(int i=0;i<3600;i++)weather_surface_update(&wet,&surface,0,0,0,.2,1.0/30);
  CHECK(wet.puddles>wet.wetness*3&&wet.puddles>.1&&wet.wetness<.05);
  WeatherSurfaceState paused=wet;weather_surface_update(&wet,&surface,0,0,0,.2,0);CHECK(!memcmp(&wet,&paused,sizeof wet));
  WeatherClimateTable table={0};CHECK(weather_climate_load(&table,"data/weather-climate.csv"));
  WeatherClimate c={0};weather_climate_update(&c,&table,"Scotland",3,0,2,0,3);
  c.rain=c.storm=0;c.cloud=.2;c.target_rain=c.target_storm=1;c.target_cloud=1;c.next=180;c.front_started=0;c.lead_seconds=t.front_lead;
  for(int i=1;i<=300;i++)weather_climate_update(&c,&table,"Scotland",3,0,2,i/30.0,3);
  CHECK(c.cloud>.7&&c.rain==0&&c.storm==0);
  for(int i=301;i<=1800;i++)weather_climate_update(&c,&table,"Scotland",3,0,2,i/30.0,3);
  CHECK(c.rain>.9&&c.storm>.9);
  printf("PASS atmosphere: %d checks; dawn mist, golden hour, integral gusts, retention, cloud-first front, masks and invalid data\n",checks);
  return 0;
}

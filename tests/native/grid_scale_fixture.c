#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include "port/grid.h"
const GridArray grid_arrays[]={{0,1,0}};
// This fixture isolates configuration arithmetic, without relocated game arrays.
const int grid_count=0;
uintptr_t g_grid[1];
static double scale;
static int checks,failures;
double host_map_scale(void){return 1;}
double mods_get_num(const char *key,double fallback){(void)key;(void)fallback;return scale;}
void port_abort(const char *msg){fprintf(stderr,"unexpected abort: %s\n",msg);exit(3);}
void terrain_resize(int w,int h){(void)w;(void)h;}
void lamps_game_reset(void){}
void path_styles_reset(void){}
int crt_read(uint32_t fd,uint32_t buf,uint32_t n){(void)fd;(void)buf;(void)n;return -1;}
int crt_write(uint32_t fd,uint32_t buf,uint32_t n){(void)fd;(void)buf;(void)n;return -1;}
int crt_lseek(uint32_t fd,uint32_t off,uint32_t origin){(void)fd;(void)off;(void)origin;return -1;}
#define CHECK(x) do{checks++;if(!(x)){failures++;fprintf(stderr,"FAIL line %d: %s\n",__LINE__,#x);}}while(0)
int main(void){
  _putenv("SIMGOLF_MAP_SCALE=");
  const double values[]={1,2,4,10,10.24,1e100,INFINITY,NAN,-1,0};
  const int sides[]={50,70,100,158,160,160,160,50,50,50};
  for(int i=0;i<10;i++){
    scale=values[i];grid_init();CHECK(g_map_w==sides[i] && g_map_h==sides[i]);
    CHECK(g_map_w>=50 && g_map_w<=GRID_MAX_SIDE && !(g_map_w & 1));
  }
  _putenv("SIMGOLF_MAP_SCALE=1e309");grid_init();CHECK(g_map_w==160 && g_map_h==160);
  _putenv("SIMGOLF_MAP_SCALE=");
  printf("Map scale: %d checks, %d failures\n",checks,failures);
  return failures!=0;
}

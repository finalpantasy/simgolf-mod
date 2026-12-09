"""Production material state and save companion against real disposable files."""
import hashlib
import json
from pathlib import Path
import subprocess

ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'build/path-style-unit'
OUT.mkdir(parents=True,exist_ok=True)
fixture=r'''
#include <windows.h>
#include <stdio.h>
#include <stdint.h>
#include <string.h>
#include "port/grid.h"
int g_map_w=50,g_map_h=50;
uintptr_t g_grid[10];
static uint16_t flags[GRID_MAX_SIDE*GRID_MAX_SIDE];
static char selected[32]="original";
static const char *filename="fixture.sve";
static int enabled=1,invalidations,checks,fixture_tool;
uintptr_t grid_translate(uintptr_t a){(void)a;return (uintptr_t)flags;}
void terrain_hd_invalidate(void){invalidations++;}
const char *crt_real_path(unsigned fd){return fd==4?filename:NULL;}
const char *mods_get(const char *key){return !strcmp(key,"build.path_style")?selected:NULL;}
int mods_get_int(const char *key,int fallback){return !strcmp(key,"art.path_styles")?enabled:fallback;}
int mods_option_set(const char *key,const char *value){(void)key;snprintf(selected,sizeof selected,"%s",value);return 1;}
'''
production=(ROOT/'port/src/port/path_styles.c').read_text()
# Isolate the original memory-mapped tool register, just as the flag array and
# mod store above. Actual native input tests verify the real address binding.
register='*(int *)(uintptr_t)0x4c2854'
assert production.count(register)==1
fixture+=production.replace(register,'fixture_tool')+'\n'
fixture+=r'''
#define CHECK(c) do{checks++;if(!(c)){printf("FAIL line %d: %s\n",__LINE__,#c);return 1;}}while(0)
static void write_bytes(const char *p,const void *data,size_t n){FILE *f=fopen(p,"wb");if(!f)exit(3);fwrite(data,1,n,f);fclose(f);}
static void load(void){path_styles_save_field(4,1);path_styles_loaded();}
int main(void){
 fixture_tool=0;g_grid[9]=(uintptr_t)flags;
 write_bytes(filename,"original save data",18);
 path_styles_reset();path_styles_frame();
 CHECK(path_styles_selected()==0);path_styles_select(1);CHECK(path_styles_selected()==1);
 flags[7*50+13]=0x20;path_styles_frame();CHECK(path_styles_get(7,13)==1);CHECK(path_styles_get(13,7)==0);
 path_styles_select(2);flags[8*50+13]=0x20;path_styles_frame();CHECK(path_styles_get(8,13)==2);CHECK(path_styles_get(7,13)==1);
 CHECK(!path_styles_paint(-1,0,1));CHECK(!path_styles_paint(50,0,1));CHECK(!path_styles_paint(0,0,1));
 CHECK(!path_styles_paint(7,13,-1));CHECK(!path_styles_paint(7,13,PATH_STYLE_COUNT));CHECK(path_styles_paint(7,13,2));
 CHECK(path_styles_get(7,13)==2);CHECK(invalidations>0);
 for(int style=0;style<PATH_STYLE_COUNT;style++){
  path_styles_select(style);CHECK(path_styles_selected()==style);
  CHECK(strlen(path_style_name(style))>0);
  flags[12*50+style+3]=0x20;path_styles_frame();CHECK(path_styles_get(12,style+3)==style);
 }
 enabled=0;for(int style=0;style<PATH_STYLE_COUNT;style++){CHECK(path_styles_at(12,style+3)==0);CHECK(path_styles_get(12,style+3)==style);}
 CHECK(path_styles_at(7,13)==0);CHECK(path_styles_get(7,13)==2);
 flags[9*50+13]=0x20;path_styles_frame();CHECK(path_styles_get(9,13)==0);
 enabled=1;CHECK(path_styles_at(7,13)==2);
 fixture_tool=1;flags[10*50+13]=0x20;path_styles_frame();CHECK(path_styles_get(10,13)==0);fixture_tool=0;
 flags[8*50+13]=0;path_styles_frame();CHECK(path_styles_get(8,13)==0);
 CHECK(path_styles_paint(7,13,1));CHECK(path_styles_paint(9,13,2));
 path_styles_save_field(4,0);CHECK(path_styles_written(4,filename));
 uint32_t size,crc;CHECK(file_crc(filename,&size,&crc));CHECK(size==18);CHECK(crc==checksum(0,"original save data",18));
 FILE *f=fopen("fixture.sve.path-styles","rb");CHECK(f!=NULL);unsigned char good[sizeof(Header)+2500];
 CHECK(fread(good,1,sizeof good,f)==sizeof good);CHECK(fgetc(f)==EOF);fclose(f);
 path_styles_reset();CHECK(path_styles_get(7,13)==0);load();CHECK(path_styles_get(7,13)==1);CHECK(path_styles_get(9,13)==2);
 for(int style=0;style<PATH_STYLE_COUNT;style++)CHECK(path_styles_get(12,style+3)==style);
 // A load frame establishes its baseline, without repainting existing paths.
 path_styles_select(0);path_styles_frame();CHECK(path_styles_get(7,13)==1);
 for(int variant=0;variant<9;variant++){
  unsigned char bad[sizeof good];memcpy(bad,good,sizeof bad);Header h;memcpy(&h,bad,sizeof h);size_t n=sizeof bad;
  switch(variant){
   case 0:bad[0]='X';break;
   case 1:h.version=2;memcpy(bad,&h,sizeof h);break;
   case 2:h.w=160;memcpy(bad,&h,sizeof h);break;
   case 3:h.count=0xffffffffu;memcpy(bad,&h,sizeof h);break;
   case 4:n=sizeof(Header)-1;break;
   case 5:n--;break;
   case 6:bad[sizeof(Header)+7*50+13]=PATH_STYLE_COUNT;h.payload_crc=checksum(0,bad+sizeof(Header),2500);memcpy(bad,&h,sizeof h);break;
   case 7:bad[sizeof(Header)+20]^=1;break;
   case 8:h.save_crc^=1;memcpy(bad,&h,sizeof h);break;
  }
  write_bytes("fixture.sve.path-styles",bad,n);load();CHECK(path_styles_get(7,13)==0);CHECK(path_styles_get(9,13)==0);
 }
 write_bytes("fixture.sve.path-styles",good,sizeof good);write_bytes(filename,"changed save data!",18);load();CHECK(path_styles_get(7,13)==0);
 remove("fixture.sve.path-styles");load();CHECK(path_styles_get(7,13)==0);CHECK(!loading);
 write_bytes(filename,"original save data",18);write_bytes("fixture.sve.path-styles",good,sizeof good);
 load();CHECK(path_styles_get(7,13)==1);
 path_styles_reset();CHECK(path_styles_get(7,13)==0);CHECK(!baseline&&!loading);
 CHECK(path_styles_written(-1,filename));CHECK(path_styles_written(256,filename));
 path_styles_save_field(4,0);path_styles_closed(4);CHECK(path_styles_written(4,"missing.sve"));
 g_map_w=g_map_h=160;path_styles_reset();path_styles_frame();path_styles_select(PATH_STYLE_COUNT-1);
 flags[159*160+158]=0x20;path_styles_frame();CHECK(path_styles_get(159,158)==PATH_STYLE_COUNT-1);CHECK(path_styles_get(158,159)==0);
 path_styles_save_field(4,0);CHECK(path_styles_written(4,filename));load();CHECK(path_styles_get(159,158)==PATH_STYLE_COUNT-1);
 printf("PASS path materials: %d checks, placement, asymmetric coordinates, off switch, original save bytes, round trip, legacy, nine invalid companions, stale save and largest map\n",checks);
 return 0;
}
'''
source=OUT/'fixture.c'
source.write_text(fixture)
exe=OUT/'fixture.exe'
cmd=['F:/dev/tools_ext/llvm/bin/clang-cl.exe','--target=i686-pc-windows-msvc','/nologo','/O2','/D_CRT_SECURE_NO_WARNINGS','/I'+str(ROOT/'port/src'),str(source),'/Fe'+str(exe),'/link','/DYNAMICBASE:NO','/BASE:0x10000000','kernel32.lib']
built=subprocess.run(cmd,cwd=OUT,capture_output=True,text=True)
if built.returncode:
    print(built.stdout+built.stderr)
    raise SystemExit(built.returncode)
r=subprocess.run([str(exe)],cwd=OUT,capture_output=True,text=True)
(OUT/'result.json').write_text(json.dumps({'source_sha256':hashlib.sha256((ROOT/'port/src/port/path_styles.c').read_bytes()).hexdigest(),'return_code':r.returncode},indent=2))
(OUT/'result.log').write_text(r.stdout+r.stderr)
print(r.stdout+r.stderr,end='')
raise SystemExit(r.returncode)

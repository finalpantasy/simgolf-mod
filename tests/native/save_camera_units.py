"""Exercise production load focus and completed-field hook over mapped game memory."""
import pathlib, subprocess, sys
root = pathlib.Path(__file__).resolve().parents[2]
out = root / 'build/save-camera-units'
out.mkdir(parents=True, exist_ok=True)
(out / 'golf_protos.h').write_text('int crt_read(int,int,int); int crt_write(int,int,int);\n')
source = r'''
#include <windows.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include "port/grid.h"
int g_map_w=158, g_map_h=158;
static const char *setting;
static int calls, cx, cy, read_count=4;
const char *mods_get(const char *key) { return strcmp(key,"fixes.load_camera") ? NULL : setting; }
void hd_ui_camera_set(double x,double y) { calls++;cx=(int)x;cy=(int)y; }
static int drag_resets;
void place_drag_reset(void) { drag_resets++; }
/* Camera tests use vanilla addresses; roster routing has its own coverage. */
unsigned roster_address(unsigned addr) { return addr; }
void grid_save_tag(int fd,int reading) { (void)fd;(void)reading; }
void staff_save_tag(int fd,int reading) { (void)fd;(void)reading; }
void camera_tiles_save_field(int fd,int reading) { (void)fd;(void)reading; }
/* Lamp persistence has separate coverage; observe its shared save dispatch. */
static int lamp_save_calls,lamp_save_fd,lamp_save_reading;
void lamps_game_save_field(int fd,int reading) { lamp_save_calls++;lamp_save_fd=fd;lamp_save_reading=reading; }
static int narrative_calls, narrative_fd, narrative_reading;
void living_save_field(int fd,int reading) { narrative_calls++;narrative_fd=fd;narrative_reading=reading; }
int crt_read(int fd,int addr,int n) { (void)fd;(void)addr;(void)n;return read_count; }
int crt_write(int fd,int addr,int n) { (void)fd;(void)addr;return n; }
'''
source += 'void path_styles_save_field(int fd,int reading){(void)fd;(void)reading;}\nvoid path_styles_loaded(void){}\n'
source += '#include "'+str(root/'port/src/port/golf/save_camera.c').replace('\\','/')+'"\n'
source += '#include "'+str(root/'port/src/port/golf/map_save.c').replace('\\','/')+'"\n'
source += r'''
#define I(a) (*(int32_t *)(uintptr_t)(a))
#define S(a) (*(int16_t *)(uintptr_t)(a))
#define CHECK(c) do { checks++; if(!(c)) {printf("FAIL line %d\n",__LINE__);return 1;} }while(0)
int main(void) {
 if(!VirtualAlloc((void *)0x400000,0x200000,MEM_COMMIT|MEM_RESERVE,PAGE_READWRITE))return 2;
 int checks=0;
 I(0x568d08)=7;
 I(0x53e638)=1;CHECK(FUN_0040af70(0x822c78,4)==4);CHECK(drag_resets==1);
 CHECK(lamp_save_calls==1&&lamp_save_fd==7&&lamp_save_reading==1);
 I(0x53e638)=0;CHECK(FUN_0040af70(0x822c78,4)==4);CHECK(drag_resets==1);
 CHECK(lamp_save_calls==2&&lamp_save_fd==7&&lamp_save_reading==0);
 CHECK(narrative_calls==2&&narrative_fd==7&&narrative_reading==0);
 for(int size=50;size<=158;size+=108) {
  g_map_w=g_map_h=size;S(0x58bcba)=size-10;S(0x58bcbc)=size-11;
  calls=0;setting=NULL;I(0x53e638)=1;
  CHECK(FUN_0040af70(0x5a5a00,4)==4);CHECK(calls==1);CHECK(cx==size-10&&cy==size-11);
  CHECK(I(0x543d04)==-1);CHECK(I(0x4d2048)==size-10+1000);
  calls=0;read_count=3;CHECK(FUN_0040af70(0x5a5a00,4)==3);CHECK(calls==0);read_count=4;
  CHECK(FUN_0040af70(0x834170,4)==4);CHECK(calls==0);
  I(0x53e638)=0;CHECK(FUN_0040af70(0x5a5a00,4)==4);CHECK(calls==0);I(0x53e638)=1;
  setting="0";CHECK(FUN_0040af70(0x5a5a00,4)==4);CHECK(calls==0);
  setting="1";S(0x58bcba)=-1;I(0x575ab8+0x208)=size-8;I(0x575abc+0x208)=size-9;
  save_camera_focus();CHECK(cx==size-8&&cy==size-9);
  S(0x58bcba)=size;I(0x575ab8+0x208)=0;save_camera_focus();CHECK(cx==size/2&&cy==size/2);
 }
 printf("PASS save camera: %d production checks, original/largest maps, clubhouse/tee/center fallback, disabled fix, short read and write guards\n",checks);
 return 0;
}
'''
p=out/'test.c';p.write_text(source)
compiler=sys.argv[1] if len(sys.argv)>1 else 'F:/dev/tools_ext/llvm/bin/clang-cl.exe'
exe=out/'test.exe'
subprocess.run([compiler,'/nologo','/W4','/WX','/TC','/I'+str(out),'/I'+str(root/'port/src'),str(p),'/Fo:'+str(out/'test.obj'),'/Fe:'+str(exe),'/link','kernel32.lib'],cwd=out,check=True)
result=subprocess.run([str(exe)],capture_output=True,text=True,check=True,creationflags=0x08000000)
print(result.stdout,end='')

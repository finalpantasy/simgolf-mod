import pathlib, subprocess, sys
root=pathlib.Path(__file__).resolve().parents[2]; out=root/'build/staff-coordinate-units';out.mkdir(parents=True,exist_ok=True)
source=(root/'port/src/port/golf/staff.c').read_text()
start=source.index('int staff_tile_coord(int raw) {');end=source.index('int staff_paid_count(void) {',start)
helper=source[start:end]
code='''#include <stdint.h>
#include <stdlib.h>
#include <stdio.h>
#include "port/grid.h"
static unsigned serial = 1;
static const char *setting;
unsigned mods_serial(void) { return serial; }
const char *mods_get(const char *key) { (void)key; return setting; }
'''+helper+'''
int main(void) {
  int tests=0;
  for (int raw=0;raw<256;raw++) {
    int expected=raw<GRID_MAX_SIDE ? raw : (int8_t)raw;
    if(staff_tile_coord((int8_t)raw)!=expected) return 1;
    tests++;
  }
  setting="0";serial++;
  for(int raw=0;raw<256;raw++) {
    if(staff_tile_coord((int8_t)raw)!=(int8_t)raw) return 2;
    tests++;
  }
  setting="1";serial++;
  if(staff_tile_coord(-128)!=128 || staff_tile_coord(-97)!=159 || staff_tile_coord(-3)!=-3 || staff_tile_coord(-2)!=-2 || staff_tile_coord(-1)!=-1) return 3;
  printf("PASS: %d production staff byte checks, live vanilla switch, valid128..159 and legacy negative targets\\n",tests+5);
  return 0;
}
'''
p=out/'staff_coordinates.c';p.write_text(code);exe=out/'staff_coordinates.exe'
compiler=sys.argv[1] if len(sys.argv)>1 else 'clang-cl'
subprocess.run([compiler,'/nologo','/W4','/WX','/TC','/I'+str(root/'port/src'),str(p),'/Fo:'+str(out/'staff_coordinates.obj'),'/Fe:'+str(exe)],cwd=out,check=True)
result=subprocess.run([str(exe)],cwd=out,check=True,capture_output=True,text=True,creationflags=0x08000000|0x4000)
print(result.stdout,end='')

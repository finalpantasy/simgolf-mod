"""Issue30: run the configured production draw gate and protect its translator anchor."""
import json
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'port/tools/translate'))
from required_patches import validate_required_patches

cfg = json.loads((ROOT / 'port/tools/translate/golf.placement_practice.json').read_text())
name = 'FUN_0040f5c0'
anchor, replacement = cfg['patches'][name][0]
required = {name: cfg['required_patch_counts'][name]}
validate_required_patches([{'name': name, 'c': anchor}], required, cfg['patches'])
for count in (0, 2):
    try:
        validate_required_patches([{'name': name, 'c': anchor * count}], required, cfg['patches'])
    except ValueError:
        pass
    else:
        raise AssertionError('Changed skill draw anchor must block generation')
print('PASS 3 translator anchor checks')

# Compile the exact production replacement with instrumented dependencies.
# --baseline substitutes only the old call, leaving the assertions unchanged.
statement = anchor if '--baseline' in sys.argv else replacement
out = ROOT / 'build/practice-skill-contract' / ('baseline' if '--baseline' in sys.argv else 'fixed')
out.mkdir(parents=True, exist_ok=True)
code = r"""
#include <stdio.h>
#include <string.h>
#include <stdint.h>
typedef unsigned uint;
static char DAT_0051a068[96];
static int modern, calls, bad_args;
static int hud_on(void) { return modern; }
static int FUN_004049d0(char *s, int x, int y, uint32_t flags) {
  calls++;
  if (s != DAT_0051a068 || x != 494 || y != 540 || flags != 0x80007fff || strcmp(s, "Power Hitter +10%")) bad_args++;
  return 17;
}
static int gw_popover_text(int kind,char *s,int x,int y,uint32_t flags) { return FUN_004049d0(s,x,y,flags); }
const char *mods_get(const char *key) { return NULL; }
int FUN_00404b70(char *s,int x,int y,uint32_t flags) { return FUN_004049d0(s,x,y,flags); }
#include "PRODUCTION_SOURCE"
static void draw(void) { intptr_t psStack_1244 = 0; intptr_t puStack_1224 = 494; uint uStack_1240 = 540; int bVar9 = 1; STATEMENT }
int main(void) {
  memcpy(DAT_0051a068, "Power Hitter +10%", 17);
  modern = 1; for (int i=0;i<10;i++) draw();
  if (calls) { fprintf(stderr,"FAIL modern HUD leaked %d skill draws\n",calls); return 1; }
  modern = 0; for (int i=0;i<10;i++) draw();
  if (calls != 10 || bad_args) { fprintf(stderr,"FAIL original fallback calls=%d bad_args=%d\n",calls,bad_args); return 2; }
  modern = 1; draw();
  if (calls != 10) return 3;
  puts("PASS 21 production draw decisions and original argument preservation"); return 0;
}
""".replace('STATEMENT', statement).replace("PRODUCTION_SOURCE", (ROOT / "port/src/port/golf/shot_readout.c").as_posix())
(out / 'main.c').write_text(code)
(out / 'CMakeLists.txt').write_text('cmake_minimum_required(VERSION 3.16)\nproject(practice_skill C)\nadd_executable(practice_skill main.c)\ntarget_include_directories(practice_skill PRIVATE "'+(ROOT/'port/src').as_posix()+'")\n')
subprocess.run(['cmake','-S',str(out),'-B',str(out / 'obj'),'-G','Ninja','-DCMAKE_TOOLCHAIN_FILE='+str(ROOT / 'port/cmake/clang-cl-x86.cmake')], check=True)
subprocess.run(['cmake','--build',str(out / 'obj')], check=True)
subprocess.run([str(out / 'obj/practice_skill.exe')], check=True)

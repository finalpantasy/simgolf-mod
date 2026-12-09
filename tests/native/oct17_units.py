"""Exercise production staff-view, matchup, reset and ground-material repairs."""
from pathlib import Path
import re
import subprocess

root = Path(__file__).resolve().parents[2]
out = root / 'build/oct17-units'
out.mkdir(parents=True, exist_ok=True)
ui = (root/'port/src/port/golf/hd_ui.c').read_text()
view = ui[ui.index('typedef struct {\n  uint8_t *s;'):ui.index('// ------------------------------------------------------------------ layers')]
golfer = (root/'port/src/port/golfers_game.c').read_text()
def function(source, name):
    return re.search(r'^(?:static )?(?:void|int) '+name+r'\([^\n]*\) \{.*?^}', source, re.M | re.S)[0]
card = re.search(r'enum \{ GW_METERS.*?} GwCard;', (root/'port/src/port/ui/ui_golfers.h').read_text(), re.S)[0]
reset = function((root/'port/src/port/golf/overrides.c').read_text(), 'fix_newcareer_landmarks')
code = r'''
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "port/hd_art_pixels.h"
#define G32(a) (*(int32_t *)(uintptr_t)(a))
#define G16(a) (*(int16_t *)(uintptr_t)(a))
#define G8(a) (*(int8_t *)(uintptr_t)(a))
#define BACK_BUFFER 0x4c1570u
#define SLOTS 156
static int win_screen_w,win_screen_h,enabled=1,checks,failures;
static uint32_t observed_bits; static int observed_w,observed_h;
static const char *mods_get(const char *key) { (void)key; return enabled?"1":"0"; }
static int mods_get_int(const char *key,int def) {(void)key;(void)def;return enabled;}
static void gdi_set_view(const void *bits,int x,int y) {(void)bits;(void)x;(void)y;}
static void copy_str(char *out,int cap,const char *s) {snprintf(out,cap,"%s",s);}
static void FUN_004676e0(uint32_t slot,int mode) {(void)mode;snprintf((char *)0x51a068,512,"Opponent %u",slot);}
#define CHECK(x) do{checks++;if(!(x)){failures++;printf("FAIL %d %s\n",__LINE__,#x);}}while(0)
''' + card + '\n' + view + r'''
int FUN_00407c60(int x,int y,int radius,int color) {
  (void)x;(void)y;(void)radius;(void)color;
  uint8_t *s=(uint8_t *)0x4c4000;
  observed_bits=*(uint32_t *)(s+0x4c0);observed_w=*(int32_t *)(s+0x38);observed_h=*(int32_t *)(s+0x3c);
  return 7;
}
''' + function(golfer, 'match_snapshot') + '\n' + reset + r'''
int main(int argc,char **argv) {
  if(argc==4) {
    FILE *f=fopen(argv[1],"rb");if(!f)return 2;fseek(f,0,SEEK_END);long n=ftell(f);rewind(f);
    uint8_t *a=malloc(n),*b=malloc(n);if(!a||!b||fread(a,1,n,f)!=(size_t)n)return 2;fclose(f);
    f=fopen(argv[2],"rb");if(!f||fread(b,1,n,f)!=(size_t)n)return 2;fclose(f);
    hd_art_rock_ground(a,b,n/4);f=fopen(argv[3],"wb");if(!f||fwrite(a,1,n,f)!=(size_t)n)return 2;fclose(f);free(a);free(b);return 0;
  }
  CHECK(VirtualAlloc((void *)0x4c0000,0x100000,MEM_COMMIT|MEM_RESERVE,PAGE_READWRITE)==(void *)0x4c0000);
  G32(BACK_BUFFER)=0x4c3000;G32(0x4c3004)=0x4c4000;
  uint8_t *s=(uint8_t *)0x4c4000;
  for(int h=600;h<=1440;h+=120) for(int rot=0;rot<4;rot++) {
    win_screen_w=1920;win_screen_h=h;
    G32((uintptr_t)s+0x24)=16;G32((uintptr_t)s+0x38)=win_screen_w;G32((uintptr_t)s+0x3c)=h;G32((uintptr_t)s+0x40)=win_screen_w;
    G32((uintptr_t)s+0x4c0)=0x10000000;G32((uintptr_t)s+0x4cc)=0x10000000;
    int dy=h-600,active=hd_ui_view_begin(0,dy);enabled=1;
    CHECK(hd_ui_staff_circle(1,2,100,3)==7);CHECK(observed_bits==0x10000000);CHECK(observed_w==1920&&observed_h==h);
    if(active){CHECK(g_view.s==s);CHECK(G32((uintptr_t)s+0x4c0)==0x10000000+dy*1920*2);}
    enabled=0;hd_ui_staff_circle(1,2,100,3);
    CHECK(observed_bits==0x10000000+dy*1920*2);
    hd_ui_view_end();CHECK(G32((uintptr_t)s+0x38)==1920&&G32((uintptr_t)s+0x3c)==h);
  }
  for(int v=0;v<16384;v++){G32(0x543cfc)=v;enabled=0;fix_newcareer_landmarks();CHECK(G32(0x543cfc)==v);enabled=1;fix_newcareer_landmarks();CHECK(G32(0x543cfc)==0);}
  enabled=1;G32(0x5a59f8)=0;G16(0x57955a)=1;G16(0x57965a)=0;G8(0x5794d9)=1;
  strcpy((char *)0x51a068,"keep the original text buffer");
  for(int hole=1;hole<=18;hole++) {
    GwCard g={0};G8(0x5795d9)=hole;G8(0x5795da)=2;
    for(int i=0;i<18;i++)G8(0x5795dc+i)=i<hole-1?4:0;
    match_snapshot(0,&g);CHECK(g.has_opponent==1&&g.has_scores);CHECK(g.opponent_hole==hole);CHECK(g.opponent_score[hole-1]==2);
    CHECK(g.opponent_total==(hole-1)*4+2);CHECK(!strcmp(g.opponent_name,"Opponent 1"));CHECK(!strcmp((char *)0x51a068,"keep the original text buffer"));
  }
  GwCard g={0};match_snapshot(1,&g);CHECK(g.has_opponent==2);
  for(int partner=-1;partner<=156;partner++)if(partner!=1){memset(&g,0,sizeof g);G16(0x57955a)=partner;match_snapshot(0,&g);CHECK(!g.has_opponent);}
  G16(0x57955a)=1;enabled=0;memset(&g,0,sizeof g);match_snapshot(0,&g);CHECK(!g.has_opponent);
  uint8_t rock[]={60,110,50,255, 180,180,170,255, 20,30,20,255, 60,110,50,0};
  const uint8_t rough[]={40,90,35,255, 40,90,35,255, 40,90,35,255, 40,90,35,255};
  hd_art_rock_ground(rock,rough,4);CHECK(!memcmp(rock,rough,4));CHECK(rock[4]==180&&rock[5]==180&&rock[6]==170);CHECK(rock[8]==20&&rock[9]==30);CHECK(rock[12]==60&&rock[15]==0);
  printf("October repairs: %d checks, %d failures\n",checks,failures);return failures?1:0;
}
'''
c = out/'repairs.c'
c.write_text(code)
exe = out/'repairs.exe'
subprocess.run(['F:/dev/tools_ext/llvm/bin/clang-cl.exe', '/nologo', '/TC', '/I'+str(root/'port/src'), str(c), '/Fo:'+str(out/'repairs.obj'), '/Fe:'+str(exe)], check=True)
result = subprocess.run([str(exe)], text=True, capture_output=True, creationflags=0x08000000 | 0x4000)
print(result.stdout, end='')
(out/'result.log').write_text(result.stdout + result.stderr)
raise SystemExit(result.returncode)

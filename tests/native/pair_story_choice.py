"""Actual pair-start hook: no-story state, bounds and Original/setting guards."""
from pathlib import Path
import subprocess,sys
root=Path(__file__).resolve().parents[2];out=root/'build/pair-story-choice';out.mkdir(parents=True,exist_ok=True)
ns={'__file__':str(root/'tests/native/pr_input_guards.py')};exec((root/'tests/native/pr_input_guards.py').read_text().split('def main():')[0],ns)
body=ns['function']((root/'port/src/port/reports_game.c').read_text(encoding='utf-8'),'rp_pair_story_apply')
# Relocate only the mapped golfer image into owned fixture memory. Windows
# may reserve its original low addresses for the process heap before main.
# The real-input native test separately verifies the original game addresses.
for address in ('0x579568','0x579566'):
    assert body.count(address)==1,'Production story field address changed'
    body=body.replace(address,'((uintptr_t)g_records+'+hex(int(address,16)-0x570000)+')')
fixture=r'''
#include <windows.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
enum{RP_PAIRING=35};static int g_on=1,g_kind=35,g_pair_stories=0,enabled=1;
static unsigned char g_records[0x40000];
static int mods_get_int(const char*k,int d){return enabled;}
static int g_log_on(void){return 0;}
BODY
int main(void){
 unsigned char *p=g_records;static unsigned char expected[0x40000];int checks=0,failures=0;
 const int pairs[][2]={{0,1},{151,0},{-1,0},{0,152},{2,2}};
 for(int mode=0;mode<5;mode++)for(int k=0;k<5;k++){
  g_on=mode!=1;g_kind=mode==2?2:35;g_pair_stories=mode==3;enabled=mode!=4;
  memset(p,0x5a,0x40000);memcpy(expected,p,0x40000);
  if(!mode&&k<2)for(int j=0;j<2;j++){
    int slot=pairs[k][j];*(int16_t*)(expected+0x9568+slot*256)=-1;
    *(int16_t*)(expected+0x9566+slot*256)=0;
  }
  rp_pair_story_apply(pairs[k][0],pairs[k][1]);checks++;
  if(memcmp(p,expected,0x40000)){failures++;printf("FAIL mode %d pair %d\n",mode,k);}
 }
 printf("Pair story choice: %d checks, %d failures\n",checks,failures);return failures?1:0;
}
'''.replace('BODY',body)
src=out/'fixture.c';src.write_text(fixture,encoding='utf-8');exe=out/'fixture.exe'
subprocess.run([sys.argv[1],'--target=i686-pc-windows-msvc','/nologo','/TC',str(src),'/Fe'+str(exe),'/Fo'+str(out/'fixture.obj')],cwd=out,check=True)
subprocess.run([str(exe)],cwd=out,check=True)

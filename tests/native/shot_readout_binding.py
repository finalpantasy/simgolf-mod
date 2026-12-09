"""Protect the ordered annotation/readout patch interaction and original fallback."""
from pathlib import Path
import json
import subprocess
import sys

root=Path(__file__).resolve().parents[2]
cfg=root/'port/tools/translate/golf.json'
files=[cfg]+sorted(cfg.parent.glob('golf.*.json'))
rows=[f'FUN_00404b70((char *)&DAT_0051a068,0x196,{y},0x80000018);' for y in ['0x21e','0x22c','0x23a','0x248']]
body='\n'.join(rows)
practice=json.loads((cfg.parent/'golf.placement_practice.json').read_text())['patches']['FUN_0040f5c0'][0][0]
body+='\n'+practice+'\nppuStack_1230 = &PTR_s_Power_Hitter_004c2c3c;'
for p in files:
    for old,new in json.loads(p.read_text()).get('patches',{}).get('FUN_0040f5c0',[]):
        body=body.replace(old,new)
for i in range(4): assert body.count('shot_readout_text('+str(i)+',')==1,(i,body)
assert body.count('shot_skill_text')==1,body
assert 'shot_skills_reset();' in body,body
print('PASS four shot readouts survive the ordered annotation pass')
out=root/'build/shot-readout-binding';out.mkdir(parents=True,exist_ok=True)
fixture=r'''
#include <stdint.h>
#include <stdio.h>
#include <string.h>
static int modern=1,original,draws;
const char *mods_get(const char *key){return original?"original":NULL;}
int hud_on(void){return modern;}
int FUN_00404b70(char *s,int x,int y,uint32_t flags){draws++;return 17;}
int gw_popover_text(int kind,char *s,int x,int y,uint32_t flags){draws++;return 17;}
'''+ '#include "'+(root/'port/src/port/golf/shot_readout.c').as_posix()+'"\n'+r'''
static int checks;
#define CHECK(v) do{checks++;if(!(v)){printf("FAIL line %d: %s\n",__LINE__,#v);return 1;}}while(0)
int main(void){
 char lines[4][96];shot_readout_reset();CHECK(!shot_readout_copy(lines));
 for(int i=0;i<4;i++){CHECK(shot_readout_text(i,"Live value",10,20,99)==0);if(i<3)CHECK(!shot_readout_copy(lines));}
 CHECK(shot_readout_copy(lines));CHECK(!strcmp(lines[3],"Live value"));CHECK(draws==0);
 original=1;CHECK(shot_readout_text(0,"Original",11,22,77)==17);CHECK(draws==1);CHECK(!shot_readout_copy(lines));
 original=0;modern=0;CHECK(shot_readout_text(1,"Original HUD",11,22,77)==17);CHECK(draws==2);
 shot_readout_reset();CHECK(!shot_readout_copy(lines));
 modern=1; original=0; ShotSkills sk;
 shot_skills_reset(); shot_skills_copy(&sk); CHECK(sk.present==0);
 CHECK(shot_skill_text(0,1,"Power Hitter 70%",0,0,0)==0);
 CHECK(shot_skill_text(3,0,"Long Driver 30%",0,0,0)==0);
 shot_skills_copy(&sk);CHECK(sk.present==9);CHECK(sk.active==1);CHECK(!strcmp(sk.text[0],"Power Hitter 70%"));
 shot_skills_reset();shot_skills_copy(&sk);CHECK(sk.active==0);CHECK(sk.present==0);
 original=1; CHECK(shot_skill_text(0,1,"Original",0,0,0)==17);shot_skills_copy(&sk);CHECK(sk.present==0);
 printf("PASS shot readout: %d production capture/fallback checks\n",checks);return 0;
}
'''
(out/'fixture.c').write_text(fixture)
compiler=sys.argv[1] if len(sys.argv)>1 else 'F:/dev/tools_ext/llvm/bin/clang-cl.exe'
exe=out/'fixture.exe'
r=subprocess.run([compiler,'/nologo','/W3','/I'+str(root/'port/src'),str(out/'fixture.c'),'/Fe:'+str(exe)],cwd=out,capture_output=True,text=True)
if r.returncode: raise RuntimeError(r.stdout+r.stderr)
r=subprocess.run([str(exe)],capture_output=True,text=True,check=True,creationflags=0x08000000)
print(r.stdout,end='')

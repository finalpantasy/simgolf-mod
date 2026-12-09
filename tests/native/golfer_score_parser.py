"""Compile the actual golfer-card parser and types with original text records. No game or SDL."""
from pathlib import Path
import argparse,re,subprocess
p=argparse.ArgumentParser();p.add_argument('--baseline');a=p.parse_args()
root=Path(__file__).resolve().parents[2];out=root/'build/current-stroke'/('baseline' if a.baseline else 'unit');out.mkdir(parents=True,exist_ok=True)
path='port/src/port/golfers_game.c';source=subprocess.check_output(['git','show',a.baseline+':'+path],cwd=root,text=True) if a.baseline else (root/path).read_text()
header=(root/'port/src/port/ui/ui_golfers.h').read_text()
def fn(name):
 m=re.search(r'^static [^\n]*\b'+name+r'\([^\n]*\) \{.*?^\}',source,re.M|re.S)
 if not m:raise RuntimeError('Missing production '+name)
 return m[0]
card=re.search(r'enum \{ GW_METERS.*?\} GwCard;',header,re.S)[0]
rec=re.search(r'typedef struct \{ int kind;.*?\} Rec;',source,re.S)[0]
pre='#include <stdint.h>\n#include <stdio.h>\n#include <stdlib.h>\n#include <string.h>\n#define SLOTS 1\n#define G16(a) (-1)\n'+card+'\n'+rec+r'''
static struct {int x,y,seen;} g_pos[1];
static Rec g_rec_list[160];static int g_n_rec;
static int card_layout(int slot){(void)slot;return 0;}
static int checks,fails;
#define CHECK(x) do{checks++;if(!(x)){fails++;printf("FAIL %d: %s\n",__LINE__,#x);}}while(0)
'''
main=r'''
static void row(int hole,const char*value,uint32_t col){Rec*r=&g_rec_list[g_n_rec++];memset(r,0,sizeof *r);r->x=0x10a+hole*0x12;r->y=0x94;r->col=col;strcpy(r->s,value);}
int main(void){GwCard g;
 for(int h=0;h<18;h++){
  g_n_rec=0;row(h,"2",0x80004210);fill_card(0,&g);
  CHECK(g.has_scores==1);CHECK(g.cur_hole==h+1);CHECK(g.score[h]==2);CHECK(g.tone[h]==0);
 }
 g_n_rec=0;row(0,"3",0x7d08);row(11,"2",0x4210);row(12,"",0x7fff);
 Rec*r=&g_rec_list[g_n_rec++];memset(r,0,sizeof *r);r->x=0x256;r->y=0x94;strcpy(r->s,"46");fill_card(0,&g);
 CHECK(g.cur_hole==12);CHECK(g.score[0]==3);CHECK(g.tone[0]==-1);CHECK(g.score[11]==2);CHECK(g.total==46);CHECK(g.score[12]==0);
 g_n_rec=0;row(0,"0",0x4210);fill_card(0,&g);CHECK(g.cur_hole==1);CHECK(g.score[0]==0);CHECK(g.score[11]==0);CHECK(g.total==0);
 printf("score parser: %d checks, %d failures\n",checks,fails);return fails?1:0;}
'''
f=out/'score-parser.c';f.write_text(pre+'\n'+fn('copy_str')+'\n'+fn('tone_of')+'\n'+fn('line_tone')+'\n'+fn('fill_card')+'\n'+main)
exe=out/'score-parser.exe';subprocess.run(['F:/dev/tools_ext/llvm/bin/clang-cl.exe','--target=i686-pc-windows-msvc','/nologo','/TC',str(f),'/Fe:'+str(exe),'/Fo:'+str(out/'score-parser.obj')],check=True)
r=subprocess.run([str(exe)],text=True,capture_output=True);print(r.stdout);(out/'result.log').write_text(r.stdout+r.stderr);raise SystemExit(r.returncode)

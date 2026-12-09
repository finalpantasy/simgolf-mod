"""Exercise the production refusal fallback without changing membership rules."""
from pathlib import Path
import re
import subprocess

root = Path(__file__).resolve().parents[2]
out = root / "build/departure-notice"
out.mkdir(parents=True, exist_ok=True)
source = (root / "port/src/port/hud_game.c").read_text(encoding="utf-8")
body = re.search(r"^void hud_departure_notice\([^\n]*\) \{.*?^\}", source, re.M | re.S)[0]
fixture = r'''
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#define HUD_MSG_MAX 3
typedef struct {char text[1024],date[24];double t_ms;int seq,show,target;} HudMsg;
static HudMsg g_hist[HUD_MSG_MAX];
static int g_hist_n,g_hist_seq,g_departure_seq;
static double g_departure_until;
static struct {char date[24];} g_snap={"March"};
static char text[1024];
#define TEXT_BUF ((uintptr_t)text)
static int accepted,modern=1,history=1,calls,subject_seen;
static int FUN_0040cb00(unsigned color,int priority,int subject){
  calls++;subject_seen=subject;return accepted;
}
static int hud_on(void){return modern;}
static int news_history_on(void){return history;}
static double host_now_ms(void){return 1000;}
static void copy_str(char *d,int n,const char *s){snprintf(d,n,"%s",s);}
''' + body + r'''
static int checks;
#define CHECK(v) do{checks++;if(!(v)){printf("FAIL line %d: %s\n",__LINE__,#v);return 1;}}while(0)
int main(void){
 strcpy(text,"First golfer left");hud_departure_notice(7);
 CHECK(calls==1&&subject_seen==7);CHECK(g_hist_n==1&&g_hist_seq==1);
 CHECK(!strcmp(g_hist[0].text,text));CHECK(!strcmp(g_hist[0].date,"March"));
 CHECK(g_hist[0].show==0);CHECK(g_departure_until==11000);
 strcpy(text,"Second golfer\nleft");hud_departure_notice(8);
 CHECK(g_hist_n==2&&g_hist_seq==2);CHECK(!strcmp(g_hist[0].text,"First golfer left"));
 CHECK(!strcmp(g_hist[1].text,"Second golfer left"));CHECK(text[13]=='\n');
 accepted=1;hud_departure_notice(9);CHECK(g_hist_n==2&&calls==3);
 accepted=0;modern=0;hud_departure_notice(9);CHECK(g_hist_n==2&&calls==4);
 modern=1;history=0;hud_departure_notice(9);CHECK(g_hist_n==2&&calls==5);
 history=1;strcpy(text,"Third");hud_departure_notice(9);
 strcpy(text,"Fourth");hud_departure_notice(10);
 CHECK(g_hist_n==3&&g_hist_seq==4&&g_departure_seq==4);
 CHECK(!strcmp(g_hist[0].text,"Second golfer left"));
 CHECK(!strcmp(g_hist[2].text,"Fourth")&&g_hist[2].show==0);
 printf("PASS departure notices: %d production refusal, history and original-mode checks\n",checks);
 return 0;
}
'''
(out / "fixture.c").write_text(fixture, encoding="utf-8")
subprocess.run(["F:/dev/tools_ext/llvm/bin/clang-cl.exe", "/nologo", "/W3",
                "/D_CRT_SECURE_NO_WARNINGS", str(out / "fixture.c"),
                "/Fe:" + str(out / "fixture.exe")], cwd=out, check=True)
subprocess.run([str(out / "fixture.exe")], check=True)

"""Run production history capture with duplicate and distinct-message controls."""
from pathlib import Path
import re
import subprocess
root=Path(__file__).resolve().parents[2]
out=root/'build/news-history';out.mkdir(parents=True,exist_ok=True)
s=(root/'port/src/port/hud_game.c').read_text()
header=(root/'port/src/port/hud_frosted.h').read_text()
assert '#define HUD_NEWS_TEXT 1024' in header and 'char text[HUD_NEWS_TEXT]' in header and 'char news[HUD_NEWS_TEXT]' in header
assert 'g_prev_text[HUD_NEWS_TEXT]' in s
body=re.search(r'^static void note_messages\([^\n]*\) \{.*?^\}',s,re.M|re.S)[0]
code=r'''
#include <stdint.h>
#define HUD_NEWS_TEXT 1024
#include <stdio.h>
#include <string.h>
#define HUD_MSG_MAX 4
enum{HUD_SHOW_GOLFER=1,HUD_SHOW_HOLE,HUD_SHOW_BUILDING};
typedef struct{char text[HUD_NEWS_TEXT],date[24];double t_ms;int seq,show,target;}HudMsg;
static HudMsg g_hist[HUD_MSG_MAX];static int g_hist_n,g_hist_seq,g_news_seq,g_prev_ss,g_prev_timer;
static int g_last_news_subject;static char g_prev_text[HUD_NEWS_TEXT],news[HUD_NEWS_TEXT];
static int g_last_news_seq,capture=1;static char g_last_news_text[HUD_NEWS_TEXT];
static int news_history_on(void){return capture;}
static int screen_state=1,game_timer=100,game_tick=20,game_subject=-1,game_zero;
#define SCREEN_STATE 1
#define NEWS_TEXT ((uintptr_t)news)
#define G8(a) screen_state
#define G32(a) (*(a==0x5a7144?&game_timer:a==0x834170?&game_tick:a==0x4c2e08?&game_subject:&game_zero))
static void copy_str(char *dst,int cap,const char*src){snprintf(dst,cap,"%s",src);}
static double host_now_ms(void){return 1000;}
static int golfer_ok(int slot){return slot>=0&&slot<152;}
static int hole_of_text(const char *s){return 0;}
static int pv_building_of_text(const char*s){return -1;}
'''+body+r'''
static int checks;
#define CHECK(v)do{checks++;if(!(v)){printf("FAIL line %d: %s\n",__LINE__,#v);return 1;}}while(0)
int main(void){
 strcpy(news,"Welcome, and a sparkling waters");note_messages("March",1);
 CHECK(g_hist_n==1);CHECK(!strcmp(g_hist[0].text,"Welcome, and sparkling waters"));
 CHECK(!strcmp(news,"Welcome, and a sparkling waters"));
 note_messages("March",0);note_messages("March",0);CHECK(g_hist_n==1&&g_hist_seq==1);
 // The welcome producer adjusts its countdown after startMessage returns.
 // A frame sampled on a later tick must still refer to the same accepted post.
 game_tick++;game_timer+=12;note_messages("March",0);CHECK(g_hist_n==1&&g_hist_seq==1);
 // Modal screens and a later calendar date are presentation changes, not posts.
 for(int i=0;i<3;i++){
   screen_state=2;note_messages("March",0);game_tick++;
   screen_state=1;note_messages("March",0);CHECK(g_hist_n==1&&g_hist_seq==1);
 }
 game_tick++;note_messages("April",0);CHECK(g_hist_n==1&&g_hist_seq==1);
 game_tick++;note_messages("March",1);CHECK(g_hist_n==2);
 game_subject=2;note_messages("March",1);CHECK(g_hist_n==3&&g_hist[2].target==2);
 note_messages("April",1);CHECK(g_hist_n==4);
 strcpy(news,"A different post");note_messages("April",1);CHECK(g_hist_n==4&&g_hist_seq==5);
 CHECK(!strcmp(g_hist[3].text,"A different post"));note_messages("April",0);CHECK(g_hist_seq==5);
 // An accepted message can exceed the old 399-byte private HUD copy.
 memset(news,'a',700);strcpy(news+700," complete ending.");game_tick++;
 note_messages("May",1);CHECK(strlen(g_hist[g_hist_n-1].text)==strlen(news));
 CHECK(!strcmp(g_hist[g_hist_n-1].text,news));
 int sequence=g_hist_seq;note_messages("May",0);CHECK(g_hist_seq==sequence);
 news[650]='b';note_messages("May",1);
 CHECK(g_hist_seq==sequence+1);CHECK(g_hist[g_hist_n-1].text[650]=='b');
 // HUD-only entries must not become the identity of the game's current slot.
 strcpy(g_hist[g_hist_n-1].date,"HUD-only date");screen_state=2;note_messages("May",0);
 screen_state=1;game_tick++;sequence=g_hist_seq;note_messages("June",0);CHECK(g_hist_seq==sequence);
 // The existing switch restores frame-polling behavior.
 capture=0;game_tick++;game_timer+=10;note_messages("June",0);CHECK(g_hist_seq==sequence+1);
 capture=1;game_tick++;game_timer+=10;note_messages("June",0);CHECK(g_hist_seq==sequence+1);
 sequence=g_hist_seq;note_messages("June",1);note_messages("June",1);
 CHECK(g_hist_seq==sequence+2); // Genuine accepted posts remain distinct even on the same tick.
 screen_state=0;note_messages("April",0);CHECK(g_news_seq==0);
 printf("PASS news history: %d production duplicate/distinct-message controls\n",checks);return 0;
}
'''
(out/'fixture.c').write_text(code)
exe=out/'fixture.exe'
r=subprocess.run(['F:/dev/tools_ext/llvm/bin/clang-cl.exe','/nologo','/W3','/D_CRT_SECURE_NO_WARNINGS',str(out/'fixture.c'),'/Fe:'+str(exe)],cwd=out,capture_output=True,text=True)
if r.returncode: raise RuntimeError(r.stdout+r.stderr)
r=subprocess.run([str(exe)],capture_output=True,text=True,creationflags=0x08000000)
print(r.stdout,end='')
if r.returncode: raise RuntimeError(r.stderr or 'Production history assertions failed')

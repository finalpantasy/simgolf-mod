"""Production signed ratings and Options wrapping at narrow and wide widths."""
from pathlib import Path
import subprocess

root = Path(__file__).resolve().parents[2]
out = root / "build/issue75-units"
out.mkdir(parents=True, exist_ok=True)
source = (root / "port/src/port/options_frosted.c").read_text(encoding="utf-8")
start = source.index("static int option_help(")
end = source.index("static float option_row_height", start)
helper = source[start:end]
fixture = r'''
#include <stdio.h>
#include <string.h>
#include <stdint.h>
#include <limits.h>
#include "port/ui/ui_signed_rating.h"
typedef int UiCtx;
typedef struct {float line;} Font;
typedef struct {int text_secondary;} Tokens;
static Tokens tokens;
#define UI_TYPE_CAPTION 0
static int drawn, overflow;
static char joined[2048];
static float ui_text_width(UiCtx *c,int style,const char *s){return (float)strlen(s)*7;}
static Font ui_font(UiCtx *c,int style){return (Font){18};}
static Tokens *ui_tokens(UiCtx *c){return &tokens;}
typedef struct {float x,y,w,h;} Rect;
static Rect ui_rect(float x,float y,float w,float h){return (Rect){x,y,w,h};}
static void ui_text_in(UiCtx *c,Rect r,int style,int color,const char *s,int align){
  if(ui_text_width(c,style,s)>r.w)overflow++;
  if(drawn++)strcat(joined," ");strcat(joined,s);
}
''' + helper + r'''
#define CHECK(x) do{if(!(x)){printf("FAIL line %d: %s\n",__LINE__,#x);return 1;}checks++;}while(0)
int main(void){
 int checks=0;
 int values[]={-1,-99,-100,-101,0,1,99,100,INT_MIN,INT_MAX};
 const char *expected[]={"-0.01","-0.99","-1.00","-1.01","0.00","0.01","0.99","1.00","-21474836.48","21474836.47"};
 for(int i=0;i<10;i++){char result[24];ui_signed_rating(result,sizeof result,values[i]);CHECK(!strcmp(result,expected[i]));}
 const char *text="Hold this mouse button and drag to move the course. A right click that does not move stays a right click.";
 for(int width=140;width<=980;width+=140){
  drawn=overflow=0;joined[0]=0;
  int measured=option_help(NULL,text,(float)width,0,0,0);
  CHECK(drawn==0);CHECK(option_help(NULL,text,(float)width,0,0,1)==measured);
  CHECK(drawn==measured);CHECK(overflow==0);CHECK(!strcmp(joined,text));
 }
 CHECK(option_help(NULL,NULL,300,0,0,0)==0);
 printf("PASS issue75: %d signed-rating and lossless Options layout checks\n",checks);
 return 0;
}
'''
(out / "fixture.c").write_text(fixture, encoding="utf-8")
subprocess.run(["F:/dev/tools_ext/llvm/bin/clang-cl.exe", "/nologo", "/W3",
                "/I" + str(root / "port/src"), str(out / "fixture.c"),
                "/Fe:" + str(out / "fixture.exe")], cwd=out, check=True)
subprocess.run([str(out / "fixture.exe")], check=True)

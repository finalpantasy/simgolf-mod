"""Check the actual production affordability adapter and a bypass mutation."""
import pathlib, subprocess, sys
root=pathlib.Path(__file__).resolve().parents[2]
out=root/'build/drag-affordability';out.mkdir(parents=True,exist_ok=True)
s=(root/'port/src/port/golf/place_drag.c').read_text()
start=s.rindex('int place_drag_afford(int cost) {');end=s.index('\n}',start)+2
body=s[start:end]
base="""#include <stdio.h>
static struct { int pending; } drag;
static int original_result, original_cost, cancels;
static unsigned FUN_00406c30(int cost) { original_cost=cost;return (unsigned)original_result; }
static void cancel(void) { drag.pending=0;cancels++; }
"""
test=r"""
int main(void) {
 int checks=0;
 int costs[]={-7,0,1,100,300,5000};
 for(int p=0;p<2;p++)for(int allowed=0;allowed<2;allowed++)for(int i=0;i<6;i++) {
   drag.pending=p;original_result=allowed;original_cost=123456;cancels=0;
   int r=place_drag_afford(costs[i]);
   if(r!=allowed||original_cost!=costs[i]||cancels!=(p&&!allowed)||drag.pending!=(p&&allowed)) {
     puts("FAIL: affordability delegated incorrectly");return 1;
   }
   checks++;
 }
 printf("PASS: %d production affordability delegations, original cost/result and queue cancellation\n",checks);
 return 0;
}
"""
compiler=sys.argv[1]
for name,code in [('production',body),('bypass-mutant',body.replace('(int)FUN_00406c30(cost)','drag.pending ? 1 : (int)FUN_00406c30(cost)'))]:
 source=out/(name+'.c');exe=out/(name+'.exe');source.write_text(base+code+test)
 subprocess.run([compiler,'/nologo','/W4','/WX','/TC',str(source),'/Fo:'+str(out/(name+'.obj')),'/Fe:'+str(exe)],cwd=out,check=True,capture_output=True,text=True)
 result=subprocess.run([str(exe)],capture_output=True,text=True,creationflags=0x08000000)
 (out/(name+'-result.txt')).write_text(result.stdout)
 if name=='production':
  assert result.returncode==0,result.stdout
  print(result.stdout,end='')
 else:
  assert result.returncode!=0,'unchanged assertions must reject affordability bypass'
  print('PASS: unchanged check rejects a production affordability-bypass mutation')

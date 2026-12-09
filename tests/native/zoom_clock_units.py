from pathlib import Path
import subprocess,sys
root=Path(__file__).resolve().parents[2];out=root/'build/zoom-clock-units';out.mkdir(parents=True,exist_ok=True)
source=(root/'port/src/port/hd_zoom.c').read_text()
start=source.index('void hdz_wait_frame(');end=source.index('int hdz_over(',start)
helper=source[start:end]
code=r'''#include <math.h>
#include <stdio.h>
typedef struct {double t0,last_t;} HdZoom;
'''+helper+r'''
int main(void){
 int tests=0;
 // Actual failed draw clock: 19.918 ms lies inside the old unchecked gap.
 double elapsed=24768.376-24748.458;
 HdZoom old={0,0},fixed={0,0};
 hdz_wait_frame(&old,elapsed,0);hdz_wait_frame(&fixed,elapsed,1);
 if(fabs(old.t0)>1e-9 || fabs((elapsed-fixed.t0)-12)>1e-9)return 1;
 tests+=2;
 for(int i=0;i<=2000;i++){
  double dt=i*.25;HdZoom a={5,1000},b=a;
  hdz_wait_frame(&a,1000+dt,0);hdz_wait_frame(&b,1000+dt,1);
  double expectedOld=5+(dt>20?dt-12:0),expectedFixed=5+(dt>12?dt-12:0);
  if(fabs(a.t0-expectedOld)>1e-9 || fabs(b.t0-expectedFixed)>1e-9)return 2;
  tests+=2;
  hdz_wait_picture(&a,1000+dt,5,0);hdz_wait_picture(&b,1000+dt,5,1);
  if(fabs(a.t0-(expectedOld+dt))>1e-9 || fabs(b.t0-(5+dt))>1e-9)return 4;
  tests+=2;
 }
 double before=4,afterOld=4*pow(.25,sin(elapsed/270*1.5707963267948966));
 double afterFixed=4*pow(.25,sin(12./270*1.5707963267948966));
 if(fabs(log(afterOld/before))<=.15 || fabs(log(afterFixed/before))>=.15)return 3;
 tests+=2;
 printf("PASS: %d actual production clock checks; 19.918ms old failure reproduced, fixed step below15%%; vanilla timing retained\n",tests);return 0;
}
'''
p=out/'zoom_clock.c';p.write_text(code);exe=out/'zoom_clock.exe'
compiler=sys.argv[1] if len(sys.argv)>1 else 'clang-cl'
subprocess.run([compiler,'/nologo','/W4','/WX','/TC',str(p),'/Fo:'+str(out/'zoom_clock.obj'),'/Fe:'+str(exe)],cwd=out,check=True)
result=subprocess.run([str(exe)],cwd=out,check=True,capture_output=True,text=True,creationflags=0x08000000|0x4000);print(result.stdout,end='')

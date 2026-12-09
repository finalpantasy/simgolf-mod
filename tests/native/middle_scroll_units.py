"""Execute the production drag and presenter bodies with deterministic I/O.

The old mode is a negative control. No game data, window, or SDL device is
needed. Native frame logs separately check the real projection and renderer.
"""
from pathlib import Path
import subprocess
import sys

root = Path(__file__).resolve().parents[2]
out = root / 'build/middle-scroll-units'
out.mkdir(parents=True, exist_ok=True)
camera = (root / 'port/src/port/golf/camera_input.c').read_text()
present = (root / 'port/src/port/hd_native.c').read_text()
drag = camera[camera.index('static void drag_anchor('):camera.index('// ------------------------------------------------------------------ keys and wheel')]
slide = present[present.index('static void slide_offset('):present.index('static void fill_art(Rt *t, LONG serial);')]
upload = present[present.index('static void upload('):present.index('// The layers that depend on the art pack')]
code = r'''
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "port/legacy_text.h"
#define CAM_X 1
#define CAM_Y 2
static int gx=25,gy=25,subtile=1;
#define G(a) (*(a==CAM_X?&gx:&gy))
#define SDL_BUTTON_MIDDLE 2
static struct {int fix_drag_scroll;} cfg={1};
static struct {int button,panning;double slop;int x0,y0,cam_x0,cam_y0;double sub_x0,sub_y0;int set_x,set_y;} g_drag;
static uint32_t g_drag_serial;
static const char *g_cause;
static double subx=25,suby=25;
static void hd_ui_camera_get(double*x,double*y){*x=subx;*y=suby;}
static int hd_ui_subtile(void){return subtile;}
static void hd_ui_content_to_tiles(double dx,double dy,double*x,double*y){*x=(-dx/32+dy/20)/2;*y=(-dx/32-dy/20)/2;}
static void content_to_tiles(double dx,double dy,double*x,double*y){hd_ui_content_to_tiles(dx,dy,x,y);}
static void hd_ui_camera_set(double x,double y){subx=fmin(49,fmax(0,x));suby=fmin(49,fmax(0,y));gx=(int)lround(subx);gy=(int)lround(suby);}
static int clamp_tile(long n){return n<0?0:n>49?49:(int)n;}
static void hd_ui_camera_clamp(void){}
static void log_camera(void){(void)g_cause;(void)g_drag_serial;}
''' + drag + r'''
typedef long LONG;
#define FRAME_W 800
#define FRAME_H 600
#define HD_ART_COURSE 0
typedef struct{int x,y,zoom,rot;double ax,ay,bx,by;uint32_t serial;int ox,oy;uint32_t drag_serial;} HdUiCamera;
typedef struct{int serial;} Layer;
typedef struct{int enabled;} EnvironmentConfig;
typedef struct{double wet;} WeatherSurfaceState;
typedef struct{
 HdUiCamera cam;int layered,course_view,layered_now,have_prev,cur,analysis;LONG shown_serial;
 unsigned char *local,*local_ui,*mask;int note_size,note2_size,note3_size,ball;char note[8],note2[8],note3[8];void*r;
 double off_x,off_y,off_t0,off_dur,prev_dx,prev_dy,last_arrival,interval;Layer course[2];
 EnvironmentConfig environment;double environment_seconds,environment_frame_time;int environment_running;
 WeatherSurfaceState surface;double surface_time;int lamps,rainbow;
 LegacyText *text_course,*text_ui;
} Rt;
static LegacyText frame_text_course,frame_text_ui,local_text_course,local_text_ui;
static LegacyText *g_text_course=&frame_text_course,*g_text_ui=&frame_text_ui;
static EnvironmentConfig g_frame_environment;
static int g_frame_lamps;
static int g_frame_analysis;
static double g_environment_seconds;
static int g_environment_running;
static struct{int smooth,fix_drag_scroll,camera_glide;}g_cfg={1,1,0};
static int g_lock,g_frame_serial,g_frame_course=1,g_frame_layered=1,g_frame_note_size,g_frame_note2_size,g_frame_note3_size,g_frame_ball;
static unsigned char g_frame[FRAME_W*FRAME_H*2],g_ui[FRAME_W*FRAME_H*2],g_mask[FRAME_W*FRAME_H];
static char g_frame_note[8],g_frame_note2[8],g_frame_note3[8];static HdUiCamera g_frame_cam;
static unsigned char local[FRAME_W*FRAME_H*2],local_ui[FRAME_W*FRAME_H*2],local_mask[FRAME_W*FRAME_H];
#define EnterCriticalSection(x) ((void)(x))
#define LeaveCriticalSection(x) ((void)(x))
static void hd_art_take(void){}
static void hd_art_prepare(void*r,int x){(void)r;(void)x;}
static void hdball_ingest(void*b,void*c,int l,double t){(void)b;(void)c;(void)l;(void)t;}
#define FILL_FRAME 0
static void fill(Rt*t,Layer*l,int m,LONG s){(void)t;(void)m;l->serial=(int)s;}
static void fill_art(Rt*t,LONG s){(void)t;(void)s;}
''' + slide + upload + r'''
static int checks;
#define CHECK(c) do{++checks;if(!(c)){fprintf(stderr,"FAIL line %d: %s\n",__LINE__,#c);return 1;}}while(0)
static void reset_drag(double x,double y){hd_ui_camera_set(x,y);memset(&g_drag,0,sizeof g_drag);g_drag.button=2;drag_anchor(400,300);}
static void reset_rt(Rt*t){memset(t,0,sizeof *t);t->local=local;t->local_ui=local_ui;t->mask=local_mask;t->text_course=&local_text_course;t->text_ui=&local_text_ui;t->layered=t->course_view=1;t->cam=(HdUiCamera){25,25,4,0,-32,20,-32,-20,0,0,0,0};g_frame_cam=t->cam;}
int main(void){
 // Fast boundary overshoot, then a small reversal: fixed moves at once.
 cfg.fix_drag_scroll=0;reset_drag(48,48);drag_to(0,300);drag_to(20,300);CHECK(subx==49&&suby==49);
 cfg.fix_drag_scroll=1;reset_drag(48,48);drag_to(0,300);CHECK(subx==49&&suby==49);drag_to(20,300);CHECK(subx<49&&suby<49);
 // Normal fractional movement must accumulate, without quantization drift.
 reset_drag(25,25);for(int x=401;x<=720;x++)drag_to(x,300);CHECK(fabs(subx-20)<1e-9&&fabs(suby-20)<1e-9);
 for(int x=719;x>=400;x--)drag_to(x,300);CHECK(fabs(subx-25)<1e-9&&fabs(suby-25)<1e-9);
 // Whole-tile fallback keeps fractional pointer motion until a full step.
 subtile=0;reset_drag(25,25);for(int x=401;x<=464;x++)drag_to(x,300);CHECK(gx==24&&gy==24);subtile=1;
 // Game-directed camera changes re-anchor rather than jumping to old drag start.
 reset_drag(25,25);hd_ui_camera_set(10,10);drag_to(450,300);CHECK(subx==10&&suby==10);drag_to(514,300);CHECK(subx==9&&suby==9);
 Rt t;double ox,oy;
 // Each rapid, overlapping manual change starts exactly where the last frame
 // was displayed. Exercise reversals and arrivals during unfinished slides.
 for(int i=0;i<1000;i++){
  reset_rt(&t);double now=1000+i;int n=(5+i%7)*(i%2?-1:1);
  t.off_x=-43;t.off_y=0;t.off_t0=now-40;t.off_dur=100;
  slide_offset(&t,now,&ox,&oy);g_frame_cam.x+=n;g_frame_cam.y+=n;g_frame_cam.drag_serial=1;g_frame_serial++;
  g_cfg.fix_drag_scroll=1;upload(&t,now);
  CHECK(t.have_prev&&fabs(t.off_x+(-64*n)-ox)<1e-9&&fabs(t.off_y-oy)<1e-9);
  double x,y;slide_offset(&t,now+20,&x,&y);CHECK(fabs(x)<fabs(t.off_x)&&x*t.off_x>0);
  // Same camera, fresh picture must preserve the current offset.
  g_frame_serial++;upload(&t,now+20);CHECK(fabs(t.off_x-x)<1e-9&&fabs(t.off_y-y)<1e-9);
 }
 // All four diagonal directions and reversals during an unfinished slide.
 for(int i=0;i<1000;i++){
  reset_rt(&t);double now=1000+i;
  int nx=(5+i%5)*(i%2?-1:1),ny=(3+i%6)*(i%4<2?-1:1);
  double dx=-32*(nx+ny),dy=20*(nx-ny);
  t.off_x=17;t.off_y=-9;t.off_t0=now-30;t.off_dur=100;
  slide_offset(&t,now,&ox,&oy);
  g_frame_cam.x+=nx;g_frame_cam.y+=ny;g_frame_cam.drag_serial=1;g_frame_serial++;
  upload(&t,now);CHECK(t.have_prev);
  CHECK(fabs(dx+t.off_x-ox)<1e-9&&fabs(dy+t.off_y-oy)<1e-9);
 }
 reset_rt(&t);g_frame_cam.x+=8;g_frame_cam.y+=8;g_frame_cam.drag_serial=1;g_frame_serial++;g_cfg.fix_drag_scroll=0;upload(&t,1000);CHECK(!t.have_prev&&t.off_x==0);
 reset_rt(&t);g_frame_cam.x+=8;g_frame_cam.y+=8;g_frame_serial++;g_cfg.fix_drag_scroll=1;upload(&t,1000);CHECK(!t.have_prev&&t.off_x==0);
 reset_rt(&t);g_frame_cam.x+=30;g_frame_cam.y+=30;g_frame_cam.drag_serial=1;g_frame_serial++;upload(&t,1000);CHECK(!t.have_prev);
 reset_rt(&t);g_frame_cam.zoom=2;g_frame_cam.x++;g_frame_cam.drag_serial=1;g_frame_serial++;upload(&t,1000);CHECK(!t.have_prev);
 reset_rt(&t);g_frame_cam.rot=2;g_frame_cam.x++;g_frame_cam.drag_serial=1;g_frame_serial++;upload(&t,1000);CHECK(!t.have_prev);
 // Responsive dragging must catch up without the extra trailing interval.
 // Both modes preserve the exact displayed starting point and endpoint.
 reset_rt(&t);t.interval=100;g_frame_cam.x+=8;g_frame_cam.y+=8;g_frame_cam.drag_serial=1;g_frame_serial++;
 g_cfg.camera_glide=0;upload(&t,1000);CHECK(t.have_prev);
 slide_offset(&t,1100,&ox,&oy);CHECK(fabs(ox)+fabs(oy)<1e-9);
 reset_rt(&t);t.interval=100;g_frame_cam.x+=8;g_frame_cam.y+=8;g_frame_cam.drag_serial=1;g_frame_serial++;
 g_cfg.camera_glide=1;upload(&t,1000);slide_offset(&t,1100,&ox,&oy);CHECK(fabs(ox)>1);
 slide_offset(&t,1120,&ox,&oy);CHECK(fabs(ox)+fabs(oy)<1e-9);
 // Switching the option affects the next drag without changing its anchor.
 g_cfg.camera_glide=0;g_frame_cam.x-=8;g_frame_cam.y-=8;g_frame_cam.drag_serial++;g_frame_serial++;
 upload(&t,1120);CHECK(t.have_prev);slide_offset(&t,1230,&ox,&oy);CHECK(fabs(ox)+fabs(oy)<1e-9);
 // A steady pointer motion has less tracking lag without changing distance.
 for(int mode=0;mode<2;mode++){
  reset_rt(&t);t.interval=100;g_cfg.camera_glide=mode;
  for(int i=0;i<20;i++){
   g_frame_cam.x++;g_frame_cam.y++;g_frame_cam.drag_serial++;g_frame_serial++;
   upload(&t,1000+i*100);slide_offset(&t,1100+i*100,&ox,&oy);
   if(!mode)CHECK(fabs(ox)+fabs(oy)<1e-9);else CHECK(ox>0);
  }
 }
 g_cfg.camera_glide=0;
 // A large diagonal must start at the same displayed camera position.
 // Native captures separately check real terrain in disoccluded corners.
 reset_rt(&t);g_frame_cam.y+=9;g_frame_cam.drag_serial=1;g_frame_serial++;upload(&t,1000);
 CHECK(t.have_prev&&fabs(t.off_x-288)<1e-9&&fabs(t.off_y-180)<1e-9);
 reset_rt(&t);g_frame_cam.x+=5;g_frame_cam.y-=5;g_frame_cam.drag_serial=1;g_frame_serial++;upload(&t,1000);CHECK(t.have_prev);
 reset_rt(&t);g_frame_cam.x+=2;g_frame_cam.y-=1;g_frame_cam.drag_serial=1;g_frame_serial++;upload(&t,1000);CHECK(t.have_prev);
 g_frame_analysis=1;g_frame_serial++;upload(&t,1500);CHECK(t.analysis==1);
 g_frame_analysis=0;g_frame_serial++;upload(&t,1600);CHECK(t.analysis==0);
 printf("PASS: %d production drag/presenter checks; old cut and edge dead zone reproduced; fractional, reversal, release-frame, game-jump, zoom, rotation controls pass\n",checks);return 0;
}
'''
p = out / 'middle_scroll.c'
p.write_text(code)
exe = out / 'middle_scroll.exe'
compiler = sys.argv[1] if len(sys.argv) > 1 else 'F:/dev/tools_ext/llvm/bin/clang-cl.exe'
subprocess.run([compiler, '/nologo', '/W3', '/TC', '/I'+str(root/'port/src'), str(p), '/Fo:' + str(out / 'middle_scroll.obj'), '/Fe:' + str(exe)], cwd=out, check=True)
result = subprocess.run([str(exe)], cwd=out, capture_output=True, text=True, creationflags=0x08000000 | 0x4000)
print(result.stdout, end='')
print(result.stderr, end='', file=sys.stderr)
result.check_returncode()

"""Exercise the production frame logger's bounded capture policy without a game."""
import argparse
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("compiler")
parser.add_argument("--baseline", action="store_true")
args = parser.parse_args()
out = ROOT / "build/frame-log-policy" / ("baseline" if args.baseline else "candidate")
out.mkdir(parents=True, exist_ok=True)
relative = "port/src/port/hd_native.c"
source = (subprocess.check_output(["git", "show", "HEAD:" + relative], cwd=ROOT).decode()
          if args.baseline else (ROOT / relative).read_text())
start = source.index("static void frame_log(")
end = source.index("\ntypedef struct {", start)
production = source[start:end]
harness = r'''
#define _CRT_SECURE_NO_WARNINGS
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
typedef struct { int course_view, layered, layered_now; void *r; } Rt;
static int dialog_gap, report_gap, captures;
static long g_frame_serial;
static int fef_cover_screen(void) { return -1; }
static int dlgf_gap(void) { return dialog_gap; }
static int rpf_gap(void) { return report_gap; }
static double host_now_ms(void) { return 0; }
#define SDL_PIXELFORMAT_ARGB8888 0
static int SDL_RenderReadPixels(void *r, void *rect, int format, void *px, int pitch) {
  (void)r; (void)rect; (void)format; (void)px; (void)pitch; return 0;
}
static void write_bmp(const char *path, uint32_t *px, int w, int h) {
  (void)path; (void)px; (void)w; (void)h; captures++;
}
'''
harness += production
harness += r'''
static int expect(int actual, int wanted, const char *claim) {
  if (actual == wanted) return 0;
  fprintf(stderr, "FAIL %s: got%d wanted%d\n", claim, actual, wanted); return 1;
}
int main(void) {
  _putenv_s("SIMGOLF_FRAMELOG", "frames.csv");
  _putenv_s("SIMGOLF_FRAMELOG_SHOTS", "capture-");
  _putenv_s("SIMGOLF_TEXTURE_TRACE", "1");
  Rt rt = {1, 1, 1, NULL};
  report_gap = 1;
  frame_log(&rt, 1, 1, 1);
  if (expect(captures, 1, "real report gap captured while the texture layer is present")) return 1;
  report_gap = 0;
  rt.layered_now = 0;
  for (int i = 2; i <= 61; i++) frame_log(&rt, 1, 1, i);
  if (expect(captures, 61, "ordinary fallback budget is independent of earlier gap captures")) return 1;
  rt.layered_now = 1;
  report_gap = 1;
  for (int i = 62; i <= 121; i++) frame_log(&rt, 1, 1, i);
  if (expect(captures, 120, "real gap captures have a separate bounded budget")) return 1;
  report_gap = 0; dialog_gap = 1;
  frame_log(&rt, 1, 1, 122);
  if (expect(captures, 120, "dialog and report gaps share the bounded coverage budget")) return 1;
  dialog_gap = 0;
  rt.layered_now = 0;
  _putenv_s("SIMGOLF_FRAMELOG_AT", "200");
  for (int i = 123; i <= 200; i++) frame_log(&rt, 1, 1, i);
  if (expect(captures, 121, "explicit frame request survives both exhausted budgets")) return 1;
  puts("PASS frame logger: 5 capture-policy checks"); return 0;
}
'''
file = out / "frame_log_policy.c"
file.write_text(harness)
exe = out / "frame_log_policy.exe"
subprocess.run([args.compiler, "--target=i686-pc-windows-msvc", "/nologo", "/O2",
                "/Fe:" + str(exe), str(file), "/Fo:" + str(out / "frame_log_policy.obj"),
                "/link", "/SUBSYSTEM:WINDOWS", "/ENTRY:mainCRTStartup", "/MANIFEST:EMBED",
                "/MANIFESTUAC:level='asInvoker' uiAccess='false'"], check=True, cwd=out)
result = subprocess.run([str(exe)], capture_output=True, text=True, cwd=out)
(out / "result.txt").write_text(result.stdout + result.stderr)
print(result.stdout + result.stderr, end="")
result.check_returncode()

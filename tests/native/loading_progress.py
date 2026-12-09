"""Exercise the exact render-thread interpolation with fast, stalled and restarted loads."""
from pathlib import Path
import subprocess
import sys

root = Path(__file__).resolve().parents[2]
out = root / 'build/loading-progress'
out.mkdir(parents=True, exist_ok=True)
source = r'''
#include "port/ui/loading_progress.h"
#include <stdio.h>
#include <stdlib.h>
static int checks;
static void check(int ok, const char *why) {
  checks++;
  if (!ok) { fprintf(stderr, "FAIL: %s\n", why); exit(1); }
}
int main(void) {
  LoadingProgress p = {0};
  check(loading_progress_step(&p, 1, 0, 0) == 0, "start empty");
  float old = 0;
  for (int i = 1; i <= 60; i++) {
    float v = loading_progress_step(&p, 1, 25, i * 16.0);
    check(v >= old && v <= 25, "smooth and bounded by real target");
    if (i < 6) check(v > old && v - old < 6, "coarse update has intermediate frames");
    old = v;
  }
  float before = old;
  check(loading_progress_step(&p, 1, 5, 1000) >= before, "late lower update never reverses the bar");
  float stalled = loading_progress_step(&p, 1, 25, 60000);
  check(stalled <= 25, "stalled work never invents progress");
  for (int i = 1; i <= 600; i++)
    check(loading_progress_step(&p, 1, 100, 60000 + i * 16) <= 99, "never complete early");
  check(loading_progress_step(&p, 2, 75, 70000) == 0, "new load resets even if first update is nonzero");
  check(loading_progress_step(&p, 2, -1, 70016) == -1 && !p.active, "indeterminate screen resets");
  check(loading_progress_step(&p, 2, 50, 70032) == 0, "determinate progress starts cleanly");
  check(loading_progress_step(&p, 2, 50, 70020) == 0, "clock reversal cannot regress");
  puts("PASS loading progress: smooth real progress, stalls, resets, completion ceiling");
  printf("%d assertions\n", checks);
}
'''
(out / 'test.c').write_text(source)
compiler = sys.argv[1] if len(sys.argv) > 1 else 'F:/dev/tools_ext/llvm/bin/clang-cl.exe'
exe = out / 'test.exe'
r = subprocess.run([compiler, '--target=i686-pc-windows-msvc', '/nologo', '/W4', '/O2',
                    '/I' + str(root / 'port/src'), str(out / 'test.c'), '/Fe' + str(exe)],
                   cwd=out, capture_output=True, text=True)
if r.returncode:
    print(r.stdout, r.stderr)
    raise SystemExit(r.returncode)
subprocess.run([str(exe)], check=True)

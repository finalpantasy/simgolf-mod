"""Exercise actual loading scopes and scratch rejection without a game window."""
import json
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
out = ROOT / 'build/loading-policy'
out.mkdir(parents=True, exist_ok=True)
runtime = (ROOT / 'port/src/port/runtime.c').read_text()
scope = runtime[runtime.index('static unsigned g_loading_depth;'):runtime.index('\nvoid *ExceptionList;')]
art = (ROOT / 'port/src/port/hd_art.c').read_text()
snap = art[art.index('static int snap_begin('):art.index('\n// After the draw:')]
if '--mutant' in sys.argv:
    snap = snap.replace('if (port_loading_fast() && dst', 'if (0 && dst')
source = r'''
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
static int setting = 1, reads;
static int mods_get_int(const char *key, int fallback) {
  if (strcmp(key, "performance.fast_loading") || fallback != 1) abort();
  reads++;
  return setting;
}
'''
source += scope
source += r'''
static uint32_t scratch = 0x20000, back = 0x30000;
static int checks, buffers;
static uint32_t fake_u32(uint32_t address) {
  if (address == 0x4c1570) return 0x40000;
  if (address == 0x40004) return back;
  if (address == 0x5aa77c) return scratch;
  return 0;
}
#define U32(a) fake_u32((uint32_t)(a))
#define SCRATCH 0x5aa778u
static struct { void *owner; int w, h; } g_rec = {(void *)1, 800, 600};
static int mem_ok(uint32_t p, uint32_t n) { (void)p; (void)n; checks++; return 0; }
static int hd_ui_back_buffer(uint32_t *base, int *pitch, int *w, int *h) {
  buffers++; *base=0; *pitch=800; *w=800; *h=600; return 1;
}
typedef struct {
  uint32_t base; int pitch, ox, oy, rx, ry, rw, rh; uint16_t *before;
} Snap;
'''
source += snap
source += r'''
static int failures, assertions;
static void expect(int yes, const char *message) {
  assertions++;
  if (!yes) { failures++; fprintf(stderr,"FAIL %s\n",message); }
}
int main(void) {
  expect(!port_loading_fast(), "ordinary gameplay retains original timing");
  port_loading_end();
  expect(!port_loading_fast(), "unbalanced end cannot underflow");
  port_loading_begin();
  expect(port_loading_fast() && reads==1, "enabled at outer asset boundary");
  port_loading_begin();
  expect(port_loading_fast() && reads==1, "nested loaders keep the same setting");
  setting=0;
  port_loading_end();
  expect(port_loading_fast(), "nested return does not end parent scope");
  Snap snap;
  expect(!snap_begin(&snap,scratch,0,0,60,60) && checks==0 && buffers==0,
         "private scratch draw rejected without querying graphics memory");
  scratch=back;
  expect(!snap_begin(&snap,back,0,0,60,60) && checks==1,
         "scratch alias of visible back buffer retains validation");
  scratch=0x20000;
  expect(!snap_begin(&snap,0x50000,0,0,60,60) && checks==2,
         "other destination retains validation");
  port_loading_end();
  expect(!port_loading_fast(), "game timing restored on outer return");
  port_loading_begin();
  expect(!port_loading_fast() && reads==2, "original switch read at next load");
  expect(!snap_begin(&snap,scratch,0,0,60,60) && checks==3,
         "original switch retains original scratch validation");
  port_loading_end();
  setting=1;
  for (int i=0;i<1000;i++) { port_loading_begin(); port_loading_end(); }
  expect(!port_loading_fast(), "repeated loads never leak scope into gameplay");
  printf("loading policy: %d assertions, %d failures\n",assertions,failures);
  return failures != 0;
}
'''
(out / 'loading.c').write_text(source)
compiler = next((a for a in sys.argv[1:] if not a.startswith('--')), 'F:/dev/tools_ext/llvm/bin/clang-cl.exe')
exe=out/'loading.exe'
subprocess.run([compiler,'--target=i686-pc-windows-msvc','/nologo','/W4','/O2',str(out/'loading.c'),'/Fe'+str(exe)],cwd=out,check=True,capture_output=True)
subprocess.run([str(exe)],check=True)

web = '#define __EMSCRIPTEN__\n#include <stdio.h>\n' + scope + r'''
int main(void) {
  for (int i=0; i<1000; i++) {
    port_loading_begin(); port_loading_begin();
    if (port_loading_fast()) return 1;
    port_loading_end();
    if (port_loading_fast()) return 2;
    port_loading_end();
    if (port_loading_fast()) return 3;
  }
  puts("loading browser policy: 3000 scope checks, fast timing always disabled");
  return 0;
}
'''
(out/'browser.c').write_text(web)
web_exe=out/'browser.exe'
subprocess.run([compiler,'--target=i686-pc-windows-msvc','/nologo','/W4','/O2',str(out/'browser.c'),'/Fe'+str(web_exe)],cwd=out,check=True,capture_output=True)
subprocess.run([str(web_exe)],check=True)

# Validate real cached bodies and also prove that changed source anchors fail.
sys.path.insert(0,str(ROOT/'port/tools/translate'))
from required_patches import validate_required_patches
cfg=json.loads((ROOT/'port/tools/translate/golf.loading.json').read_text())
cache=Path('F:/dev/simgolf/build/ghidra_work/port/functions.jsonl')
if not cache.is_file():
    print('loading translation: cached bodies unavailable; not run')
    raise SystemExit(0)
functions=[json.loads(line) for line in cache.open(encoding='utf-8')]
selected=[f for f in functions if f['name'] in cfg['patches']]
validate_required_patches(selected,cfg['required_patch_counts'],cfg['patches'])
for f in selected:
    assert f['c'].count('return ') == 1, f['name']
    mutated=[dict(x) for x in selected]
    next(x for x in mutated if x['name']==f['name'])['c']=f['c'].replace('return ', 'changed_keyword ')
    try:
        validate_required_patches(mutated,cfg['required_patch_counts'],cfg['patches'])
    except ValueError:
        pass
    else:
        raise AssertionError('mutated return anchor was not rejected')
print('loading translation: all 3 loader scopes validated, 3 changed-return controls rejected')

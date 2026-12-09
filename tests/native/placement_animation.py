"""Check construction opacity across the original untyped-word/float ABI."""
from pathlib import Path
import json
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'build/placement-animation-units'
OUT.mkdir(parents=True, exist_ok=True)
compiler = sys.argv[1] if len(sys.argv) > 1 else 'F:/dev/tools_ext/llvm/bin/clang-cl.exe'
header = ROOT / 'port/src/port/golf/placement_animation.h'

# Exercise ordered patches, including both repeated large-building fade sites.
patch = json.loads((ROOT / 'port/tools/translate/golf.placement_animation.json').read_text())
anchors = patch['patches']['FUN_00463180']
body = anchors[0][0] + '\n' + (anchors[1][0] + '\n') * 2
literal = 'FUN_00474440(sprite,dst,0,0,0x3e800000,0,1);'
body += literal
for config in [ROOT / 'port/tools/translate/golf.json', *sorted((ROOT / 'port/tools/translate').glob('golf.*.json'))]:
    for old, new in json.loads(config.read_text()).get('patches', {}).get('FUN_00463180', []):
        body = body.replace(old, new)
assert body.count('placement_animation_alpha(') == 3
assert literal in body, 'existing literal float words stay unchanged'

fixture = r'''
#include <stdint.h>
#include <stdio.h>
#include <string.h>
static int enabled=1;
#include "HEADER"
#ifndef __EMSCRIPTEN__
int mods_get_int(const char *key,int fallback){
  if(strcmp(key,"fixes.placement_animation"))return fallback;
  return enabled;
}
#endif
static float backing_sprite_method(uint32_t word){
  float opacity;memcpy(&opacity,&word,sizeof opacity);return opacity;
}
static int checks;
#define CHECK(v) do{checks++;if(!(v)){fprintf(stderr,"FAIL line %d: %s\n",__LINE__,#v);return 1;}}while(0)
int main(void){
 for(int frame=0;frame<=20;frame++){
  float opacity=(float)frame*0.05f;
  uint32_t word=placement_animation_alpha(opacity);
  CHECK(backing_sprite_method(word)==opacity);
  if(frame>0)CHECK(word!=0);
 }
 for(int frame=0;frame<20;frame++){
  float opacity=(float)frame*0.04f+0.2f;
  CHECK(backing_sprite_method(placement_animation_alpha(opacity))==opacity);
 }
 CHECK(placement_animation_alpha(0.25f)==0x3e800000u);
#ifndef __EMSCRIPTEN__
 enabled=0;
 CHECK(placement_animation_alpha(0.5f)==0);
 CHECK(placement_animation_alpha(1.0f)==1);
 CHECK(backing_sprite_method(placement_animation_alpha(0.5f))!=0.5f);
 enabled=1;
 CHECK(backing_sprite_method(placement_animation_alpha(0.5f))==0.5f);
#endif
 printf("PASS construction opacity: %d original-ABI controls\n",checks);
 return 0;
}
'''

def run(label, target_header, browser=False):
    source = OUT / (label + '.c')
    source.write_text(fixture.replace('HEADER', target_header.as_posix()))
    exe = OUT / (label + '.exe')
    args = [compiler, '/nologo', '/W3', '/TC', '/I' + str(ROOT / 'port/src'), str(source), '/Fo:' + str(OUT / (label + '.obj')), '/Fe:' + str(exe)]
    if browser:
        args.append('/D__EMSCRIPTEN__')
    subprocess.run(args, cwd=OUT, check=True, capture_output=True, text=True)
    return subprocess.run([str(exe)], capture_output=True, text=True, creationflags=0x08000000)

for label, browser in [('native', False), ('browser-contract', True)]:
    result = run(label, header, browser)
    print(result.stdout, end='')
    if result.returncode:
        raise RuntimeError(result.stderr)

mutant = OUT / 'broken-opacity.h'
mutant.write_text(header.read_text().replace('return value.bits;', 'return (uint32_t)opacity;'))
result = run('numeric-cast-regression', mutant)
(OUT / 'numeric-cast-regression.log').write_text(result.stdout + result.stderr)
assert result.returncode != 0, 'unchanged opacity controls must reject the numeric-cast regression'
print('PASS ordered three-site binding and numeric-cast regression sensitivity')

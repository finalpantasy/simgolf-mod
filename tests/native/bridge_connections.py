"""Compile a synthetic bridge neighbor loop through the real translator.

No game data, generated source, windows or audio are needed. The unpatched
translation must fail the same rotation contract that the candidate passes.
"""
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TOOLS = ROOT / 'port/tools/translate'
PATCH = json.loads((TOOLS / 'golf.bridgeconnections.json').read_text())
ANCHOR = PATCH['patches']['FUN_0040f5c0'][0][0]

# Deliberately synthetic: only the patch anchor shares the original names.
SOURCE = '''void FUN_0040f5c0(void)
{
  float fVar30;
  unsigned uStack_1238;
  unsigned path = 0, land = 0;
  int water = 0;
  ''' + ANCHOR + '''
  do {
    unsigned heading = (uint)fVar30 & 7;
    path >>= 1;
    land >>= 1;
    if (path_bits & (1u << (heading / 2))) {
      path |= 8;
      if (water_bits & (1u << (heading / 2))) water = 1;
      else land |= 8;
    }
    fVar30 = (float)((int)fVar30 + 2);
    uStack_1238--;
  } while (uStack_1238 != 0);
  result_path = path;
  result_land = land;
  result_water = water;
  return;
}
'''

PRELUDE = '''#include <stdio.h>
#include "port/ghidra_prelude.h"
#undef PORT_TRACE
#define PORT_TRACE(...) ((void)0)
typedef uint32_t undefined4;
static char rotation;
static unsigned path_bits, water_bits, result_path, result_land;
static int result_water, enabled = 1;
int bridge_mod_int(const char *key, int fallback) {
  (void)key; (void)fallback; return enabled;
}
'''
MAIN = '''
static unsigned rotated(unsigned value, int turns) {
  return ((value >> turns) | (value << (4 - turns))) & 15;
}
int main(void) {
  int checks = 0, failures = 0;
  for (int r = 0; r < 4; r++) {
    rotation = (char)(r * 2);
    for (unsigned p = 0; p < 16; p++) {
      for (unsigned w = 0; w < 16; w++) {
        path_bits = p; water_bits = w;
        enabled = 1;
        FUN_0040f5c0();
        checks++;
        if (result_path != rotated(p, r) || result_land != rotated(p & ~w, r)
            || result_water != ((p & w) != 0)) failures++;
      }
    }
  }
  /* Disabling the correction retains the former heading-zero masks. */
#ifndef __EMSCRIPTEN__
  enabled = 0;
  for (int r = 0; r < 4; r++) {
    rotation = (char)(r * 2); path_bits = 3; water_bits = 1;
    FUN_0040f5c0(); checks++;
    if (result_path != 3 || result_land != 2 || result_water != 1) failures++;
  }
#endif
  printf("bridge connections: %d checks, %d failures\\n", checks, failures);
  return failures ? 1 : 0;
}
'''


def translate(out, config, source=SOURCE):
    export = out / 'export'
    export.mkdir(parents=True, exist_ok=True)
    fn = {'name': 'FUN_0040f5c0', 'addr': '0040f5c0',
          'sig': 'void FUN_0040f5c0(void)', 'c': source}
    (export / 'functions.jsonl').write_text(json.dumps(fn) + '\n')
    (export / 'types.h').write_text('')
    cfg = out / 'golf.json'
    cfg.write_text(json.dumps(config))
    return subprocess.run([sys.executable, str(TOOLS / 'translate.py'),
        '--export', str(export), '--module', 'golf', '--range',
        '0x40f5c0-0x40f5c1', '--out', str(out / 'gen'), '--config', str(cfg)],
        capture_output=True, text=True)


def compiled_loop(out, compiler, browser=False):
    generated = next((out / 'gen').glob('golf_0*.c')).read_text()
    # Keep the emitted function and stack-frame macros, discard file includes.
    generated = '\n'.join(line for line in generated.splitlines()
                          if not line.startswith('#include'))
    # Substitute only the camera byte's absolute address with fixture storage.
    generated = re.sub(r'^#define DAT_005685f4 .*$',
                       '#define DAT_005685f4 rotation', generated, flags=re.M)
    fixture = out / 'fixture.c'
    helper = (ROOT / 'port/src/port/golf/bridge_connections.c').read_text()
    fixture.write_text(PRELUDE + helper + generated + MAIN)
    exe = out / 'fixture.exe'
    defines = ['/D__EMSCRIPTEN__'] if browser else []
    # Compile the helper separately too: fixture headers must not mask an
    # include-order or declaration error in the production translation unit.
    subprocess.run([compiler, '--target=i686-pc-windows-msvc', '/nologo', *defines,
        '/W4', '/WX', '/c', '/I' + str(ROOT / 'port/src'),
        str(ROOT / 'port/src/port/golf/bridge_connections.c'),
        '/Fo:' + str(out / 'helper.obj')], check=True, cwd=out)
    subprocess.run([compiler, '--target=i686-pc-windows-msvc', '/nologo', *defines,
        '/W4', '/WX', '/I' + str(ROOT / 'port/src'), str(fixture),
        '/Fe:' + str(exe), '/Fo:' + str(out / 'fixture.obj')], check=True, cwd=out)
    return subprocess.run([str(exe)], capture_output=True, text=True)


def main():
    compiler = sys.argv[1]
    root = ROOT / 'build/bridge-connections-units'
    for label, cfg in [('baseline', {}), ('candidate', PATCH), ('browser-helper', PATCH)]:
        out = root / label
        result = translate(out, cfg)
        if result.returncode:
            raise RuntimeError(result.stderr)
        tested = compiled_loop(out, compiler, browser=label == 'browser-helper')
        print(label + ': ' + tested.stdout.strip())
        if label == 'baseline':
            if tested.returncode != 1 or not re.search(r'[1-9][0-9]* failures', tested.stdout):
                raise RuntimeError('Baseline did not expose rotated bridge masks')
        elif tested.returncode:
            raise RuntimeError('Candidate failed bridge mask contracts')
    for label, source in [('missing', SOURCE.replace(ANCHOR, 'uStack_1238 = 4;\n fVar30 = 0;')),
                          ('duplicate', SOURCE.replace(ANCHOR, ANCHOR + '\n' + ANCHOR))]:
        result = translate(root / label, PATCH, source)
        if result.returncode == 0 or 'required translator patches failed' not in result.stderr:
            raise RuntimeError(label + ': broken bridge patch anchor was accepted')
    print('PASS: baseline fails, all rotations and water/land masks pass, legacy switch and patch gates pass')


if __name__ == '__main__':
    main()

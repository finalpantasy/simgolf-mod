"""Native x86 failure injection for the three actual settings writers.

Only disposable files under build are used. Production function bodies are
compiled unchanged; wrappers inject I/O failures around the real Windows CRT.
"""
import argparse
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]

def function(text, name):
    m = re.search(r'^.*\b' + name + r'\([^\n]*\) \{.*?^\}', text, re.M | re.S)
    # Do not let .* consume preceding definitions.
    if not m:
        raise ValueError(name + ' missing')
    start = text.rfind('\n', 0, text.index(name + '(', m.start())) + 1
    return text[start:m.end()] + '\n'

BASE = r'''
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <string.h>
#include <ctype.h>
#include "mods/mods.h"
#include "mods/mods_core.h"
static int fault;
static FILE*test_open(const char*p,const char*m) {if(fault==1)return NULL;return fopen(p,m);}
static int test_error(FILE*f) {return fault==2 ? 1 : ferror(f);}
static int test_flush(FILE*f) {int r=fflush(f);return fault==3 ? -1 : r;}
static int test_close(FILE*f) {int r=fclose(f);return fault==4 ? -1 : r;}
static BOOL test_replace(const char*a,const char*b,DWORD flags) {return fault==5 ? FALSE : MoveFileExA(a,b,flags);}
static void*test_calloc(size_t n,size_t z) {return fault==6 ? NULL : calloc(n,z);}
typedef struct {char*key;char*val[MS__COUNT];char*origin;} Entry;
static Entry entries[1],*g_e=entries;
static int g_n=1;
static const char*ini_value(const Entry*e) {return e->val[MS_LIVE]?e->val[MS_LIVE]:e->val[MS_INI];}
#define OPT_MAX 8
static char g_opt_path[MAX_PATH];
static int g_nopt=1;
static char*g_okey[OPT_MAX]={"ui.hud"},*g_oval[OPT_MAX]={"frosted_mint"};
#define fopen test_open
#define ferror test_error
#define fflush test_flush
#define fclose test_close
#define MoveFileExA test_replace
#define calloc test_calloc
'''
TEST = r'''
#undef fopen
#undef ferror
#undef fflush
#undef fclose
#undef MoveFileExA
#undef calloc
static int checks,failures;
#define CHECK(x) do{checks++;if(!(x)){failures++;printf("FAIL %d %s\n",__LINE__,#x);}}while(0)
static void seed(const char*p){FILE*f=fopen(p,"wb");CHECK(f!=NULL);if(f){fwrite("previous-good",1,13,f);CHECK(fclose(f)==0);}}
static int preserved(const char*p){char b[64]={0};FILE*f=fopen(p,"rb");if(!f)return 0;size_t n=fread(b,1,sizeof b,f);fclose(f);return n==13&&!memcmp(b,"previous-good",13);}
static int run_writer(int writer,const char*p){
 if(writer==0){ModLoadOrder lo={0};lo.active="vanilla";return loadorder_write(&lo,p);}
 if(writer==1)return mods_store_save_ini(p);
 snprintf(g_opt_path,sizeof g_opt_path,"%s",p);option_write();return 1;
}
int main(void){
 entries[0].key="ui.hud";entries[0].val[MS_INI]="frosted_mint";
 for(int writer=0;writer<3;writer++){
  char path[32],tmp[40];snprintf(path,sizeof path,"settings-%d.ini",writer);snprintf(tmp,sizeof tmp,"%s.tmp",path);
  fault=0;seed(path);CHECK(run_writer(writer,path));CHECK(!preserved(path));
  for(int which=1;which<=5;which++){
   fault=0;seed(path);fault=which;int ok=run_writer(writer,path);fault=0;
   CHECK(preserved(path));if(writer<2)CHECK(!ok);CHECK(GetFileAttributesA(tmp)==INVALID_FILE_ATTRIBUTES);
  }
  fault=0;seed(path);HANDLE locked=CreateFileA(path,GENERIC_READ,FILE_SHARE_READ,NULL,OPEN_EXISTING,0,NULL);
  CHECK(locked!=INVALID_HANDLE_VALUE);int ok=run_writer(writer,path);CHECK(preserved(path));if(writer<2)CHECK(!ok);CloseHandle(locked);
  CHECK(GetFileAttributesA(tmp)==INVALID_FILE_ATTRIBUTES);CHECK(run_writer(writer,path));CHECK(!preserved(path));remove(path);
 }
#ifndef BASELINE
 fault=0;seed("allocation.ini");fault=6;CHECK(!mods_store_save_ini("allocation.ini"));fault=0;CHECK(preserved("allocation.ini"));remove("allocation.ini");
#endif
 printf("settings I/O: %d checks, %d failures\n",checks,failures);return failures?1:0;
}
'''

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('compiler')
    ap.add_argument('--baseline')
    args = ap.parse_args()
    out = ROOT / 'build/pr-settings-io' / ('baseline' if args.baseline else 'candidate')
    out.mkdir(parents=True, exist_ok=True)
    snippets = []
    # toml_str/toml_key: the writer's string escaping helpers (absent before 0.1.24).
    for path, name in [('port/src/mods/manifest.c', 'toml_str'), ('port/src/mods/manifest.c', 'toml_key'),
                       ('port/src/mods/manifest.c', 'loadorder_write'),
                       ('port/src/mods/store.c', 'mods_store_save_ini'),
                       ('port/src/mods/mods_runtime.c', 'option_write')]:
        text = subprocess.check_output(['git', 'show', args.baseline + ':' + path], cwd=ROOT, text=True) if args.baseline else (ROOT / path).read_text()
        # Anchor the function declaration, then its column-zero closing brace.
        match = re.search(r'^(?:static )?(?:int|void) ' + name + r'\([^\n]*\) \{.*?^\}', text, re.M | re.S)
        if not match and name.startswith('toml_'):
            continue
        if not match:
            raise ValueError(name + ' definition missing')
        snippets.append(match[0])
    fixture = out / 'fixture.c'
    fixture.write_text(BASE + '\n'.join(snippets) + TEST)
    exe = out / 'fixture.exe'
    flags = ['/DBASELINE'] if args.baseline else []
    subprocess.run([args.compiler, '--target=i686-pc-windows-msvc', '/nologo', '/TC', '/D_CRT_SECURE_NO_WARNINGS', *flags, '/I' + str(ROOT / 'port/src'), str(fixture), '/Fe:' + str(exe), '/Fo:' + str(out / 'fixture.obj')], check=True, cwd=out)
    result = subprocess.run([str(exe)], capture_output=True, text=True, cwd=out)
    print(result.stdout.strip())
    if args.baseline:
        # The old store dereferences a failed allocation. Its abort is also a
        # defect, so the preserved-file assertions printed before it matter.
        if result.returncode == 0 or 'FAIL ' not in result.stdout:
            raise RuntimeError('Baseline did not detect a settings write defect')
    elif result.returncode:
        raise RuntimeError('Candidate failed settings preservation')

if __name__ == '__main__':
    main()

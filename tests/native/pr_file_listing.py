"""Actual x86 listing shim over the actual native Windows filesystem reader.

Creates disposable files only. The baseline must demonstrate its 512-entry
cutoff; the candidate must enumerate every file and report allocation failure.
"""
import argparse
import re
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]

def extract(text, name):
    match = re.search(r'^(?:static )?[^\n;]*\b' + name + r'\([^\n]*\) \{.*?^\}', text, re.M | re.S)
    if not match:
        raise ValueError(name + ' definition missing')
    return match[0] + '\n'

BASE = r'''
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <limits.h>
#include <string.h>
#include <direct.h>
static char game_dir[MAX_PATH];
static const char*host_game_dir(void){return game_dir;}
static const char*host_user_dir(void){return "unused-private-user-folder";}
typedef void(*fs_list_fn)(void*,const char*,int,unsigned);
'''
SHIM = r'''
typedef uint32_t nu;
#define API_TRACE() ((void)0)
#define P(n) ((void*)(uintptr_t)(n))
#define S(n) ((char*)P(n))
#define U32(n,o) (*(uint32_t*)((uint8_t*)P(n)+(o)))
#define OBJ_FIND 1
static void*object;
static unsigned g_last_error;
static int fail_calloc,fail_realloc;
static void*test_calloc(size_t n,size_t z){return fail_calloc?NULL:calloc(n,z);}
static void*test_realloc(void*p,size_t n){return fail_realloc?NULL:realloc(p,n);}
static nu obj_new(int t,void*p){(void)t;object=p;return 100;}
static void*obj_get(nu h,int t){(void)t;return h==100?object:NULL;}
static void obj_free(nu h){(void)h;object=NULL;}
#define calloc test_calloc
#define realloc test_realloc
#define FindFirstFileA game_FindFirstFileA
#define FindNextFileA game_FindNextFileA
#define FindClose game_FindClose
'''
TEST = r'''
#undef calloc
#undef realloc
static int checks,failures;
#define CHECK(x) do{checks++;if(!(x)){failures++;printf("FAIL %d %s\n",__LINE__,#x);}}while(0)
int main(void){
 GetCurrentDirectoryA(sizeof game_dir,game_dir);_mkdir("enum");
 int stages[]={0,1,512,513,1000};int made=0;
 for(int stage=0;stage<5;stage++){
  int want=stages[stage];char name[80];
  while(made<want){snprintf(name,sizeof name,"enum/%04d.dat",made++);FILE*f=fopen(name,"wb");CHECK(f!=NULL);if(f){fputc('x',f);fclose(f);}}
  uint8_t data[320];char pattern[]="enum/*.dat";int count=0,seen[1000]={0};
  nu h=game_FindFirstFileA((nu)(uintptr_t)pattern,(nu)(uintptr_t)data);
  if(want==0){CHECK(h==0xFFFFFFFFu && g_last_error==2);continue;}
  CHECK(h!=0xFFFFFFFFu);
  if(h!=0xFFFFFFFFu){do{int i=-1;sscanf((char*)data+44,"%d.dat",&i);CHECK(i>=0&&i<want);if(i>=0&&i<want){CHECK(!seen[i]);seen[i]=1;}CHECK(*(uint32_t*)(data+32)==1);count++;}while(game_FindNextFileA(h,(nu)(uintptr_t)data));CHECK(game_FindClose(h));CHECK(!object);}
  CHECK(count==want);
 }
#ifndef BASELINE
 uint8_t data[320];char pattern[]="enum/*.dat";
 fail_calloc=1;CHECK(game_FindFirstFileA((nu)(uintptr_t)pattern,(nu)(uintptr_t)data)==0xFFFFFFFFu && g_last_error==8);fail_calloc=0;
 fail_realloc=1;CHECK(game_FindFirstFileA((nu)(uintptr_t)pattern,(nu)(uintptr_t)data)==0xFFFFFFFFu && g_last_error==8);fail_realloc=0;
 CHECK(!object);CHECK(!game_FindClose(999));
#endif
 printf("file listing: %d checks, %d failures\n",checks,failures);return failures?1:0;
}
'''

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('compiler')
    ap.add_argument('--baseline')
    args = ap.parse_args()
    out = ROOT / 'build/pr-file-listing' / ('baseline' if args.baseline else 'candidate')
    out.mkdir(parents=True, exist_ok=True)
    def source(path):
        return subprocess.check_output(['git', 'show', args.baseline + ':' + path], cwd=ROOT, text=True) if args.baseline else (ROOT / path).read_text()
    fs = source('port/src/port/fs_native.c')
    win32 = source('port/src/port/win32.c')
    listing = win32.split('// FindFirstFileA: the whole listing is gathered up front.')[1].split('// ------------------------------------------------------------------ WINMM')[0]
    code = BASE + ''.join(extract(fs, name) for name in ('base_for', 'normalize', 'has_parent_part', 'fs_list')) + SHIM + listing + TEST
    fixture = out / 'fixture.c'
    fixture.write_text(code)
    exe = out / 'fixture.exe'
    flags = ['/DBASELINE'] if args.baseline else []
    subprocess.run([args.compiler, '--target=i686-pc-windows-msvc', '/nologo', '/D_CRT_SECURE_NO_WARNINGS', '/TC', *flags, str(fixture), '/Fe:' + str(exe), '/Fo:' + str(out / 'fixture.obj')], check=True, cwd=out)
    with tempfile.TemporaryDirectory(prefix='listing-', dir=out) as directory:
        result = subprocess.run([str(exe)], capture_output=True, text=True, cwd=directory)
    print(result.stdout.strip())
    if args.baseline:
        if result.returncode == 0 or 'FAIL ' not in result.stdout:
            raise RuntimeError('Baseline did not detect the 512-file cutoff')
    elif result.returncode:
        raise RuntimeError('Candidate listing failed')

if __name__ == '__main__':
    main()

"""Exercise the supplied translated loader over real disposable theme folders.

Never writes game data or launches the game. Decompiled input stays in build/.
Both the old loader's lost custom folder and the corrected loader are checked.
"""
import argparse
import json
import re
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PRELUDE = r'''
#pragma clang diagnostic error "-Wimplicit-function-declaration"
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <stdbool.h>
#include <ctype.h>
#include <string.h>
typedef uint8_t byte, undefined1;
typedef uint32_t undefined4;
typedef unsigned uint;
#define PORT_TRACE(a) ((void)0)
static const char*host_game_dir(void){return ".";}
static const char*host_user_dir(void){return "unused";}
typedef void(*fs_list_fn)(void*,const char*,int,unsigned);
'''
HARNESS = r'''
static char names[100][100];
static int n_names, checks, failures;
#define CHECK(x) do{checks++;if(!(x)){failures++;printf("FAIL line %d: %s\n",__LINE__,#x);}}while(0)
static void add(void*ctx,const char*name,int dir,unsigned size){
 (void)ctx;(void)size;if(dir&&n_names<100)snprintf(names[n_names++],100,"%s",name);
}
static int compare(const void*a,const void*b){return strcmp(a,b);}
static int FUN_0043d2a0(const char*pattern,char*a,char*b){
 (void)a;(void)b;n_names=0;memset(names,0,sizeof names);
 fs_list(pattern,add,NULL);qsort(names,n_names,sizeof names[0],compare);
 memcpy((void*)0x2080b130,names,sizeof names);return n_names;
}
static int crt_strstr(int text,int pattern){return (int)(uintptr_t)strstr((char*)(uintptr_t)text,(char*)(uintptr_t)pattern);}
'''
TEST = r'''
int main(int argc,char**argv){
 if(argc!=3)return 3;
 void*memory=VirtualAlloc((void*)0x20400000,0x500000,MEM_RESERVE|MEM_COMMIT,PAGE_READWRITE);
 if(memory!=(void*)0x20400000)return 3;
 snprintf((char*)0x204e40a0,32,"Themes/*.*");
 strcpy((char*)0x204c3c5c,"Championship");strcpy((char*)0x204c6c10,"Standard");
 strcpy((char*)0x204c4944,".");
 int result=FUN_004724c0(), expected=0,baseline=atoi(argv[2]);
 for(int i=0;i<n_names;i++)if(strcmp(names[i],"Championship")&&!strchr(names[i],'.')){
  if(baseline&&i==0)continue;
  CHECK(!strcmp((char*)0x2056e928+expected*50,names[i]));expected++;
 }
 CHECK(result==expected);CHECK(!strcmp((char*)0x20567328,"Standard"));
 CHECK(!strcmp(argv[1],"stock")||!strcmp(names[0],"All In One"));
 if(!strcmp(argv[1],"custom"))CHECK(result==(baseline?4:5));
 if(!strcmp(argv[1],"stock"))CHECK(result==4);
 printf("theme discovery %s %s: %d checks, %d failures, %d selectable packs\n",argv[1],baseline?"baseline":"fixed",checks,failures,result);
 VirtualFree(memory,0,MEM_RELEASE);return failures?1:0;
}
'''


def extract(text, name):
    match = re.search(r'^(?:static )?[^\n;]*\b' + name + r'\([^\n]*\) \{.*?^\}', text, re.M | re.S)
    if not match:
        raise ValueError(name + ' definition missing')
    return match[0] + '\n'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--gen', type=Path, required=True)
    parser.add_argument('--compiler', required=True)
    args = parser.parse_args()
    blocks = []
    for file in (args.gen / 'golf').glob('golf_*.c'):
        text = file.read_text(encoding='utf8')
        if '/* FUN_004724c0 @' in text:
            blocks.append(text.split('/* FUN_004724c0 @')[1].split('/* FUN_004725b0 @')[0].split('*/', 1)[1])
    if len(blocks) != 1:
        parser.error('expected exactly one supplied translated theme loader')
    old, new = json.loads((ROOT/'port/tools/translate/golf.frontend.json').read_text())['patches']['FUN_004724c0'][0]
    original = blocks[0]
    # This fixture tests discovery; persistence is exercised by theme_memory.py.
    original = original.replace('fe_theme_restore(local_4);', '')
    if original.count(new) == 1 and original.count(old) == 0:
        original = original.replace(new, old)
    if original.count(old) != 1:
        raise ValueError('theme loader patch anchor must occur exactly once')
    fs = (ROOT/'port/src/port/fs_native.c').read_text()
    listing = ''.join(extract(fs, name) for name in ('base_for', 'normalize', 'has_parent_part', 'fs_list'))
    out = ROOT/'build/theme-discovery'
    out.mkdir(parents=True, exist_ok=True)
    for baseline in (True, False):
        code = original if baseline else original.replace(old, new)
        # Relocate addresses in the private fixture so the Windows heap cannot collide.
        code = re.sub(r'0x[0-9a-fA-F]+', lambda m: hex(int(m[0],16)+0x20000000) if 0x400000<=int(m[0],16)<0x900000 else m[0], code)
        variant = 'baseline' if baseline else 'fixed'
        source, exe = out/(variant+'.c'), out/(variant+'.exe')
        extra = ''.join(f'#define {name} (*(undefined1*){address})\n' for name,address in
                        [('DAT_0080b130','0x2080b130'),('DAT_0080b194','0x2080b194')]
                        if '#define '+name+' ' not in code)
        source.write_text(PRELUDE+listing+HARNESS+extra+code+TEST, encoding='utf8')
        subprocess.run([args.compiler,'--target=i686-pc-windows-msvc','/nologo','/TC','/D_CRT_SECURE_NO_WARNINGS',str(source),'/Fe:'+str(exe),'/Fo:'+str(out/(variant+'.obj'))],check=True,cwd=out)
        for case in ('stock','custom'):
            with tempfile.TemporaryDirectory(prefix='theme-', dir=out) as temporary:
                themes = Path(temporary)/'Themes'
                for name in ('Championship','Firaxis','More Stories','Standard','The Sims') + (('All In One',) if case=='custom' else ()):
                    (themes/name).mkdir(parents=True)
                subprocess.run([str(exe),case,str(int(baseline))],check=True,cwd=temporary)
    print('PASS: first custom folder restored; all four stock packs preserved')


if __name__ == '__main__':
    main()

"""Exercise production theme persistence against discovered and removed packs."""
from pathlib import Path
import re
import subprocess

root=Path(__file__).resolve().parents[2]
out=root/'build/theme-memory';out.mkdir(parents=True,exist_ok=True)
src=(root/'port/src/port/frontend_game.c').read_text()
functions='\n'.join(re.search(r'^void '+n+r'\([^\n]*\) \{.*?^\}',src,re.M|re.S)[0] for n in ('fe_theme_restore','fe_theme_remember'))
fixture=r'''
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <strings.h>
#define THEME_NAME 0x567328
#define FE_THEMES 40
static const char *saved;
static char stored[100];
static const char *mods_get(const char *key){return saved;}
static int mods_option_set(const char *key,const char *value){snprintf(stored,sizeof stored,"%s",value);return 1;}
static void copy_str(char *dst,int cap,const char *src){snprintf(dst,cap,"%s",src);}
'''+functions+r'''
static int checks;
#define CHECK(v) do{checks++;if(!(v)){fprintf(stderr,"FAIL line %d: %s\n",__LINE__,#v);return 1;}}while(0)
int main(void){
 CHECK(VirtualAlloc((void*)0x560000,0x10000,MEM_COMMIT|MEM_RESERVE,PAGE_READWRITE));
 char *current=(char*)THEME_NAME,*table=(char*)0x56e928;
 strcpy(table,"Standard");strcpy(table+50,"Custom Club");strcpy(table+100,"Links");
 saved="Custom Club";strcpy(current,"Standard");fe_theme_restore(3);CHECK(!strcmp(current,saved));
 fe_theme_remember();CHECK(!strcmp(stored,"Custom Club"));
 saved="Missing Pack";strcpy(current,"Standard");fe_theme_restore(3);CHECK(!strcmp(current,"Standard"));
 saved="../Custom Club";fe_theme_restore(3);CHECK(!strcmp(current,"Standard"));
 saved="Links";fe_theme_restore(2);CHECK(!strcmp(current,"Standard"));
 fe_theme_restore(3);CHECK(!strcmp(current,"Links"));
 saved="custom club";fe_theme_restore(3);CHECK(!strcmp(current,"Custom Club"));
 saved=NULL;strcpy(current,"Standard");fe_theme_restore(3);CHECK(!strcmp(current,"Standard"));
 printf("PASS theme memory: %d production persistence checks\n",checks);return 0;
}
'''
(out/'fixture.c').write_text(fixture)
exe=out/'fixture.exe'
build=subprocess.run(['F:/dev/tools_ext/llvm/bin/clang-cl.exe','/nologo','/W3','/I'+str(root/'port/src/compat/msvc'),str(out/'fixture.c'),'/Fe:'+str(exe)],cwd=out,capture_output=True,text=True)
if build.returncode: raise RuntimeError(build.stdout+build.stderr)
r=subprocess.run([str(exe)],check=True,capture_output=True,text=True,creationflags=0x08000000)
print(r.stdout,end='')

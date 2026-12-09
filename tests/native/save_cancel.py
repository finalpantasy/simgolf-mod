"""Save cancellation keeps original input outcomes and submission validation."""
from pathlib import Path
import json,subprocess,sys
root=Path(__file__).resolve().parents[2]
out=root/'build/save-cancel-units';out.mkdir(parents=True,exist_ok=True)
compiler=sys.argv[1] if len(sys.argv)>1 else 'F:/dev/tools_ext/llvm/bin/clang-cl.exe'
d=json.loads((root/'port/tools/translate/golf.dialogs.json').read_text())
entries=d['patches']['FUN_0045b2c0'];native='\n'.join(pair[1] for pair in entries)
assert native.count('return (int)dlg_done(0x1b);')==2
save=json.loads((root/'port/tools/translate/golf.save_cancel.json').read_text())
old,new=save['patches']['FUN_00405b10'][0]
assert old.rstrip(';') in new and new.startswith('if (save_cancel_quiet(') and new.endswith('return 0;')
source=r'''#include <stdio.h>
#include <string.h>
#include "port/golf/save_cancel.h"
static int configured=1;
int mods_get_int(const char *key,int fallback){return strcmp(key,"fixes.save_cancel")?fallback:configured;}
int main(void){int n=0;
 for(int key=0;key<256;key++){n++;if(save_cancel_quiet(key)!=(key==27))return 1;}
#ifndef __EMSCRIPTEN__
 configured=0;for(int key=0;key<256;key++){n++;if(save_cancel_quiet(key))return 2;}
#endif
 printf("PASS save cancel: %d input-outcome controls\n",n);return 0;}
'''
for mode in ['native','browser']:
 c=out/(mode+'.c');c.write_text(source);exe=out/(mode+'.exe')
 command=[compiler,'/nologo','/I'+str(root/'port/src'),str(c),'/Fo:'+str(out/(mode+'.obj')),'/Fe:'+str(exe)]
 if mode=='browser':command+=['/D__EMSCRIPTEN__']
 subprocess.run(command,cwd=out,check=True,capture_output=True,text=True)
 r=subprocess.run([str(exe)],capture_output=True,text=True,check=True,creationflags=0x08000000);print(r.stdout,end='')
print('PASS both native cancel exits and caller-specific original validation binding')

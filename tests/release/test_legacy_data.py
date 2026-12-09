"""Exercise the shipped 0.1.16 updater source and new missing-data fallback."""
from pathlib import Path
import subprocess,sys,shutil
root=Path(__file__).resolve().parents[2];out=root/'build/legacy-data';out.mkdir(parents=True,exist_ok=True)
cc=sys.argv[1] if len(sys.argv)>1 else 'F:/dev/tools_ext/llvm/bin/clang-cl.exe'
source=out/'legacy.c';source.write_bytes(subprocess.check_output(['git','show','721674c:port/src/updater/sgupdate.c'],cwd=root))
exe=out/'legacy.exe'
r=subprocess.run([cc,'--target=i686-pc-windows-msvc','/nologo','/O2','/D_CRT_SECURE_NO_WARNINGS',str(source),'/Fo:'+str(out/'legacy.obj'),'/Fe:'+str(exe),'/link','/SUBSYSTEM:WINDOWS','/ENTRY:mainCRTStartup'],cwd=out,capture_output=True,text=True)
if r.returncode:raise RuntimeError(r.stdout+r.stderr)
import uuid
case=out/uuid.uuid4().hex[:8];app=case/'app';stage=app/'updates/stage-017/app';(stage/'data/tables/_release').mkdir(parents=True)
(app/'golf.exe').write_bytes(b'old controlled program');(app/'mods.ini').write_bytes(b'player settings')
(stage/'golf.exe').write_bytes(b'new controlled program')
names=['living_club.json','lighting-windows.csv','weather-air.csv','weather-atmosphere.csv','weather-climate.csv','weather-surfaces.csv']
for name in names:
 data=(root/'data'/name).read_bytes();(stage/'data'/name).write_bytes(data);(stage/'data/tables/_release'/name).write_bytes(data)
r=subprocess.run([str(exe),'--apply','--app',str(app),'--stage',str(stage)],capture_output=True,text=True,creationflags=0x08000000);assert r.returncode==0,r.stderr
for name in names:
 assert not (app/'data'/name).exists(),'negative control: legacy worker cannot install new root items'
 assert (app/'data/tables/_release'/name).read_bytes()==(root/'data'/name).read_bytes()
assert (app/'mods.ini').read_bytes()==b'player settings'
assert (app/'golf.exe').read_bytes()==b'new controlled program'
fixture=out/'paths.c';fixture.write_text(r'''#include <stdio.h>
#include <string.h>
#include <windows.h>
static int mode;
static DWORD attributes(const char *path){(void)path;if(mode==1)return FILE_ATTRIBUTE_NORMAL;SetLastError(mode==2?ERROR_ACCESS_DENIED:mode==3?ERROR_SHARING_VIOLATION:mode==4?ERROR_PATH_NOT_FOUND:ERROR_FILE_NOT_FOUND);return INVALID_FILE_ATTRIBUTES;}
#define GetFileAttributesA attributes
#include "port/release_data.h"
int main(void){char path[512];int checks=0;
 for(mode=0;mode<=4;mode++){release_data_path(path,sizeof path,"app/data","living_club.json");checks++;
 if(strcmp(path,(mode==0||mode==4)?"app/data/tables/_release/living_club.json":"app/data/living_club.json"))return 1;}
 printf("PASS %d primary/fallback/custom/access-failure path controls\n",checks);return 0;}
''')
exe=out/'paths.exe';r=subprocess.run([cc,'/nologo','/I'+str(root/'port/src'),str(fixture),'/Fo:'+str(out/'paths.obj'),'/Fe:'+str(exe)],cwd=out,capture_output=True,text=True)
if r.returncode:raise RuntimeError(r.stdout+r.stderr)
r=subprocess.run([str(exe)],capture_output=True,text=True,check=True,creationflags=0x08000000);print(r.stdout,end='')
print('PASS 0.1.16 worker: six byte-identical data files, missing-primary sensitivity and protected settings')

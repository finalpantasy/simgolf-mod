"""Exercise actual index overlay and incomplete-pack fallback without a game window."""
from pathlib import Path
import subprocess,sys
R=Path(__file__).resolve().parents[2]
out=R/'build/clubhouse-art-units';out.mkdir(parents=True,exist_ok=True)
fixture=out/'fixture';pack=fixture/'ui/clubhouse';pack.mkdir(parents=True,exist_ok=True)
folders=['clubL1','clubL1_ANIM','clubL1_ANIMShadow','clubL1_base']
rows=[]
for slot,folder in enumerate(folders):
    row=f'Flics/Bldgs/Park/{folder}.flc\t'+('shadow' if slot==2 else 'sprite')+'\tbuildings\t1024\t1024\t112\t112\t4\t'+str(15 if slot in (1,2) else 1)+'\t15'
    rows.append(row)
    for view in range(4):
        for frame in range(15 if slot in (1,2) else 1):
            for suffix in ['.png','.idx.png']:
                p=pack/f'Flics/Bldgs/Park/{folder}/v{view}_f{frame:02}{suffix}'
                p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(b'file-presence fixture')
(pack/'index.tsv').write_text('\n'.join(rows)+'\n')
base=fixture/'base';base.mkdir(exist_ok=True)
(base/'index.tsv').write_text('Flics/Animals/Other.flc\tsprite\tanimals\t800\t600\t0\t0\t1\t1\t15\nFlics/Bldgs/Park/clubL1.flc\tsprite\tbuildings\t708\t528\t153\t165\t4\t1\t15\nFlics/Bldgs/Park/clubL1Shadow.flc\tshadow\tbuildings\t708\t528\t153\t165\t4\t1\t15\n')
s=(R/'port/src/port/hd_art.c').read_text();start=s.index('enum { K_SPRITE');end=s.index('// ------------------------------------------------------------------ jgld access',start)
cohort_start=s.index('static int clubhouse_frame_ready(')
cohort=s[cohort_start:s.index('\n}',cohort_start)+2]
cohort_types=r'''
typedef struct {int file,view,hidden,shadow_file;} Entry;
typedef struct {Entry *e;int n;} List;
static unsigned resident=~0u;
static void *tex_of(const Entry *e,int shadow){return resident&(1u<<(e->file*2+shadow))?(void *)1:NULL;}
'''
code='''#define _CRT_SECURE_NO_WARNINGS
#include <windows.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
static char g_dir[MAX_PATH], exe_dir[MAX_PATH];
static int g_cache_mb=1024;
static const char *enabled;
static const char *mods_get(const char *key){return strcmp(key,"art.clubhouse")?NULL:enabled;}
static const char *host_exe_dir(void){return exe_dir;}
static int cat_of(const char *name){return !strcmp(name,"buildings")?2:0;}
'''+s[start:end]+cohort_types+cohort+r'''
static int checks;
#define CHECK(v) do{checks++;if(!(v)){fprintf(stderr,"FAIL line%d: %s\n",__LINE__,#v);return 1;}}while(0)
static void reset(void){for(int i=0;i<g_nfiles;i++){free(g_files[i].src);free(g_files[i].norm);free(g_files[i].out);}free(g_files);free(g_fhash);g_files=NULL;g_fhash=NULL;g_nfiles=0;g_fhash_n=0;}
int main(int argc,char **argv){
 if(argc!=2)return 2;snprintf(exe_dir,sizeof exe_dir,"%s",argv[1]);snprintf(g_dir,sizeof g_dir,"%s/base",argv[1]);
 CHECK(load_index()==6);CHECK(texture_budget_mb()==256);g_cache_mb=64;CHECK(texture_budget_mb()==64);g_cache_mb=1024;int main=find_file("Flics/Bldgs/Park/clubL1.flc",NULL);CHECK(main>=0);CHECK(g_files[main].clubhouse==1);CHECK(g_files[main].w4==1024);
 int other=find_file("Flics/Animals/Other.flc",NULL);CHECK(other>=0);CHECK(g_files[other].clubhouse==0);CHECK(g_files[other].w4==800);
 CHECK(g_files[main].shadow>=0);CHECK(g_files[g_files[main].shadow].clubhouse==0);
 int anim=find_file("Flics/Bldgs/Park/clubL1_ANIM.flc",NULL),base_file=find_file("Flics/Bldgs/Park/clubL1_base.flc",NULL);
 CHECK(anim>=0&&base_file>=0);
 Entry entries[3]={{main,0,0,g_files[main].shadow},{base_file,0,0,-1},{anim,0,0,g_files[anim].shadow}};
 List list={entries,3};CHECK(clubhouse_frame_ready(&list,0));
 resident&=~(1u<<(main*2));CHECK(!clubhouse_frame_ready(&list,0));resident=~0u;
 resident&=~(1u<<(anim*2));CHECK(!clubhouse_frame_ready(&list,0));resident=~0u;
 resident&=~(1u<<(anim*2+1));CHECK(!clubhouse_frame_ready(&list,0));resident=~0u;
 list.n=2;CHECK(!clubhouse_frame_ready(&list,0));list.n=3;
 entries[2].hidden=1;CHECK(!clubhouse_frame_ready(&list,0));entries[2].hidden=0;
 entries[2].view=1;CHECK(!clubhouse_frame_ready(&list,0));entries[2].view=0;
 CHECK(clubhouse_frame_ready(&list,0));
 reset();enabled="0";CHECK(load_index()==3);CHECK(texture_budget_mb()==1024);main=find_file("Flics/Bldgs/Park/clubL1.flc",NULL);CHECK(g_files[main].clubhouse==0);CHECK(g_files[main].w4==708);
 reset();enabled="1";char frame[MAX_PATH+128],moved[MAX_PATH+128];snprintf(frame,sizeof frame,"%s/ui/clubhouse/Flics/Bldgs/Park/clubL1_ANIM/v3_f14.idx.png",argv[1]);snprintf(moved,sizeof moved,"%s.hold",frame);
 CHECK(MoveFileA(frame,moved));CHECK(load_index()==3);main=find_file("Flics/Bldgs/Park/clubL1.flc",NULL);CHECK(!g_files[main].clubhouse);CHECK(MoveFileA(moved,frame));reset();
 char index[MAX_PATH+128],backup[MAX_PATH+128];snprintf(index,sizeof index,"%s/ui/clubhouse/index.tsv",argv[1]);snprintf(backup,sizeof backup,"%s.hold",index);CHECK(MoveFileA(index,backup));
 FILE *f=fopen(index,"w");CHECK(f);fputs("Flics/Bldgs/Park/clubL1.flc\tsprite\tbuildings\t1024\t1024\t112\t112\t4\t1\t15\n",f);fclose(f);
 CHECK(load_index()==3);main=find_file("Flics/Bldgs/Park/clubL1.flc",NULL);CHECK(!g_files[main].clubhouse);reset();CHECK(DeleteFileA(index));CHECK(MoveFileA(backup,index));
 snprintf(g_dir,sizeof g_dir,"%s/no-hd-pack",argv[1]);CHECK(load_index()==4);main=find_file("Flics/Bldgs/Park/clubL1.flc",NULL);CHECK(g_files[main].clubhouse);CHECK(find_file("Flics/Animals/Other.flc",NULL)<0);
 CHECK(clubhouse_slot("flics/bldgs/park/clubl1shadow.flc")==-1);CHECK(clubhouse_slot("../flics/bldgs/park/clubl1.flc")==-1);
 reset();printf("PASS clubhouse overlay: %d production index/cohort checks\n",checks);return 0;
}
'''
p=out/'test.c';p.write_text(code)
compiler=sys.argv[1] if len(sys.argv)>1 else 'F:/dev/tools_ext/llvm/bin/clang-cl.exe'
exe=out/'test.exe'
subprocess.run([compiler,'/nologo','/W3','/TC',str(p),'/Fo:'+str(out/'test.obj'),'/Fe:'+str(exe)],check=True,cwd=out)
r=subprocess.run([str(exe),str(fixture)],capture_output=True,text=True,creationflags=0x08000000)
print(r.stdout,end='');print(r.stderr,end='');sys.exit(r.returncode)

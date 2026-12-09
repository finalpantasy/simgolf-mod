"""Compare production composer with owner-supplied original x86, never ship bytes.

Requires cached mapped v1.02 image. Calls are isolated with mock graphics methods;
the original routine itself executes unchanged except its gender query is stubbed.
"""
import hashlib, os, pathlib, subprocess, sys, time
root = pathlib.Path(__file__).resolve().parents[2]
out = root / 'build/clothing/oracle'
out.mkdir(parents=True, exist_ok=True)
image = pathlib.Path(os.environ.get('SIMGOLF_ORIGINAL_IMAGE', root / 'build/ghidra_work/port/image.bin'))
if not image.is_file():
    print('NOT_RUN original palette comparator: cached mapped image missing')
    sys.exit(3)
source = (root/'port/src/port/golf/clothing_palette.c').read_text()
source = '\n'.join(line for line in source.splitlines() if not line.startswith('#include'))
skin_source = (root/'port/src/port/golf/overrides.c').read_text()
skin_source = skin_source[skin_source.index('int head_default_skin('):skin_source.index('// @override FUN_004ae020')]
code = r'''
#include <windows.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include "port/runtime.h"
#include "port/golf/re_bounds.h"
#include "port/roster.h"
// First compare the original bank to unchanged x86, then relocate live
// records and leave different stale bytes at their old addresses.
static int relocate;
static uint8_t live_people[129*560],live_members[129*44],live_pros[120*56];
unsigned roster_address(unsigned a) {
 if(relocate && a>=0x4d6088 && a<0x4e1848)return (unsigned)live_people+a-0x4d6088;
 if(relocate && a>=0x5849e0 && a<0x585850)return (unsigned)live_members+a-0x5849e0;
 if(relocate && a>=0x58dd50 && a<0x58f330)return (unsigned)live_pros+a-0x58dd50;
 return a;
}
int roster_profile_valid(int profile) {return profile>=0 && profile<(relocate?129:ROSTER_FIRST);}
static int sex, enabled=1, headfix=1;
int mods_get_int(const char *key,int fallback) { (void)fallback; return strstr(key,"female_heads")?headfix:enabled; }
int female_heads_fix_on(void) {return headfix;}
int fix_re_bounds_on(void) {return 1;}
int FUN_0046c940(int slot) {(void)slot;return sex;}
int head_default_skin(int,int);
'''+source+'\n'+skin_source+r'''
typedef struct {uint32_t vt; int id;} Pal;
static Pal pals[513];
static uint32_t vt[6], wrapper_vt[1];
static uint8_t output[768];
static int trace[64][4], ntrace;
static void logcall(int op,int id,int first,int count) {
  if(ntrace>=64 || first<0 || count<0 || first+count>256) ExitProcess(70);
  trace[ntrace][0]=op;trace[ntrace][1]=id;trace[ntrace][2]=first;trace[ntrace++][3]=count;
}
static uint32_t get_core(Pal *p,uint8_t *dst,int first,int count) {
  logcall(0,p->id,first,count);
  for(int i=0;i<count*3;i++) dst[i]=(uint8_t)(p->id*17+(first*3+i)*7);
  return 0;
}
static uint32_t set_core(Pal *p,uint8_t *src,int first,int count) {
  logcall(1,p->id,first,count);memcpy(output+first*3,src,count*3);return 0;
}
static uint32_t __thiscall orig_get(Pal *p,uint8_t *dst,int first,int count){return get_core(p,dst,first,count);}
static uint32_t __thiscall orig_set(Pal *p,uint8_t *src,int first,int count){return set_core(p,src,first,count);}
static void __thiscall orig_init(void *p){(void)p;CP32(0x81ca14)=(uint32_t)&pals[512];}
static uint32_t dispatch_get(ICALL_PARAMS) {return get_core((Pal*)a0,(uint8_t*)a1,a2,a3);}
static uint32_t dispatch_set(ICALL_PARAMS) {return set_core((Pal*)a0,(uint8_t*)a1,a2,a3);}
static uint32_t dispatch_init(ICALL_PARAMS) {orig_init((void*)a0);return 0;}
IcallFn icall_lookup(uint32_t addr) {
  if(addr==(uint32_t)orig_get)return dispatch_get;
  if(addr==(uint32_t)orig_set)return dispatch_set;
  if(addr==(uint32_t)orig_init)return dispatch_init;
  ExitProcess(71);return 0;
}
static void setup(int slot,int profile,int flags,int edited,int pro,int color,int tail,int lazy) {
  memset((void*)0x4d6088,0,0x230*84);memset((void*)0x5794b8,0,0x100*0x200);
  uint8_t *p=(void*)(0x4d6088+profile*0x230),*g=(void*)(0x5794b8+slot*0x100);
  *(int16_t*)(g+0xb6)=(int16_t)profile;g[0x19]=(uint8_t)flags;g[0x18]=pro?0x20:0;
  p[0x22]=2;p[0x23]=0x30+color;p[0x24]=color;p[0x25]=(color+3)%10;
  p[0x26]=color%5;p[0x27]=color%4;p[0x28]=(color+1)%5;*(uint32_t*)(p+0x2c)=edited;
  uint8_t *r=(void*)0x58dd70;r[1]=2;r[2]=color;r[3]=color;r[4]=(color+3)%10;
  for(int h=0;h<40;h++){CP8(0x4d55e8+h*0x44)=h%4;CP8(0x4d55eb+h*0x44)=h%5;}
  CP8(0x5849e2+profile*0x2c)=tail;
  if(slot>=156){uint8_t *c=(void*)(0x55d759+(slot-156)*0x25);c[0]=2;c[1]=color%5;c[2]=color;c[3]=(color+3)%10;}
  for(int i=0;i<512;i++){pals[i].vt=(uint32_t)vt;pals[i].id=i;CP32(0x81ca6c+i*0x58)=(uint32_t)&pals[i];}
  pals[512].vt=(uint32_t)vt;pals[512].id=-1;
  CP32(0x81ca10)=(uint32_t)wrapper_vt;CP32(0x81ca14)=lazy?0:(uint32_t)&pals[512];
  memset(output,0xaa,sizeof(output));ntrace=0;
}
int main(int argc,char **argv) {
  if(argc!=3)return 2;
  void *mapped=VirtualAlloc((void*)0x400000,0x500000,MEM_RESERVE|MEM_COMMIT,PAGE_EXECUTE_READWRITE);
  if(!mapped)mapped=VirtualAlloc((void*)0x400000,0x500000,MEM_COMMIT,PAGE_EXECUTE_READWRITE);
  if(!mapped){
    if(GetEnvironmentVariableA("PALETTE_ORACLE_RESERVED",NULL,0))return 3;
    SetEnvironmentVariableA("PALETTE_ORACLE_RESERVED","1");
    STARTUPINFOA si={sizeof(si)};PROCESS_INFORMATION pi;char command[2048];
    strcpy(command,GetCommandLineA());
    if(!CreateProcessA(NULL,command,NULL,NULL,TRUE,CREATE_SUSPENDED|CREATE_NO_WINDOW,NULL,NULL,&si,&pi))return 5;
    if(!VirtualAllocEx(pi.hProcess,(void*)0x400000,0x500000,MEM_RESERVE,PAGE_EXECUTE_READWRITE)){
      TerminateProcess(pi.hProcess,6);return 6;
    }
    ResumeThread(pi.hThread);WaitForSingleObject(pi.hProcess,30000);DWORD result;
    if(!GetExitCodeProcess(pi.hProcess,&result)||result==STILL_ACTIVE){TerminateProcess(pi.hProcess,7);result=7;}
    CloseHandle(pi.hThread);CloseHandle(pi.hProcess);return (int)result;
  }
  FILE *f=fopen(argv[1],"rb");if(!f)return 4;fread((void*)0x400000,1,0x500000,f);fclose(f);
  // Leave original palette machine code untouched. Stub the external gender query.
  *(uint8_t*)0x46c940=0xe9;CP32(0x46c941)=(uint32_t)FUN_0046c940-0x46c945;
  vt[4]=(uint32_t)orig_get;vt[5]=(uint32_t)orig_set;wrapper_vt[0]=(uint32_t)orig_init;
  int cases=0;
  for(sex=0;sex<=1;sex++) for(int edited=0;edited<=1;edited++) for(int pro=0;pro<=1;pro++)
  for(int color=0;color<10;color++)for(int flags=0;flags<8;flags++)for(int tail=0;tail<=4;tail+=4){
    int slot=cases%2?153:7,profile=1+cases%75,lazy=cases%3==0;
    setup(slot,profile,flags,edited,pro,color,tail,lazy);
    ((uint32_t(__cdecl*)(int))0x462020)(slot);
    uint8_t expected[768],record[560];int expected_trace[64][4],count=ntrace;
    memcpy(expected,output,768);memcpy(record,(void*)(0x4d6088+profile*560),560);memcpy(expected_trace,trace,sizeof(trace));
    setup(slot,profile,flags,edited,pro,color,tail,lazy);compose_golfer_palette(slot);
    if(count!=ntrace || memcmp(trace,expected_trace,count*sizeof(trace[0])) ||
       memcmp(output,expected,107*3) || memcmp(output+144*3,expected+144*3,28*3) ||
       memcmp(record,(void*)(0x4d6088+profile*560),560)){
      printf("FAIL case%d sex%d edited%d pro%d color%d flags%d tail%d trace%d/%d\n",cases,sex,edited,pro,color,flags,tail,count,ntrace);return 10;
    }
    cases++;
  }
  sex=1;
  for(int slot=156;slot<180;slot++)for(int color=0;color<10;color++){
    setup(slot,3,0,0,0,color,0,0);((uint32_t(__cdecl*)(int))0x462020)(slot);
    uint8_t expected[768];int expected_trace[64][4],count=ntrace;memcpy(expected,output,768);memcpy(expected_trace,trace,sizeof(trace));
    setup(slot,3,0,0,0,color,0,0);compose_golfer_palette(slot);
    if(count!=ntrace||memcmp(trace,expected_trace,count*sizeof(trace[0]))||memcmp(output,expected,321))return 11;
    cases++;
  }
  int relocated_cases=0;
  for(sex=0;sex<=1;sex++)for(int pro=0;pro<=1;pro++)for(int profile=0;profile<129;profile++){
    setup(7,5,0,1,pro,3,4,0);((uint32_t(__cdecl*)(int))0x462020)(7);
    uint8_t expected[768],old_record[560];int expected_trace[64][4],count=ntrace;
    memcpy(expected,output,768);memcpy(expected_trace,trace,sizeof trace);
    setup(7,5,0,1,pro,3,4,0);
    memcpy(live_people+profile*560,(void*)(0x4d6088+5*560),560);
    memcpy(live_members+profile*44,(void*)(0x5849e0+5*44),44);
    memcpy(live_pros,(void*)0x58dd50,100*56);
    memset((void*)0x4d6088,0x5a,84*560);memcpy(old_record,(void*)(0x4d6088+5*560),560);
    *(int16_t*)(0x57956e+7*256)=(int16_t)profile;relocate=1;
    compose_golfer_palette(7);relocate=0;
    if(count!=ntrace || memcmp(trace,expected_trace,count*sizeof(trace[0])) ||
       memcmp(output,expected,321) || memcmp(output+432,expected+432,84) ||
       memcmp(old_record,(void*)(0x4d6088+5*560),560)){
      printf("FAIL relocated profile%d sex%d pro%d\n",profile,sex,pro);return 18;
    }
    relocated_cases++;
  }
  printf("PASS %d relocated live-profile palette cases, including added profiles and pros; stale original records preserved\n",relocated_cases);
  // Production v1.03 protection and corrupt-record guards, outside the v1.02 oracle.
  for(sex=0;sex<=1;sex++)for(int head=19;head<=72;head++){
    setup(7,5,0,0,0,0,0,0);CP8(0x4d6088+5*560+0x22)=head;
    compose_golfer_palette(7);if(CP8(0x4d6088+5*560+0x27)!=1)return 12;cases++;
  }
  setup(7,5,0,1,0,0,0,0);*(int16_t*)(0x57956e+7*256)=84;
  compose_golfer_palette(7);if(ntrace)return 13;
  if(compose_golfer_palette(-1)||compose_golfer_palette(512))return 14;
  enabled=0;if(fix_clothing_palette_on())return 15;enabled=1;if(!fix_clothing_palette_on())return 16;
  printf("PASS %d original-x86 palette cases (call arguments, sprite RGB and record writes); 108 protected custom heads; invalid profile/slots and live switch\n",cases-108);
  FILE *receipt=fopen(argv[2],"w");if(!receipt)return 17;
  fprintf(receipt,"PASS %d original-x86 palette cases (call arguments, sprite RGB and record writes); %d relocated live-profile cases; 108 protected custom heads; invalid profile/slots and live switch\n",cases-108,relocated_cases);fclose(receipt);
  return 0;
}
'''
p=out/'oracle.c';p.write_text(code)
compiler=sys.argv[1] if len(sys.argv)>1 else 'F:/dev/tools_ext/llvm/bin/clang-cl.exe'
exe=out/'oracle.exe'
subprocess.run([compiler,'/nologo','/W0','/TC','/clang:-m32','/I'+str(root/'port/src'),str(p),'/Fo:'+str(out/'oracle.obj'),'/Fe:'+str(exe),'/link','/BASE:0x11000000','/DYNAMICBASE:NO'],cwd=out,check=True)
receipt=out/f'result-{time.time_ns()}.txt'
r=subprocess.run([str(exe),str(image),str(receipt)],cwd=out,capture_output=True,text=True,creationflags=0x08000000|0x4000)
print(r.stdout,end='');print(r.stderr,end='')
print('Comparator exit',r.returncode)
if r.returncode==0:
    print(receipt.read_text(),end='')
print('Mapped original SHA256',hashlib.sha256(image.read_bytes()).hexdigest())
sys.exit(r.returncode)

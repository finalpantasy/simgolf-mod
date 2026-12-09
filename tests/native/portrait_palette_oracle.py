"""Compare the defined body palette against cached original x86 instructions.
Only the fixture's palette-object methods and gender accessor are substituted.
Game bytes and generated fixture executables remain in ignored build storage.
"""
from pathlib import Path
import hashlib, json, subprocess, sys
from capstone import Cs, CS_ARCH_X86, CS_MODE_32

root=Path(__file__).resolve().parents[2]
image=root/'build/portrait-gen/images/golf.bin'
if not image.exists():
    print('NOT_RUN: owned cached module image missing')
    raise SystemExit(3)
negative='--negative' in sys.argv
out=root/('build/portrait-palette-oracle-negative' if negative else 'build/portrait-palette-oracle')
out.mkdir(parents=True,exist_ok=True)
raw=image.read_bytes()
start,end=0x462020,0x4627c6
md=Cs(CS_ARCH_X86,CS_MODE_32);md.detail=True
reloc=[]
for ins in md.disasm(raw[start-0x400000:end-0x400000],start):
    if ins.disp_size==4 and 0x400000<=ins.disp<0x900000:
        reloc.append(f'*(uint32_t*)(code+{ins.address-start+ins.disp_offset})=(uint32_t)(uintptr_t)AT(0x{ins.disp:x});')
    if ins.imm_size==4:
        if ins.mnemonic=='call':
            assert ins.operands[0].imm==0x46c940
            off=ins.address-start+ins.imm_offset
            reloc.append(f'*(int32_t*)(code+{off})=(int32_t)((uintptr_t)gender-(uintptr_t)(code+{ins.address-start+ins.size}));')
        elif ins.mnemonic not in ('jmp','je','jne','jl','jge') and 0x400000<=ins.operands[-1].imm<0x900000:
            reloc.append(f'*(uint32_t*)(code+{ins.address-start+ins.imm_offset})=(uint32_t)(uintptr_t)AT(0x{ins.operands[-1].imm:x});')
mix=(root/'port/src/port/ui/ui_portrait_palette.c').read_text()
if negative:
    old='pants + 20 * 3'
    assert old in mix
    mix=mix.replace(old,'shirt + 20 * 3',1)
(out/'mix.c').write_text(mix)
c=r'''
#include <windows.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include "port/ui/ui_portrait_palette.h"
static unsigned char *memory,*code;
#define AT(a) (memory+((a)-0x400000))
typedef struct {void **vt;unsigned char rgb[768];} Pal;
static Pal p[190]; static void *vt[9];
static int __thiscall get(Pal*self,unsigned char*out,int first,int count) {
  if(first<0||count<0||first+count>256) ExitProcess(7);
  memcpy(out,self->rgb+3*first,count*3);return 0;
}
static int __thiscall set(Pal*self,const unsigned char*src,int first,int count) {
  if(first<0||count<0||first+count>256) ExitProcess(8);
  memcpy(self->rgb+3*first,src,count*3);return 0;
}
static int __cdecl gender(int slot) {
  int rec=*(short*)AT(0x57956e+slot*256);
  return !(AT(0x4d6088+rec*0x230)[0x21]&128);
}
static uint32_t rng=1987;
static unsigned next(void){rng=rng*1664525u+1013904223u;return rng;}
int main(int argc,char**argv) {
  if(argc!=2)return 3;
  memory=VirtualAlloc(NULL,0x500000,MEM_RESERVE|MEM_COMMIT,PAGE_READWRITE);
  code=VirtualAlloc(NULL,0x1000,MEM_RESERVE|MEM_COMMIT,PAGE_EXECUTE_READWRITE);
  FILE*f=fopen(argv[1],"rb");if(!memory||!code||!f)return 3;
  fread(memory,1,0x445000,f);fseek(f,0x62020,SEEK_SET);fread(code,1,0x7a6,f);fclose(f);
  RELOC
  vt[4]=(void*)get;vt[5]=(void*)set;
  for(int i=0;i<190;i++){
    p[i].vt=vt;
    for(int k=0;k<768;k++)p[i].rgb[k]=(unsigned char)(i*17+k*11+(k/3)*(i+1));
    *(void**)AT(0x81ca14+i*88)=&p[i];
  }
  int slots[]={0,1,75,151,152,153,155};
  int checks=0,failures=0;
  for(int k=0;k<10000;k++){
    int slot=slots[k%7],rec=k%84;unsigned char*r=AT(0x4d6088+rec*560);
    memset(r,0,560);
    // Use high RNG bits: low LCG bits repeat at this fixed number of draws.
    r[0x21]=(k&1)?128:0;r[0x22]=(unsigned char)((next()>>16)%19);
    r[0x23]=(unsigned char)((next()>>16)%10);r[0x24]=(unsigned char)((next()>>16)%10);
    r[0x25]=(unsigned char)((next()>>16)%10);r[0x26]=(unsigned char)((next()>>16)%5);
    r[0x27]=(unsigned char)((next()>>16)%4);r[0x28]=(unsigned char)((next()>>16)%5);
    *(uint32_t*)(r+0x2c)=(k%3)?128:0;
    *(short*)AT(0x57956e+slot*256)=(short)rec;
    *AT(0x5794d1+slot*256)=(unsigned char)(k%8);
    int pro=(k%11)==0;*AT(0x5794d0+slot*256)=pro?32:0;
    *AT(0x579573+slot*256)=0;
    *AT(0x58dd71)=(unsigned char)(k%4);*AT(0x58dd72)=(unsigned char)(k%10);
    *AT(0x58dd73)=(unsigned char)((k*3)%10);*AT(0x58dd74)=(unsigned char)((k*7)%10);
    memset(p[0].rgb,91,768);
    ((int(__cdecl*)(int))code)(slot);
    int male=pro?1:gender(slot),bank=male?0:139;
    unsigned char actual[360];
    ui_portrait_palette(actual,male,p[bank+1].rgb,p[bank+r[0x24]+1].rgb,
      p[bank+r[0x25]+1].rgb,p[bank+r[0x27]+1].rgb,p[bank+(r[0x23]&15)+1].rgb,
      p[bank+r[0x28]+1].rgb,p[bank+r[0x26]+1].rgb);
    checks++;
    if(memcmp(actual,p[0].rgb,360)){
      if(failures++<5) {
        int j=0;while(j<360&&actual[j]==p[0].rgb[j])j++;
        printf("FAIL case%d slot%d male%d byte%d candidate%d original%d selections%d,%d,%d,%d,%d,%d\n",k,slot,male,j,actual[j],p[0].rgb[j],r[36],r[37],r[39],r[35]&15,r[40],r[38]);
      }
    }
  }
  printf("original palette oracle: %d cases, %d failures (indices0..119)\n",checks,failures);
  return failures?1:0;
}
'''
fixture=out/'oracle.c';fixture.write_text(c.replace('RELOC','\n'.join(reloc)))
exe=out/'oracle.exe'
cmd=['F:/dev/tools_ext/llvm/bin/clang-cl.exe','--target=i686-pc-windows-msvc','/nologo','/Od',
     '/I'+str(root/'port/src'),str(fixture),str(out/'mix.c'),'/Fe:'+str(exe),'/Fo:'+str(out)+'/',
     '/link','/BASE:0x20000000','/DYNAMICBASE:NO']
build=subprocess.run(cmd,capture_output=True,text=True)
(out/'compile.txt').write_text(build.stdout+build.stderr)
if build.returncode:
    print((build.stdout+build.stderr)[-2500:]);raise SystemExit(build.returncode)
run=subprocess.run([str(exe),str(image)],capture_output=True,text=True)
(out/'result.txt').write_text(run.stdout+run.stderr)
receipt={'source_image_sha256':hashlib.sha256(raw).hexdigest(),'original_range':hex(start)+'..'+hex(end),
         'production_mix_sha256':hashlib.sha256((root/'port/src/port/ui/ui_portrait_palette.c').read_bytes()).hexdigest(),
         'negative':negative,'exit':run.returncode,'result':run.stdout,
         'scope':'Defined body indices0..119 only; synthetic palette banks. Not runtime appearance or full original palette.'}
(out/'receipt.json').write_text(json.dumps(receipt,indent=2))
print(run.stdout,run.stderr)
if negative:
    assert run.returncode==1 and 'FAIL case' in run.stdout,'Production mutation was not rejected'
    print('PASS deliberate pants-from-shirt mutation rejected')
else:
    raise SystemExit(run.returncode)


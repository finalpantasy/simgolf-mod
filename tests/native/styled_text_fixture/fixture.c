#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "golf_protos.h"
#include "port/runtime.h"
int FUN_004767a0(void *, char *, int, int, uint);
static unsigned char *page;
static size_t page_size;
static int fail_alloc, bad, draws, widths;
static int format=8;
static char rendered[4096];
static size_t rendered_n;
nu crt_malloc(nu n) {
  if(fail_alloc) return 0;
  if(n>page_size) {bad++;return 0;}
  page=VirtualAlloc(NULL,page_size*2,MEM_RESERVE|MEM_COMMIT,PAGE_READWRITE);
  DWORD old; VirtualProtect(page+page_size,page_size,PAGE_NOACCESS,&old);
  return (nu)(uintptr_t)(page+page_size-n);
}
void crt_free_(nu p) { (void)p;VirtualFree(page,0,MEM_RELEASE);page=NULL; }
uint32_t FUN_00483930(void *font,char *text,int n) {
  (void)font; widths++;
  size_t len=strlen(text); // actual game's contract: its unconditional C-string scan
  if(n>=0 && len>(size_t)n) {bad++;printf("unterminated explicit span %d (strlen %zu)\n",n,len);}
  return n<0?(uint32_t)n:(uint32_t)(len<(size_t)n?len:(size_t)n);
}
static uint32_t nop(ICALL_PARAMS) { return 0; }
static uint32_t fmt(ICALL_PARAMS) { return (uint32_t)(uintptr_t)&format; }
static uint32_t draw(ICALL_PARAMS) {
  const char *text=(const char *)(uintptr_t)a3; int n=(int)a4;
  draws++;
  if(n<0 || rendered_n+(size_t)n>=sizeof rendered) {bad++;return 0;}
  memcpy(rendered+rendered_n,text,(size_t)n);rendered_n+=(size_t)n;
  return 0;
}
IcallFn icall_lookup(uint32_t addr) { return addr==0xe4?fmt:addr==0xb8?draw:nop; }
static int run(void) {
  uint32_t vtable[80],surface[1],font[12]={0},style[48]={0};
  for(int i=0;i<80;i++)vtable[i]=(uint32_t)i*4;
  surface[0]=(uint32_t)(uintptr_t)vtable;
  style[1]=(uint32_t)(uintptr_t)surface;style[0x5c/4]=(uint32_t)(uintptr_t)font;
  style[0x7c/4]=UINT32_MAX;
  SYSTEM_INFO info;GetSystemInfo(&info);page_size=info.dwPageSize;
  const int lens[]={1,3,255,256,257,600};
  char text[601];memset(text,'A',600);text[600]=0;
  for(unsigned j=0;j<sizeof lens/sizeof *lens;j++) {
    int n=lens[j];bad=draws=widths=0;rendered_n=0;
    int result=FUN_004767a0(style,text,7,0,(uint)n);
    if(result!=7+n || bad || draws!=1 || widths!=2 || rendered_n!=(size_t)(n>256?256:n))return 1;
    printf("PASS explicit %d-byte span, terminated copied text and 256-byte segment limit\n",n);
  }
  bad=draws=widths=0;rendered_n=0;
  char tabs[]="A_B\tC\t";
  if(FUN_004767a0(style,tabs,7,0,6)!=13 || bad || draws!=3 || widths!=4 || rendered_n!=4 || memcmp(rendered,"A BC",4)) return 2;
  puts("PASS underscores, tabs and empty final segment");
  fail_alloc=1;bad=draws=widths=0;rendered_n=0;
  char fallback[]="Alpha";
  if(FUN_004767a0(style,fallback,7,0,5)!=12 || bad || rendered_n!=5)return 3;
  puts("PASS failed allocation keeps valid original text");
  bad=draws=widths=0;rendered_n=0;
  if(FUN_004767a0(style,NULL,7,0,0)!=7 || FUN_004767a0(style,NULL,7,0,UINT32_MAX)!=7 || draws || widths)return 4;
  puts("PASS zero and invalid length make no string access");
  return 0;
}
int main(int argc,char **argv) {
  SetErrorMode(SEM_FAILCRITICALERRORS|SEM_NOGPFAULTERRORBOX);
  int control=argc>1 && !strcmp(argv[1],"--expect-fault"),fault=0,r=0;
  __try { r=run(); } __except(EXCEPTION_EXECUTE_HANDLER) {fault=1;}
  if(control) {printf("legacy control: fault=%d\n",fault);return fault?0:5;}
  if(fault){puts("FAIL string read crossed the allocation guard page");return 6;}
  return r;
}

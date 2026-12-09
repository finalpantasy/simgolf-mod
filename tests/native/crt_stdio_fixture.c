// Execute the actual stream shim. SEH contains the baseline null-pointer fault.
#include <errno.h>
#include <fcntl.h>
#include <io.h>
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <windows.h>
typedef uint32_t nu;
#define P(x) ((void *)(uintptr_t)(x))
#define S(x) ((char *)(uintptr_t)(x))
#define U(x) ((nu)(uintptr_t)(x))
#define PORT_LOG(...) ((void)0)
static int allocation_fault, close_fault, opens, live, notifications;
static int checks, failures;
static int fs_resolve(const char *s,char *out,int n,int write) {
  (void)write; return snprintf(out,n,"%s",s)>0;
}
static void fs_written(const char *s) { (void)s; notifications++; }
static void *test_calloc(size_t n,size_t size) {
  if(allocation_fault==1){errno=ENOMEM;return NULL;}
  return calloc(n,size);
}
static char *test_strdup(const char *s) {
  if(allocation_fault==2){errno=ENOMEM;return NULL;}
  return _strdup(s);
}
static FILE *test_fopen(const char *p,const char *mode) {
  opens++; FILE *h=fopen(p,mode); if(h)live++; return h;
}
static int test_fclose(FILE *h) {
  int r=fclose(h); live--;
  if(close_fault){errno=EIO;return EOF;}
  return r;
}
#define calloc test_calloc
#define strdup test_strdup
#define fopen test_fopen
#define fclose test_fclose
/* PRODUCTION_STDIO */
#undef calloc
#undef strdup
#undef fopen
#undef fclose
#define CHECK(x) do { checks++; if(!(x)){failures++;fprintf(stderr,"FAIL line %d: %s\n",__LINE__,#x);} } while(0)
static const char path[]="stream.dat";
static const char binary[]="a\0b\r\n\xff";
static void seed(void) {
  FILE *h=fopen(path,"wb"); if(!h)exit(3); fwrite("original",1,8,h); fclose(h);
}
static int original(void) {
  char buf[100]; FILE *h=fopen(path,"rb"); if(!h)return 0;
  size_t n=fread(buf,1,sizeof buf,h); fclose(h); return n==8 && !memcmp(buf,"original",8);
}
static int slots(void) {
  int n=0;for(int i=0;i<MAX_FILES;i++)if(g_files[i])n++;return n;
}
int main(int argc,char **argv) {
  if(argc!=2)return 3;
  // No desktop dialog even if an unexpected native exception escapes a probe.
  SetErrorMode(SEM_FAILCRITICALERRORS|SEM_NOGPFAULTERRORBOX);
  _set_fmode(_O_BINARY);
  seed();
  if(!strcmp(argv[1],"normal")) {
    nu f=crt_fopen(U(path),U("wb+")); CHECK(f!=0); if(!f)return 3;
    MsFile *m=P(f);CHECK(m->cnt==0 && m->file==0 && m->flag==IORW);
    CHECK(crt_fwrite(U(binary),1,sizeof binary,f)==sizeof binary);
    CHECK(crt_fseek(f,0,SEEK_SET)==0);
    char buf[100];CHECK(crt_fread(U(buf),1,sizeof binary,f)==sizeof binary);
    CHECK(!memcmp(buf,binary,sizeof binary));CHECK(crt_fclose(f)==0);
    CHECK(live==0 && slots()==0 && notifications==1);
    f=crt_fopen(U(path),U("rb"));CHECK(f!=0);
    CHECK(crt_fread(U(buf),1,sizeof buf,f)==sizeof binary);
    CHECK(!memcmp(buf,binary,sizeof binary));CHECK(((MsFile *)P(f))->flag & IOEOF);
    crt_rewind(f);CHECK(!(((MsFile *)P(f))->flag & IOEOF));
    CHECK(crt_fclose(f)==0 && notifications==1);
    // Appending and text-mode reads keep the existing stream behavior.
    f=crt_fopen(U(path),U("ab"));CHECK(f!=0);
    CHECK(crt_fwrite(U("tail"),1,4,f)==4);CHECK(crt_fclose(f)==0);
    FILE *h=fopen(path,"wb");fwrite("a\r\nb\r\n",1,6,h);fclose(h);
    f=crt_fopen(U(path),U("r"));CHECK(f!=0);
    CHECK(crt_fgets(U(buf),sizeof buf,f)!=0 && !strcmp(buf,"a\n"));
    CHECK(crt_fgets(U(buf),sizeof buf,f)!=0 && !strcmp(buf,"b\n"));
    CHECK(crt_fclose(f)==0 && live==0);
  } else if(!strcmp(argv[1],"contracts")) {
    char buf[8]="poison", oracle[8]="poison";
    FILE *h=fopen(path,"rb");nu f=crt_fopen(U(path),U("rb"));CHECK(h && f);
    CHECK((fgets(oracle,1,h)!=NULL)==(crt_fgets(U(buf),1,f)!=0));
    CHECK(buf[0]==oracle[0]);
    // A failure reported by the host stream must reach the game's inline ferror.
    CHECK(crt_flsbuf('X',f)==EOF);CHECK(((MsFile *)P(f))->flag & IOERR);
    crt_fclose(f);fclose(h);
    f=crt_fopen(U(path),U("rb"));CHECK(f!=0);
    CHECK(crt_fwrite(U("X"),1,1,f)==0);CHECK(((MsFile *)P(f))->flag & IOERR);crt_fclose(f);
    f=crt_fopen(U(path),U("rb"));CHECK(f!=0);
    CHECK(crt_fprintf(f,U("X"))<0);CHECK(((MsFile *)P(f))->flag & IOERR);crt_fclose(f);
    // Compare the shim's failed seek EOF behavior to the native CRT.
    h=fopen(path,"rb");f=crt_fopen(U(path),U("rb"));CHECK(h && f);
    while(fgetc(h)!=EOF){}while(crt_filbuf(f)!=EOF){}
    int expected=fseek(h,-1,SEEK_SET);int actual=crt_fseek(f,(nu)-1,SEEK_SET);
    CHECK(expected==actual);CHECK(!!feof(h)==!!(((MsFile *)P(f))->flag & IOEOF));
    crt_fclose(f);fclose(h);
    CHECK(live==0 && slots()==0);
  } else if(!strcmp(argv[1],"full")) {
    nu held[MAX_FILES]; int all=1;
    for(int i=0;i<MAX_FILES;i++){held[i]=crt_fopen(U(path),U("rb"));if(!held[i])all=0;}
    CHECK(all && slots()==MAX_FILES && live==MAX_FILES);
    int before=opens;errno=0;nu f=crt_fopen(U(path),U("wb"));
    CHECK(f==0 && errno==EMFILE);CHECK(opens==before);CHECK(original());
    CHECK(slots()==MAX_FILES && live==MAX_FILES);
    for(int i=0;i<MAX_FILES;i++)if(held[i])crt_fclose(held[i]);
    CHECK(slots()==0 && live==0);
    f=crt_fopen(U(path),U("rb"));CHECK(f!=0);if(f)crt_fclose(f);
    CHECK(live==0 && notifications==0);
  } else if(!strcmp(argv[1],"calloc") || !strcmp(argv[1],"strdup")) {
    allocation_fault=!strcmp(argv[1],"calloc")?1:2;
    int exception=0;nu f=0;errno=0;
    __try { f=crt_fopen(U(path),U("wb")); }
    __except(EXCEPTION_EXECUTE_HANDLER) { exception=1; }
    int error=errno;allocation_fault=0;
    CHECK(!exception);CHECK(f==0 && error==ENOMEM);CHECK(opens==0);
    CHECK(original());CHECK(live==0 && slots()==0);CHECK(notifications==0);
    // Clean up the rejected baseline's published slot before checking retry.
    if(f)crt_fclose(f);
    for(int i=0;i<MAX_FILES;i++)if(g_files[i]){
      test_fclose(g_files[i]);g_files[i]=NULL;free(g_written[i]);g_written[i]=NULL;
    }
    f=crt_fopen(U(path),U("rb"));CHECK(f!=0);if(f)crt_fclose(f);
    CHECK(live==0 && slots()==0);
  } else if(!strcmp(argv[1],"close")) {
    nu f=crt_fopen(U(path),U("wb"));CHECK(f!=0);if(!f)return 3;
    CHECK(crt_fwrite(U(binary),1,sizeof binary,f)==sizeof binary);
    close_fault=1;errno=0;int r=crt_fclose(f);
    CHECK(r==EOF && errno==EIO);CHECK(notifications==0);
    CHECK(live==0 && slots()==0);close_fault=0;
    f=crt_fopen(U(path),U("rb"));CHECK(f!=0);if(f)crt_fclose(f);
    CHECK(live==0 && slots()==0 && notifications==0);
  } else if(!strcmp(argv[1],"missing")) {
    errno=0;nu f=crt_fopen(U("absent/stream.dat"),U("wb"));
    CHECK(f==0 && errno==ENOENT);CHECK(live==0 && slots()==0);
    CHECK(notifications==0);CHECK(original());
  } else return 3;
  printf("CRT streams %s: %d checks, %d failures\n",argv[1],checks,failures);
  return failures!=0;
}

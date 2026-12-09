// The runner inserts the unchanged production low-level shim below.
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <sys/stat.h>
typedef uint32_t nu;
#define P(x) ((void *)(uintptr_t)(x))
#define S(x) ((char *)(uintptr_t)(x))
#define U(x) ((nu)(uintptr_t)(x))
#define strcasecmp _stricmp
static int safe = 1, commit_ok = 1, replace_ok = 1, notifications;
static int allocation = -1, invalid_calls, checks, failures;
static char *test_strdup(const char *s) {
  if (allocation == 0) { errno = ENOMEM; return NULL; }
  if (allocation > 0) allocation--;
  return _strdup(s);
}
#define strdup test_strdup
static int fs_resolve(const char *p, char *out, int n, int write) {
  (void)write; return snprintf(out,n,"%s",p) > 0;
}
static int fs_safe_saves(void) { return safe; }
static int fs_commit(int fd) { (void)fd; return commit_ok; }
static int fs_replace(const char *tmp, const char *dst) {
  if (!replace_ok) return 0;
  // Use the real atomic Windows replacement, including existing destinations.
  extern __declspec(dllimport) int __stdcall MoveFileExA(const char *, const char *, unsigned long);
  return MoveFileExA(tmp,dst,1 | 8) != 0;
}
static void fs_written(const char *p) { (void)p; notifications++; }
static void fs_deleted(const char *p) { (void)p; }
static int camera_tiles_written(int fd,const char *p) { (void)fd;(void)p;return 1; }
static void camera_tiles_closed(int fd) { (void)fd; }
// Companion implementations have their own persistence tests; this fixture
// exercises the real low-level file shim and its failure ordering.
static int lamps_game_written(int fd,const char *p) { (void)fd;(void)p;return 1; }
static void lamps_game_closed(int fd) { (void)fd; }
static int path_styles_written(int fd,const char *p) { (void)fd;(void)p;return 1; }
static void path_styles_closed(int fd) { (void)fd; }
/* PRODUCTION_IO */
#define CHECK(x) do { checks++; if (!(x)) { failures++; fprintf(stderr,"FAIL line %d: %s\n",__LINE__,#x); } } while (0)
static void invalid(const wchar_t *a,const wchar_t *b,const wchar_t *c,unsigned d,uintptr_t e) {
  (void)a;(void)b;(void)c;(void)d;(void)e; invalid_calls++;
}
static const char path[] = "fixture.sve";
static const char payload[] = "new-save\0\r\n\xff";
static void seed(void) {
  FILE *f=fopen(path,"wb"); if (!f) exit(3); fwrite("old",1,3,f); fclose(f);
  remove("fixture.sve.tmp");
}
static int contents(const char *text,size_t n) {
  char buf[100]; FILE *f=fopen(path,"rb"); if (!f) return 0;
  size_t got=fread(buf,1,sizeof buf,f); fclose(f); return got==n && !memcmp(buf,text,n);
}
static int save_open(void) { return crt_open(U(path),0x301); }
int main(int argc,char **argv) {
  _set_fmode(_O_BINARY);
  _set_invalid_parameter_handler(invalid);
  if (argc > 1 && !strcmp(argv[1],"invalid")) {
    char byte;
    errno=0; CHECK(crt_read((nu)-1,U(&byte),1)==-1 && errno==EBADF);
    errno=0; CHECK(crt_write((nu)-1,U(&byte),1)==-1 && errno==EBADF);
    errno=0; CHECK(crt_lseek((nu)-1,0,SEEK_SET)==-1 && errno==EBADF);
    errno=0; CHECK(crt_close((nu)-1)==-1 && errno==EBADF);
    int fd=_open("NUL",_O_RDWR);CHECK(fd>=0);
    errno=0;CHECK(crt_read(fd,U(&byte),0x80000000u)==-1 && errno==EINVAL);
    errno=0;CHECK(crt_write(fd,U(&byte),0x80000000u)==-1 && errno==EINVAL);
    errno=0;CHECK(crt_read(fd,0,1)==-1 && errno==EINVAL);
    errno=0;CHECK(crt_write(fd,0,1)==-1 && errno==EINVAL);
    _close(fd);
    CHECK(invalid_calls==0);
  } else {
    seed(); int fd=save_open(); CHECK(fd>=0);
    CHECK(crt_write(fd,U(payload),sizeof payload)==sizeof payload);
    CHECK(contents("old",3)); CHECK(crt_close(fd)==0);
    CHECK(contents(payload,sizeof payload)); CHECK(notifications==1);
    CHECK(_access("fixture.sve.tmp",0)!=0);
    // Reused descriptors have clean failure state and a readable path.
    fd=crt_open(U(path),0); char buf[100]; CHECK(fd>=0);
    CHECK(crt_real_path(fd)!=NULL);
    CHECK(crt_read(fd,U(buf),sizeof buf)==sizeof payload);
    CHECK(!memcmp(buf,payload,sizeof payload)); CHECK(crt_close(fd)==0);
    seed(); _putenv("SIMGOLF_TEST_SAVE_FAIL_AFTER=2");
    fd=save_open(); CHECK(fd>=0); CHECK(crt_write(fd,U(payload),sizeof payload)==2);
    CHECK(crt_close(fd)==-1); CHECK(contents("old",3));
    _putenv("SIMGOLF_TEST_SAVE_FAIL_AFTER=");
    seed();fd=save_open();CHECK(fd>=0);
    CHECK(crt_write(fd,0,1)==-1);CHECK(crt_close(fd)==-1);CHECK(contents("old",3));
    for (int kind=0;kind<2;kind++) {
      seed(); fd=save_open(); CHECK(fd>=0);
      CHECK(crt_write(fd,U(payload),sizeof payload)==sizeof payload);
      commit_ok=kind!=0; replace_ok=kind!=1;
      CHECK(crt_close(fd)==-1); CHECK(contents("old",3));
      commit_ok=replace_ok=1;
    }
    // Every path allocation must fail before opening/truncating any save.
    for (int fail=0;fail<3;fail++) {
      seed(); allocation=fail; errno=0; fd=save_open();
      CHECK(fd==-1 && errno==ENOMEM); allocation=-1;
      if (fd>=0) crt_close(fd);
      CHECK(contents("old",3)); CHECK(_access("fixture.sve.tmp",0)!=0);
    }
    safe=0; seed(); allocation=0; errno=0; fd=save_open();
    CHECK(fd==-1 && errno==ENOMEM); allocation=-1;
    if(fd>=0)crt_close(fd);
    CHECK(contents("old",3)); safe=1;
    errno=0; CHECK(crt_open(U("absent/destination.sve"),0x301)==-1 && errno==ENOENT);
    int held[512], count=0, high=-1;
    while (count<512) { int h=_open("NUL",_O_RDONLY); if (h<0) break;
      if (h>=255) { high=h; _close(h); break; } held[count++]=h; }
    CHECK(high==255);
    seed(); fd=save_open(); CHECK(fd==255);
    CHECK(crt_write(fd,U(payload),sizeof payload)==sizeof payload);
    CHECK(crt_close(fd)==0); CHECK(contents(payload,sizeof payload));
    int h=_open("NUL",_O_RDONLY); CHECK(h==255); held[count++]=h;
    seed(); errno=0; fd=save_open(); CHECK(fd==-1 && errno==EMFILE);
    if (fd>=0) { crt_write(fd,U(payload),sizeof payload); crt_close(fd); }
    CHECK(contents("old",3));
    h=_open("NUL",_O_RDONLY); CHECK(h==256); if(h>=0)_close(h);
    // The original direct-write switch remains usable above the tracking limit.
    safe=0; seed(); fd=save_open(); CHECK(fd==256);
    CHECK(crt_write(fd,U(payload),sizeof payload)==sizeof payload);
    CHECK(crt_close(fd)==0); CHECK(contents(payload,sizeof payload)); safe=1;
    while(count) _close(held[--count]);
    seed(); fd=save_open(); CHECK(fd>=0);
    CHECK(crt_write(fd,U(payload),sizeof payload)==sizeof payload);
    CHECK(crt_close(fd)==0); CHECK(contents(payload,sizeof payload));
  }
  printf("CRT I/O: %d checks, %d failures\n",checks,failures);
  return failures!=0;
}

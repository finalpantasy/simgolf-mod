#include <ctype.h>
#include <dirent.h>
#include <direct.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <sys/stat.h>
#include <windows.h>
#define FS_GAME_ROOT "game"
#define strtok_r strtok_s
static int checks,failures,fetches;
static int js_fetch_game_file(const char *p,const char *out){(void)p;(void)out;fetches++;return 0;}
/* PRODUCTION_TABLES */
/* PRODUCTION_PATHS */
#define CHECK(x) do{checks++;if(!(x)){failures++;fprintf(stderr,"FAIL line %d: %s\n",__LINE__,#x);}}while(0)
int main(void){
  SetErrorMode(SEM_FAILCRITICALERRORS|SEM_NOGPFAULTERRORBOX);
  _mkdir("game");FILE *h=fopen("game/sentinel.dat","wb");if(!h)return 3;fputs("sentinel",h);fclose(h);
  char out[600],normalized[512];
  CHECK(fs_resolve("sentinel.dat",out,sizeof out,0) && !strcmp(out,"game/sentinel.dat"));
  CHECK(fs_resolve(".\\sentinel.dat",out,sizeof out,0));
  CHECK(fs_resolve("new.dat",out,sizeof out,1) && !strcmp(out,"game/new.dat"));
  CHECK(!fs_resolve("missing.dat",out,sizeof out,0));
  CHECK(!fs_resolve("../outside.dat",out,sizeof out,1));
  CHECK(!fs_resolve("..",out,sizeof out,0));
  CHECK(!fs_resolve("sentinel.dat",out,10,0));
  normalize("a./b",normalized,sizeof normalized);CHECK(!strcmp(normalized,"a./b"));
  char large[550];memset(large,'a',sizeof large);large[sizeof large-1]=0;
  CHECK(!fs_resolve(large,out,sizeof out,1));
  // The manifest fast path must obey the same destination size contract.
  g_entries=calloc(1,sizeof *g_entries);g_count=1;g_hcap=4;g_hash=calloc(4,sizeof *g_hash);
  g_entries[0].path=_strdup("sentinel.dat");g_entries[0].lower=lower_dup("sentinel.dat");
  g_hash[hash_str("sentinel.dat") & 3]=1;
  CHECK(!fs_resolve("sentinel.dat",out,10,0));
  CHECK(!g_entries[0].fetched && fetches==0);
  CHECK(fs_resolve("sentinel.dat",out,sizeof out,0) && !strcmp(out,"game/sentinel.dat"));
  CHECK(g_entries[0].fetched && fetches==0);
  free(g_entries[0].path);free(g_entries[0].lower);free(g_entries);free(g_hash);
  printf("Browser paths: %d checks, %d failures\n",checks,failures);
  return failures!=0;
}

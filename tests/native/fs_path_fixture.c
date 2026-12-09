#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <direct.h>
#include <windows.h>
static char game[512], user[512];
static int new_roster=1;
static int notes, mod_reads, checks, failures, invalid_calls;
static void invalid(const wchar_t *a,const wchar_t *b,const wchar_t *c,unsigned d,uintptr_t e){
  (void)a;(void)b;(void)c;(void)d;(void)e;invalid_calls++;
}
const char *host_game_dir(void){return game;}
const char *host_user_dir(void){return user;}
const char *host_exe_dir(void){return game;}
void harness_note_file(const char *p){(void)p;notes++;}
void mods_save_opened(const char *p){(void)p;mod_reads++;}
void mods_save_written(const char *p){(void)p;}
void living_written(const char *p){(void)p;}
int mods_get_int(const char *key,int fallback){return !strcmp(key,"gameplay.new_roster")?new_roster:fallback;}
/* PRODUCTION_FS */
#define CHECK(x) do{checks++;if(!(x)){failures++;fprintf(stderr,"FAIL line %d: %s\n",__LINE__,#x);}}while(0)
static void make(const char *p){FILE *f=fopen(p,"wb");if(!f)exit(3);fputs("sentinel",f);fclose(f);}
static void listed(void *ctx,const char *name,int dir,unsigned size){(void)name;(void)dir;(void)size;(*(int *)ctx)++;}
int main(void){
  SetErrorMode(SEM_FAILCRITICALERRORS|SEM_NOGPFAULTERRORBOX);
  _set_invalid_parameter_handler(invalid);
  char cwd[512], full[600], out[600], norm[512];GetCurrentDirectoryA(sizeof cwd,cwd);
  for(char *p=cwd;*p;p++)if(*p=='\\')*p='/';
  snprintf(game,sizeof game,"%s/game",cwd);snprintf(user,sizeof user,"%s/user",cwd);
  _mkdir(game);_mkdir(user);snprintf(full,sizeof full,"%s/Saved Games",user);_mkdir(full);
  snprintf(full,sizeof full,"%s/sentinel.dat",game);make(full);
  CHECK(fs_resolve("sentinel.dat",out,sizeof out,0) && !strcmp(out,full));
  CHECK(fs_resolve(".\\sentinel.dat",out,sizeof out,0) && !strcmp(out,full));
  CHECK(fs_resolve("C:\\SimGolf\\Saved Games\\new.sve",out,sizeof out,1));
  snprintf(full,sizeof full,"%s/Saved Games/new.sve",user);CHECK(!strcmp(full,out));
  CHECK(!fs_resolve("missing.dat",out,sizeof out,0));
  CHECK(fs_resolve("new.dat",out,sizeof out,1));
  CHECK(!fs_resolve("absent/new.dat",out,sizeof out,1));
  CHECK(!fs_resolve("../outside.dat",out,sizeof out,1));
  // Truncating the destination must never turn one filename into another.
  snprintf(full,sizeof full,"%s/sentinel.dat",game);
  for(int write=0;write<2;write++){
    int before=notes;CHECK(!fs_resolve("sentinel.dat.extra",out,(int)strlen(full)+1,write));
    CHECK(notes==before);
  }
  out[0]='X';CHECK(!fs_resolve("sentinel.dat",out,0,0) && out[0]=='X');
  int exception=0,resolved=1;
  __try{resolved=fs_resolve("sentinel.dat",NULL,10,0);}
  __except(EXCEPTION_EXECUTE_HANDLER){exception=1;}
  CHECK(!exception && !resolved && invalid_calls==0);
  // The native resolver must not silently shorten input before checking it.
  char longpath[550];memset(longpath,'a',sizeof longpath);longpath[sizeof longpath-1]=0;
  CHECK(!fs_resolve(longpath,out,sizeof out,1));
  normalize("a./b",norm,sizeof norm);CHECK(!strcmp(norm,"a./b"));
  normalize("folder/./file",norm,sizeof norm);CHECK(!strcmp(norm,"folder/file"));
  normalize("folder/file./name",norm,sizeof norm);CHECK(!strcmp(norm,"folder/file./name"));
  // Windows can reinterpret a parent component with a trailing space.
  snprintf(full,sizeof full,"%s/outside.dat",cwd);make(full);
  int escaped=fs_resolve(".. /outside.dat",out,sizeof out,0);
  printf("trailing-space parent: resolved=%d\n",escaped);CHECK(!escaped);
  int n=0;CHECK(fs_list("*",listed,&n)==n && n>=1);
  snprintf(full,sizeof full,"%s/ui",game);_mkdir(full);
  snprintf(full,sizeof full,"%s/ui/characters",game);_mkdir(full);
  snprintf(full,sizeof full,"%s/ui/characters/Authored.chr",game);make(full);
  CHECK(fs_resolve("Themes/Standard/New Roster/Authored.chr",out,sizeof out,0)&&!strcmp(out,full));
  CHECK(fs_resolve("Themes/Custom Club/New Roster/Authored.chr",out,sizeof out,0)&&!strcmp(out,full));
  CHECK(!fs_resolve("Themes/Standard/Elsewhere/Authored.chr",out,sizeof out,0));
  CHECK(!fs_resolve("Themes/Standard/New Roster/Authored.chr",out,sizeof out,1));
  new_roster=0;CHECK(!fs_resolve("Themes/Standard/New Roster/Authored.chr",out,sizeof out,0));new_roster=1;
  snprintf(full,sizeof full,"%s/ui/characters/Authored.pro",game);make(full);
  CHECK(fs_resolve("Themes/Championship/Authored.pro",out,sizeof out,0)&&!strcmp(out,full));
  CHECK(!fs_resolve("Themes/Standard/Authored.pro",out,sizeof out,0));
  printf("Windows paths: %d checks, %d failures\n",checks,failures);
  return failures!=0;
}

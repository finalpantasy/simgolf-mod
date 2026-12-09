#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "mods/mods_core.h"
#include "mods/json.h"
static int checks,failures;
static int read_fault,read_calls,close_fault,seek_fault;
size_t audit_fread(void *out,size_t size,size_t count,FILE *f){
  if(read_fault){
    if(read_calls++)return 0;
    if(size==1 && count>3)count=3;
  }
  return fread(out,size,count,f);
}
int audit_ferror(FILE *f){return read_fault==1 || ferror(f);}
int audit_fclose(FILE *f){int r=fclose(f);return close_fault?EOF:r;}
int audit_fseek(FILE *f,long off,int origin){return seek_fault?-1:fseek(f,off,origin);}
#define CHECK(x) do{checks++;if(!(x)){failures++;fprintf(stderr,"FAIL line %d: %s\n",__LINE__,#x);}}while(0)
static void compare(const char *a,const char *b,int expected){
  SemVer va,vb;CHECK(semver_parse(a,&va));CHECK(semver_parse(b,&vb));
  int c=semver_cmp(&va,&vb);CHECK((c>0)-(c<0)==expected);
  c=semver_cmp(&vb,&va);CHECK((c>0)-(c<0)==-expected);
}
static int record_version(const char *size,const char *crc,const char *version){
  char text[512];ModSaveRec r;
  snprintf(text,sizeof text,"format=\"simgolf-save-mods\"\nformat_version=%s\nsave_size=%s\nsave_crc32=\"%s\"\n",version,size,crc);
  return saverec_parse(&r,text);
}
static int record(const char *size,const char *crc){return record_version(size,crc,"1");}
int main(void){
  compare("1.0.0-alpha.2147483648","1.0.0-alpha.2147483649",-1);
  compare("1.0.0-alpha.9999999999999999999999","1.0.0-alpha.10000000000000000000000",-1);
  SemVer invalid;CHECK(!semver_parse("1.0.0-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",&invalid));
  const char *bad_versions[]={"1.x","1.*","1.","1.2.","1.0.0-.alpha","1.0.0-alpha..1","1.0.0-alpha.","1.0.0+","1.0.0+meta..x","1.0.0+meta!"};
  for(int i=0;i<10;i++)CHECK(!semver_parse(bad_versions[i],&invalid));
  CHECK(semver_parse("1.2.3+build.9-linux",&invalid));
  CHECK(semver_satisfies("1.2.3","1.x")==1);
  compare("1.0.0-alpha.2","1.0.0-alpha.10",-1);
  compare("1.0.0-alpha.1","1.0.0-alpha.a",-1);
  compare("1.0.0","1.0.0-rc.9",1);
  char err[300];JsonVal *v=json_parse("\"before\\u0000after\"",err,sizeof err);
  CHECK(v==NULL && err[0]);json_free(v);
  v=json_parse("{\"name\\u0000tail\":1}",err,sizeof err);CHECK(v==NULL && err[0]);json_free(v);
  v=json_parse("\"\\ud83d\\ude00\"",err,sizeof err);
  CHECK(v && !strcmp(v->s,"\xf0\x9f\x98\x80"));json_free(v);
  v=json_parse("{\"name\":\"caf\\u00e9\",\"n\":1.25}",err,sizeof err);
  CHECK(v!=NULL);if(v){char *text=json_write_compact(v);JsonVal *again=json_parse(text,err,sizeof err);
    CHECK(json_equal(v,again));json_free(again);free(text);json_free(v);}
  CHECK(record("0","00000000"));CHECK(record("4294967295","ffffffff"));
  CHECK(record_version("1","0","7"));
  CHECK(!record("-1","00000000"));CHECK(!record("4294967296","00000000"));
  CHECK(!record("0","nonsense"));CHECK(!record("0","00000000junk"));
  CHECK(!record("0","100000000"));CHECK(!record("0",""));
  CHECK(!record("0","-0000001"));
  CHECK(record_version("0","00000000","2147483647"));
  CHECK(!record_version("0","00000000","4294967297"));
  CHECK(!record_version("0","00000000","-1"));
  FILE *file=fopen("read.dat","wb");CHECK(file!=NULL);if(!file)return 3;
  fwrite("12345678",1,8,file);fclose(file);
  size_t len=99;char *data=mods_read_file("read.dat",&len);
  CHECK(data && len==8 && !strcmp(data,"12345678"));free(data);
  for(int mode=1;mode<=4;mode++){
    read_fault=mode<=2?mode:0;read_calls=0;close_fault=mode==3;seek_fault=mode==4;len=99;
    data=mods_read_file("read.dat",&len);CHECK(data==NULL && len==99);free(data);
    read_fault=close_fault=seek_fault=0;
  }
  uint32_t size=99,crc=99;
  CHECK(mods_file_crc("read.dat",&size,&crc) && size==8 && crc==mods_crc32(0,"12345678",8));
  for(int mode=1;mode<=2;mode++){
    read_fault=mode==1;close_fault=mode==2;read_calls=0;size=crc=99;
    CHECK(!mods_file_crc("read.dat",&size,&crc) && size==99 && crc==99);
    read_fault=close_fault=0;
  }
  file=fopen("nul.json","wb");CHECK(file!=NULL);if(!file)return 3;
  fwrite("{}\0ignored",1,10,file);fclose(file);
  v=json_load("nul.json",err,sizeof err);CHECK(v==NULL && err[0]);json_free(v);
  printf("Mod integrity: %d checks, %d failures\n",checks,failures);
  return failures!=0;
}

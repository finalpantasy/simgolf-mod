// Malformed save extensions must fail before the load touches live game state.
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "port/roster.h"

static uint8_t image[0x100000];
void *roster_test_image(unsigned address){if(address<0x4d0000 || address>=0x5d0000)abort();return image+address-0x4d0000;}
#define IMAGE(a) roster_test_image(a)
unsigned FUN_0046d6e0(int x,unsigned y,unsigned mask,int menu,unsigned disabled){return (unsigned)-1;}
static int enabled=1,skill_groups=1;
int mods_get_int(const char *key,int def){if(!strcmp(key,"gameplay.new_roster"))return enabled;if(!strcmp(key,"fixes.roster_skill_groups"))return skill_groups;return def;}
int crt_read(uint32_t fd,uint32_t buf,uint32_t n){(void)fd;(void)buf;(void)n;return -1;}
int crt_write(uint32_t fd,uint32_t buf,uint32_t n){(void)fd;(void)buf;(void)n;return -1;}
int crt_lseek(uint32_t fd,uint32_t off,uint32_t whence){(void)fd;(void)off;(void)whence;return -1;}
void crt_io_failed(uint32_t fd){(void)fd;}
enum{COUNT=45,PEOPLE=560,MEMBER=44,QUOTES=1250,TEST_BYTES=COUNT*(PEOPLE+MEMBER+QUOTES)+20*56};
typedef struct{char magic[4];uint32_t version,count,bytes,checksum;} Tag;
static uint8_t data[TEST_BYTES];
static int checks,failures;
#define CHECK(v) do{checks++;if(!(v)){failures++;fprintf(stderr,"FAIL line %d: %s\n",__LINE__,#v);}}while(0)
static uint32_t hash(const uint8_t *p,size_t n){uint32_t h=2166136261u;while(n--)h=(h^*p++)*16777619u;return h;}
static void seed(void){memset(data,0,sizeof data);for(int i=0;i<COUNT;i++){uint8_t *p=data+i*PEOPLE;strcpy((char *)p,"Fixture");strcpy((char *)p+16,"Test Person");p[41]=0x52;p[42]=(uint8_t)(i+1);p[43]=0x4e;}}
static int probe(Tag t,size_t bytes,int tail){
 FILE *f=tmpfile();if(!f)exit(3);uint8_t legacy[16]={0};fwrite(legacy,1,16,f);fwrite(&t,1,sizeof t,f);fwrite(data,1,bytes,f);if(tail)fputc(1,f);
 long end=ftell(f);rewind(f);int ok=roster_preflight_file(f,16,end,0);fclose(f);return ok;
}
int main(void){
 seed();Tag valid={{'S','G','R','P'},1,COUNT,TEST_BYTES,hash(data,TEST_BYTES)};
 FILE *legacy=tmpfile();CHECK(legacy!=NULL);if(!legacy)return 3;
 CHECK(roster_preflight_file(legacy,0,0,0));fclose(legacy);
 CHECK(probe(valid,TEST_BYTES,0));
 Tag t=valid;t.magic[0]='X';CHECK(!probe(t,TEST_BYTES,0));
 t=valid;t.version=2;CHECK(!probe(t,TEST_BYTES,0));
 t=valid;t.count=44;CHECK(!probe(t,TEST_BYTES,0));
 t=valid;t.bytes=TEST_BYTES-1;CHECK(!probe(t,TEST_BYTES,0));
 CHECK(!probe(valid,TEST_BYTES-1,0));CHECK(!probe(valid,TEST_BYTES,1));
 t=valid;t.checksum^=1;CHECK(!probe(t,TEST_BYTES,0));
 data[560+39]=4;t=valid;t.checksum=hash(data,TEST_BYTES);CHECK(!probe(t,TEST_BYTES,0));
 seed();data[34]=72;t=valid;t.checksum=hash(data,TEST_BYTES);CHECK(!probe(t,TEST_BYTES,0));
 seed();memset(data+48,'A',512);t=valid;t.checksum=hash(data,TEST_BYTES);CHECK(!probe(t,TEST_BYTES,0));
 seed();memset(data+COUNT*(PEOPLE+MEMBER)+19*50,'A',50);t=valid;t.checksum=hash(data,TEST_BYTES);CHECK(!probe(t,TEST_BYTES,0));
 seed();data[42]=46;t=valid;t.checksum=hash(data,TEST_BYTES);CHECK(!probe(t,TEST_BYTES,0));
 // Valid imported custom heads and edited identity slots remain supported.
 seed();data[34]=71;data[42]=30;t=valid;t.checksum=hash(data,TEST_BYTES);CHECK(probe(t,TEST_BYTES,0));
 seed();memset(data+41,0,3);data[34]=20;t=valid;t.checksum=hash(data,TEST_BYTES);CHECK(probe(t,TEST_BYTES,0));
 int count=0,reserved=0,last=-1;
 for(unsigned p=0;p<109;p=roster_next_regular(p)){count++;reserved+=p>=76&&p<84;last=(int)p;}
 CHECK(count==101);CHECK(reserved==0);CHECK(last==108);
 CHECK(roster_regular_count()==100);CHECK(roster_pro_count()==120);
 enabled=0;CHECK(roster_next_regular(75)==76);CHECK(roster_regular_count()==75);CHECK(roster_pro_count()==100);
 // Exercise the real append/reload logic against an empty synthetic original
 // image. No game executable bytes, artwork, file downloads or windows.
 enabled=1;
 for(int i=0;i<100;i++){*(uint8_t *)IMAGE(0x58dd50+i*56+32)=255;*(uint8_t *)IMAGE(0x55d738+i*37+32)=255;}
 strcpy((char *)IMAGE(0x58dd50),"Original Pro");*(uint8_t *)IMAGE(0x58dd70)=2;
 strcpy((char *)IMAGE(0x55d738),"Original Guest");*(uint8_t *)IMAGE(0x55d758)=1;
 uint8_t *pro=(uint8_t *)(uintptr_t)roster_address(0x58dd50);
 roster_append_tables();int pi[10],ci[10];
 for(int i=0;i<10;i++){
  pi[i]=roster_pro_index(25+i);ci[i]=roster_celebrity_index(35+i);
  CHECK(pi[i]>=1&&pi[i]<120);CHECK(ci[i]>=1&&ci[i]<100);
  CHECK(pro[pi[i]*56+32]!=255);CHECK(*(uint8_t *)IMAGE(0x55d738+ci[i]*37+32)!=255);
 }
 CHECK(!strcmp((char *)pro,"Original Pro"));CHECK(!strcmp((char *)IMAGE(0x55d738),"Original Guest"));
 // Retail theme loading invalidates the type bytes while keeping old names.
 // Reusing a name with type255 must restore its record, not leave it inactive.
 for(int i=1;i<100;i++){pro[i*56+32]=255;*(uint8_t *)IMAGE(0x55d738+i*37+32)=255;}
 roster_append_tables();
 for(int i=0;i<10;i++){
  CHECK(roster_pro_index(25+i)==pi[i]);CHECK(pro[pi[i]*56+32]!=255);
  CHECK(roster_celebrity_index(35+i)==ci[i]);CHECK(*(uint8_t *)IMAGE(0x55d738+ci[i]*37+32)!=255);
 }
 CHECK(*(uint8_t *)IMAGE(0x55d738+ci[9]*37+32)==5);
 roster_seed(1);
 for(int i=0;i<45;i++)CHECK(roster_vanilla_visitor_skills(84+i)==(i<25));
 CHECK(!roster_vanilla_visitor_skills(-1));CHECK(!roster_vanilla_visitor_skills(129));
 for(int i=0;i<84;i++)CHECK(!roster_vanilla_visitor_skills(i));
 skill_groups=0;CHECK(!roster_vanilla_visitor_skills(84));skill_groups=1;
 enabled=0;CHECK(!roster_vanilla_visitor_skills(84));enabled=1;
 uint8_t *visitor=(uint8_t *)(uintptr_t)(roster_address(0x4d6088)+84*560);
 uint8_t authored=visitor[44];visitor[44]^=1;CHECK(!roster_vanilla_visitor_skills(84));visitor[44]=authored;
 CHECK(roster_vanilla_visitor_skills(84));
 uint8_t *original_slot=(uint8_t *)(uintptr_t)(roster_address(0x4d6088)+560),old_original[560];
 memcpy(old_original,original_slot,560);memcpy(original_slot,visitor,560);
 CHECK(!roster_vanilla_visitor_skills(1));memcpy(original_slot,old_original,560);
 visitor[42]=2;CHECK(!roster_vanilla_visitor_skills(84));visitor[42]=1;
 const uint8_t *child=(const uint8_t *)(uintptr_t)(roster_address(0x4d6088)+108*560);
 CHECK((child[44]&8)!=0);CHECK((child[33]&0x18)==8);
 // All100 original pro records can be occupied without replacing any of them.
 for(int i=0;i<120;i++){memset(pro+i*56,0,56);pro[i*56+32]=255;}
 for(int i=0;i<100;i++){snprintf((char *)pro+i*56,32,"Original %d",i);pro[i*56+32]=2;}
 roster_append_tables();for(int i=0;i<10;i++)CHECK(roster_pro_index(25+i)==100+i);
 for(int i=0;i<100;i++){char name[32];snprintf(name,sizeof name,"Original %d",i);CHECK(!strcmp((char *)pro+i*56,name));}

 // A face is appearance, not an import of somebody else's identity or skills.
 roster_seed(1);*(unsigned *)IMAGE(0x59b76c)=20;*(unsigned *)IMAGE(0x59b770)=20;
 CHECK(roster_face_count(0)+roster_face_count(1)==45);
 uint64_t seen=0;
 for(int male=0;male<2;male++) {
  for(int n=0;n<roster_face_count(male);n++) {
   int id=roster_face_character(male,n);CHECK(id>=0 && id<45);
   CHECK(!(seen&((uint64_t)1<<id)));seen|=(uint64_t)1<<id;
   CHECK(roster_face_name(id)[0]!=0);
   const uint8_t *seed=(const uint8_t *)(uintptr_t)(roster_address(0x4d6088)+(84+id)*560);
   CHECK(!(seed[33]&128)==male);
   int target=male?85:84;uint8_t *edit=(uint8_t *)(uintptr_t)(roster_address(0x4d6088)+target*560),original[560];
   memcpy(original,edit,560);CHECK(roster_face_apply(target,male,-1,id));CHECK(roster_character(target)==id);
   int same=1;for(int j=0;j<560;j++)if(j!=34 && (j<39 || j>44) && edit[j]!=original[j])same=0;
   CHECK(same);
  }
  CHECK(roster_face_character(male,roster_face_count(male))==-1);
 }
 uint8_t before_face[560],before_quotes[1250];
 uint8_t *face=(uint8_t *)(uintptr_t)(roster_address(0x4d6088)+84*560);
 memcpy(before_face,face,560);memcpy(before_quotes,(void *)(uintptr_t)(roster_address(0x543d10)+84*1250),1250);
 CHECK(roster_face_apply(84,0,-1,25));CHECK(roster_character(84)==25);CHECK(roster_identity(84)==0);
 int untouched=1;for(int i=0;i<560;i++)if(i!=34 && (i<39 || i>44) && before_face[i]!=face[i])untouched=0;
 CHECK(untouched);CHECK(!memcmp(before_quotes,(void *)(uintptr_t)(roster_address(0x543d10)+84*1250),1250));
 CHECK(*(unsigned *)IMAGE(0x59b76c)==20);
 memcpy(before_face,face,560);CHECK(!roster_face_apply(84,1,-1,25));CHECK(!memcmp(before_face,face,560));
 CHECK(roster_face_apply(84,0,3,-1));CHECK(face[34]==3);CHECK(roster_character(84)==-1);CHECK(roster_identity(84)==0);
 *(unsigned *)IMAGE(0x59b76c)=72;
 CHECK(roster_face_apply(84,0,-1,25));CHECK(*(unsigned *)IMAGE(0x59b76c)==72);
 CHECK(roster_face_apply(84,0,71,-1));CHECK(face[34]==71);CHECK(roster_character(84)==-1);
 memcpy(before_face,face,560);CHECK(!roster_face_apply(84,0,72,-1));CHECK(!memcmp(before_face,face,560));
 CHECK(!roster_face_apply(129,0,-1,25));CHECK(!roster_face_apply(-1,0,-1,25));
 CHECK(roster_face_apply(108,0,-1,25));CHECK((child[44]&8)!=0);CHECK((child[33]&0x18)==8);
 enabled=0;CHECK(roster_face_count(0)==0);CHECK(roster_face_character(0,0)==-1);CHECK(!roster_face_apply(84,0,-1,25));enabled=1;
 // Every identity/portrait combination encodes independently, including
 // returning to a stock face and painting an original (unidentified) golfer.
 uint8_t *original_person=(uint8_t *)(uintptr_t)roster_address(0x4d6088);
 for(int who=-1;who<45;who++)for(int face_id=0;face_id<45;face_id++) {
  const uint8_t *seed_face=(const uint8_t *)(uintptr_t)(roster_address(0x4d6088)+(84+face_id)*560);
  original_person[33]=seed_face[33];
  if(who<0)original_person[41]=original_person[42]=original_person[43]=0;
  else{original_person[41]=0x52;original_person[42]=(uint8_t)(who+1);original_person[43]=0x4e;}
  int male=!(original_person[33]&128);
  CHECK(roster_face_apply(0,male,-1,face_id));CHECK(roster_character(0)==face_id);CHECK(roster_identity(0)==who);
  CHECK(roster_face_apply(0,male,0,-1));CHECK(roster_character(0)==-1);CHECK(roster_identity(0)==who);
 }
 seed();data[41]=0x53;data[42]=90;data[43]=0;t=valid;t.checksum=hash(data,TEST_BYTES);CHECK(probe(t,TEST_BYTES,0));
 data[42]=63;t.checksum=hash(data,TEST_BYTES);CHECK(!probe(t,TEST_BYTES,0));
 data[42]=0;data[43]=255;t.checksum=hash(data,TEST_BYTES);CHECK(!probe(t,TEST_BYTES,0));
 printf("roster save validation: %s %d checks, %d failures\n",failures?"FAIL":"PASS",checks,failures);return failures?1:0;
}

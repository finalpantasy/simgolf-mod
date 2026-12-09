#include "port/course_lamps.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>
#include <stdlib.h>
#include <math.h>
static int checks;
static uint32_t fixture_crc(const unsigned char *v,size_t n){uint32_t crc=~0u;while(n--){crc^=*v++;for(int i=0;i<8;i++)crc=(crc>>1)^((crc&1)?0xedb88320u:0);}return ~crc;}
#define CHECK(x) do { checks++;if(!(x)){fprintf(stderr,"FAIL line %d: %s\n",__LINE__,#x);exit(1);} }while(0)
int main(int argc,char **argv){
  CHECK(argc==2);LampStyle p[LAMP_STYLES]={0};CHECK(lamps_load_styles(p,"data/course-lights.csv"));
  for(int i=1;i<4;i++){CHECK(p[i].cost==p[0].cost);CHECK(p[i].radius==p[0].radius);}
  CHECK(p[4].cost==2);CHECK(p[5].cost==20);
  // Floodlight cost grows at least with lit area; themes are utility equals.
  CHECK(p[5].cost/(p[5].radius*p[5].radius)>=p[0].cost/(p[0].radius*p[0].radius));
  CHECK(p[4].radius<p[0].radius&&p[0].radius<p[5].radius);
  LampState s={0};int cash=4;CHECK(!lamps_place(&s,p,0,10,10,50,50,1,&cash,0));CHECK(cash==4&&s.count==0);
  cash=100;CHECK(!lamps_place(&s,p,0,10,10,50,50,0,&cash,0));CHECK(cash==100);
  CHECK(lamps_place(&s,p,0,10,10,50,50,1,&cash,0));CHECK(cash==95&&s.count==1);
  CHECK(!lamps_place(&s,p,1,10,10,50,50,1,&cash,0));CHECK(cash==95&&s.count==1);
  for(int k=0;k<4;k++)CHECK(!lamps_place(&s,p,0,k==0?-1:k==1?50:0,10,50,50,1,&cash,0));
  CHECK(!lamps_place(&s,p,6,12,12,50,50,1,&cash,0));CHECK(!lamps_place(&s,p,-1,12,12,50,50,1,&cash,0));
  CHECK(lamps_place(&s,p,1,10,11,50,50,1,&cash,0));CHECK(cash==90);
  CHECK(lamps_place(&s,p,2,10,12,50,50,1,&cash,1));CHECK(cash==90&&s.lamps[2].paid==0);
  CHECK(lamps_remove(&s,10,10));CHECK(cash==90&&s.count==2);CHECK(!lamps_remove(&s,10,10));
  CHECK(lamps_falloff(0,2)==1);CHECK(lamps_falloff(2,2)==0);CHECK(lamps_falloff(3,2)==0);CHECK(lamps_falloff(NAN,2)==0);CHECK(lamps_falloff(1,0)==0);
  for(int i=0;i<1000;i++){float a=lamps_falloff(i/1000.f,1),b=lamps_falloff((i+1)/1000.f,1);CHECK(a>=0&&a<=1&&a>=b);}
  char save[1024],side[1050];snprintf(save,sizeof save,"%s/save.sve",argv[1]);snprintf(side,sizeof side,"%s.course-lights",save);
  FILE *f=fopen(save,"wb");CHECK(f);CHECK(fwrite("original save bytes",1,19,f)==19);CHECK(!fclose(f));
  CHECK(lamps_save(&s,save,50,50));LampState read={0};CHECK(lamps_load(&read,save,50,50)==1);CHECK(!memcmp(&s,&read,sizeof s));
  CHECK(lamps_load(&read,save,100,100)==-1);CHECK(read.count==s.count);
  // Tampered/truncated extensions and stale file binding must be rejected atomically.
  f=fopen(side,"ab");CHECK(f);fputc(1,f);fclose(f);CHECK(lamps_load(&read,save,50,50)==-1);CHECK(read.count==s.count);
  CHECK(lamps_save(&s,save,50,50));f=fopen(save,"ab");CHECK(f);fputc(42,f);fclose(f);CHECK(lamps_load(&read,save,50,50)==-1);
  CHECK(lamps_save(&s,save,50,50));f=fopen(side,"r+b");CHECK(f);fseek(f,44,SEEK_SET);fputc(255,f);fclose(f);CHECK(lamps_load(&read,save,50,50)==-1);
  // Empty extension records clear a formerly lit course without changing the .sve.
  LampState empty={0};CHECK(lamps_save(&empty,save,50,50));CHECK(lamps_load(&read,save,50,50)==1);CHECK(read.count==0);
  f=fopen(save,"rb");CHECK(f);char bytes[30]={0};CHECK(fread(bytes,1,30,f)==20);fclose(f);CHECK(!memcmp(bytes,"original save bytes",19));
  // Capacity, duplicate detection, and expanded-map edge coordinates.
  memset(&s,0,sizeof s);cash=10000;
  for(int i=0;i<LAMP_LIMIT;i++)CHECK(lamps_place(&s,p,i%6,i/30+1,i%30+1,160,160,1,&cash,0));
  CHECK(!lamps_place(&s,p,0,150,150,160,160,1,&cash,0));CHECK(s.count==LAMP_LIMIT);
  CHECK(lamps_save(&s,save,160,160));CHECK(lamps_load(&read,save,160,160)==1);CHECK(read.count==LAMP_LIMIT);
  CHECK(lamps_remove(&s,1,1));CHECK(lamps_place(&s,p,0,158,158,160,160,1,&cash,0));CHECK(!lamps_place(&s,p,0,159,158,160,160,1,&cash,0));
  // Several freely placed decorations may share one tile; near-duplicates do not charge.
  memset(&s,0,sizeof s);cash=100;
  CHECK(lamps_place_at(&s,p,0,10*1024+80,10*1024+110,50,50,128,&cash,0));
  CHECK(lamps_place_at(&s,p,1,10*1024+830,10*1024+790,50,50,128,&cash,0));
  CHECK(s.count==2&&cash==90);CHECK(s.lamps[0].row==s.lamps[1].row&&s.lamps[0].col==s.lamps[1].col);
  CHECK(lamps_world_row(&s.lamps[0])==10*1024+80);CHECK(lamps_world_col(&s.lamps[1])==10*1024+790);
  CHECK(!lamps_place_at(&s,p,0,10*1024+81,10*1024+111,50,50,128,&cash,0));CHECK(cash==90);
  CHECK(lamps_save(&s,save,50,50));CHECK(lamps_load(&read,save,50,50)==1);CHECK(!memcmp(&s,&read,sizeof s));
  CHECK(lamps_nearest(&read,10*1024+95,10*1024+112,128)==0);
  CHECK(lamps_remove_at(&read,10*1024+95,10*1024+112,128));CHECK(read.count==1);
  CHECK(lamps_world_col(&read.lamps[0])==10*1024+790);CHECK(!lamps_remove_at(&read,20*1024,20*1024,128));
  CHECK(!lamps_place_at(&s,p,0,-1,10240,50,50,128,&cash,0));
  CHECK(!lamps_place_at(&s,p,0,1023,10240,50,50,128,&cash,0));
  CHECK(!lamps_place_at(&s,p,0,49*1024,10240,50,50,128,&cash,0));
  CHECK(!lamps_place_at(&s,p,0,12000,12000,161,50,128,&cash,0));
  s.lamps[0].offset_row=512;CHECK(!lamps_save(&s,save,50,50));s.lamps[0].offset_row=-432;
  // Construct an actual v1 record from the documented 8-byte wire layout.
  LampState legacy={0};cash=100;CHECK(lamps_place(&legacy,p,0,12,13,50,50,1,&cash,0));
  CHECK(lamps_save(&legacy,save,50,50));unsigned char hdr[40],old[8];
  f=fopen(side,"rb");CHECK(f);CHECK(fread(hdr,1,40,f)==40);fclose(f);
  memcpy(old,&legacy.lamps[0],8);uint32_t one=1,eight=8,crc=fixture_crc(old,8);
  memcpy(hdr+8,&one,4);memcpy(hdr+24,&eight,4);memcpy(hdr+36,&crc,4);
  f=fopen(side,"wb");CHECK(f);CHECK(fwrite(hdr,1,40,f)==40);CHECK(fwrite(old,1,8,f)==8);fclose(f);
  CHECK(lamps_load(&read,save,50,50)==1);CHECK(read.count==1&&read.lamps[0].row==12&&read.lamps[0].col==13);
  CHECK(read.lamps[0].offset_row==0&&read.lamps[0].offset_col==0);CHECK(read.lamps[0].paid==5);
  CHECK(lamps_save(&read,save,50,50));CHECK(lamps_load(&read,save,50,50)==1);
  printf("PASS course lamps: %d checks\n",checks);return 0;
}

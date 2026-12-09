#include <stdio.h>
#include "port/text_selection.h"
static int checks;
#define CHECK(v) do{checks++;if(!(v)){printf("FAIL line %d: %s\n",__LINE__,#v);return 1;}}while(0)
#define KEY(ch,vk,shift) text_selection_key(text,&cursor,&length,&anchor,ch,vk,shift,sizeof text)
int main(void){
  char text[16]="Showcase";unsigned cursor=8,length=8;int anchor=-1;
  CHECK(KEY(0,0x24,1));CHECK(cursor==0&&anchor==8);CHECK(!strcmp(text,"Showcase"));
  CHECK(KEY('N',0,0));CHECK(!strcmp(text,"N")&&cursor==1&&length==1&&anchor==-1);
  strcpy(text,"Showcase");cursor=4;length=8;anchor=-1;
  KEY(0,0x23,1);CHECK(cursor==8&&anchor==4);KEY(8,0,0);CHECK(!strcmp(text,"Show")&&length==4);
  KEY(0,0x24,0);CHECK(cursor==0&&anchor==-1);KEY(0,0x27,1);KEY(0,0x27,1);CHECK(cursor==2&&anchor==0);
  KEY(0,0x2e,0);CHECK(!strcmp(text,"ow")&&cursor==0&&length==2);
  KEY(0,0x23,0);KEY(0,0x25,1);CHECK(cursor==1&&anchor==2);
  KEY(0,0x25,0);CHECK(cursor==1&&anchor==-1);KEY(0,0x27,1);KEY(0,0x27,0);CHECK(cursor==2&&anchor==-1);
  CHECK(!KEY(13,0,0));CHECK(!KEY(27,0,0));CHECK(!strcmp(text,"ow"));
  strcpy(text,"123456789012345");cursor=15;length=15;anchor=-1;
  KEY('X',0,0);CHECK(strlen(text)==15&&cursor==15);
  KEY(0,0x24,1);KEY('X',0,0);CHECK(!strcmp(text,"X")&&length==1&&cursor==1);
  cursor=0;KEY(8,0,0);CHECK(!strcmp(text,"X"));KEY(0,0x2e,0);CHECK(!*text&&length==0);
  KEY(0,0x25,1);CHECK(cursor==0);KEY(0,0x27,1);CHECK(cursor==0);
  printf("PASS text selection: %d editing and boundary checks\n",checks);return 0;
}

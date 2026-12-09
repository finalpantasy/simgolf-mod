#include "mods/living_club.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static int checks,fails;
#define CHECK(x,msg) do {checks++;if(!(x)){fails++;printf("FAIL line %d: %s\n",__LINE__,msg);}}while(0)
static LcWorld a,b;
static LcContent c;
static void fixture(const char *path,const char *text){FILE *f=fopen(path,"wb");CHECK(f!=NULL,"fixture opened");if(f){fputs(text,f);fclose(f);}}
static char *snapshot(LcWorld *w){JsonVal *v=lc_snapshot(w,&c);char *s=json_write_compact(v);json_free(v);return s;}
static int same_state(LcWorld *x,LcWorld *y){char *s=snapshot(x),*t=snapshot(y);int same=!strcmp(s,t);free(s);free(t);return same;}
static unsigned test_crc(const char *s){unsigned crc=~0u;while(*s){crc^=(unsigned char)*s++;for(int k=0;k<8;k++)crc=(crc>>1)^((crc&1)?0xedb88320u:0u);}return ~crc;}
static void malformed(const char *save,int mode){
  char side[1300],err[100];snprintf(side,sizeof side,"%s.living-club.json",save);
  JsonVal *root=json_load(side,err,sizeof err),*state=json_get(root,"state"),*people=json_get(state,"people"),*p=people->items[0];
  switch(mode){
    case 0:json_push(people,json_clone(p));break;
    case 1:json_set(p,"visits",json_num(-1));break;
    case 2:json_set(p,"confidence",json_num(101));break;
    case 3:json_set(p,"persona",json_str("unknown_future_persona"));break;
    case 4:json_set(p,"arc",json_str("unknown_future_story"));break;
    case 5:json_set(p,"arc_partner",json_num(LC_PROFILES));break;
    case 6:json_set(p,"hashes",json_new(JS_ARR));break;
    case 7:json_set(p,"stage",json_num(99));break;
    case 8:json_set(p,"arc_progress_visit",json_num(1000001));break;
    case 9:json_set(p,"arc_setback_visit",json_num(-1));break;
    case 10:json_set(p,"last_line_hash",json_num(-1));break;
    case 11:json_del(p,"arc_progress_visit");json_del(p,"arc_setback_visit");json_del(p,"last_line_hash");break;
  }
  char *payload=json_write_compact(state);json_set(root,"payload_crc",json_num(test_crc(payload)));free(payload);
  char *text=json_write_compact(root);fixture(side,text);free(text);json_free(root);
}
static LcContext ctx(int id,int partner,int event,int hole){LcContext x={id,partner,31,hole,event,"Alex","Sam"};return x;}
int main(int argc,char **argv){
  if(argc!=3)return 3;char err[1400],out[LC_TEXT],last[LC_TEXT],path[1200],other[1200],side[1300];
  CHECK(lc_content_load(&c,argv[1],err,sizeof err),"production content validates");if(!c.root){puts(err);return 1;}
  CHECK(c.personas->len==25,"25 personas");CHECK(c.stories->len==12,"12 story arcs");
  lc_reset(&a,c.seed);lc_reset(&b,c.seed);
  CHECK(!lc_person(&a,&c,-1,0)&&!lc_person(&a,&c,LC_PROFILES,0),"invalid ids rejected");
  int counts[25]={0};
  for(int id=0;id<LC_PROFILES;id++){
    LcPerson *p=lc_person(&a,&c,id,id%32),*q=lc_person(&b,&c,id,id%32);
    CHECK(p&&q&&p->persona==q->persona,"identity reproducible");CHECK(p->traits==id%32,"all original trait masks preserved");counts[p->persona]++;
  }
  for(int i=0;i<25;i++)CHECK(counts[i]>0,"every archetype reachable");
  LcPerson *p=&a.people[0];int original=p->persona;lc_person(&a,&c,0,0);CHECK(p->persona==original&&p->traits==0,"trait editing preserves identity");
  lc_reset(&a,c.seed);lc_reset(&b,c.seed);
  // Identical play produces identical histories without touching simulation RNG.
  int events[]={1,3,13,11,21,18,32,51,29};
  for(int visit=0;visit<18;visit++){
    LcContext x=ctx(7,8,61,1);lc_visit(&a,&c,&x,out,sizeof out);lc_visit(&b,&c,&x,last,sizeof last);
    CHECK(!strcmp(out,last),"visit replay deterministic");
    for(int j=0;j<27;j++){x.event=events[j%9];x.hole=1+j%6;lc_event(&a,&c,&x,out,sizeof out);lc_event(&b,&c,&x,last,sizeof last);CHECK(!strcmp(out,last),"event replay deterministic");CHECK(strlen(out)<LC_TEXT,"bounded dialogue");CHECK(!strchr(out,'{'),"all tokens expanded");}
    lc_leave(&a,&c,7,80-visit,1);lc_leave(&b,&c,7,80-visit,1);
  }
  CHECK(!memcmp(&a,&b,sizeof a),"full deterministic state");p=&a.people[7];
  CHECK(p->visits==18&&p->rounds==18&&p->completed==18&&p->best_round==63,"real round history");
  CHECK(p->endings>0,"multi-visit stories resolve");CHECK(p->nemesis>0&&p->favorite>0,"hole memories exist");
  char *before=snapshot(&a);for(int i=0;i<100;i++){lc_summary(&c,p,out,sizeof out);lc_persona_name(&c,p);}char *after=snapshot(&a);
  CHECK(!strcmp(before,after),"100 redraw queries cannot mutate story");free(before);free(after);
  // Adjacent repeated lines are prohibited, including after many visits.
  lc_reset(&a,c.seed);LcContext x=ctx(4,-1,61,1);*last=0;
  for(int v=0;v<30;v++){lc_visit(&a,&c,&x,out,sizeof out);if(v>1)CHECK(strcmp(out,last)!=0,"return chatter does not repeat consecutively");snprintf(last,sizeof last,"%s",out);}
  x.event=50;before=snapshot(&a);lc_event(&a,&c,&x,out,sizeof out);after=snapshot(&a);
  CHECK(!*out&&!strcmp(before,after),"vanilla paired stories untouched");free(before);free(after);
  // Bind a real pair story to its participant, not whoever happens to join next.
  x.partner=8;lc_visit(&a,&c,&x,out,sizeof out);lc_visit(&a,&c,&x,out,sizeof out);
  p=&a.people[4];p->arc=2;p->stage=1;p->arc_visit=p->visits;p->arc_partner=8;p->arc_good=0;
  x.partner=9;x.event=61;lc_visit(&a,&c,&x,out,sizeof out);x.event=1;lc_event(&a,&c,&x,out,sizeof out);
  CHECK(p->arc_good==0,"different partner cannot advance pair story");
  x.partner=8;x.event=61;lc_visit(&a,&c,&x,out,sizeof out);x.event=1;lc_event(&a,&c,&x,out,sizeof out);CHECK(p->arc_good==1,"original partner advances own story");
  // An unfinished full round cannot fabricate a personal best.
  lc_leave(&a,&c,4,2,0);CHECK(p->best_round==0&&p->completed==0,"incomplete round has no score award");
  snprintf(path,sizeof path,"%s/living-a.sve",argv[2]);snprintf(other,sizeof other,"%s/living-b.sve",argv[2]);
  fixture(path,"synthetic save A");fixture(other,"different synthetic save B");
  CHECK(lc_save(&a,&c,path,err,sizeof err),"save sidecar");CHECK(lc_load(&b,&c,path,err,sizeof err),"reload sidecar");
  CHECK(same_state(&a,&b),"all visits, bonds, stories and nonrepeat state restored");
  x.event=3;lc_event(&a,&c,&x,out,sizeof out);lc_event(&b,&c,&x,last,sizeof last);CHECK(!strcmp(out,last)&&same_state(&a,&b),"reload continues the same next branch");
  // Save As preserves history and binds it to the target bytes.
  CHECK(lc_save(&a,&c,other,err,sizeof err)&&lc_load(&b,&c,other,err,sizeof err),"save as");
  CHECK(same_state(&a,&b),"save as retains state");
  for(int mode=0;mode<11;mode++){
    CHECK(lc_save(&a,&c,other,err,sizeof err),"prepare valid history for malformed state");
    malformed(other,mode);CHECK(!lc_load(&b,&c,other,err,sizeof err),"valid checksum cannot hide malformed state");
    CHECK(!b.people[4].used,"malformed state rejected transactionally");
  }
  fixture(path,"changed original save");CHECK(!lc_load(&b,&c,path,err,sizeof err),"stale sidecar rejected");CHECK(!b.people[4].used,"stale history starts clean");
  snprintf(side,sizeof side,"%s.living-club.json",other);fixture(side,"{broken");CHECK(!lc_load(&b,&c,other,err,sizeof err),"corrupt JSON rejected");
  CHECK(!b.people[4].used,"corruption never leaks another course");
  fixture(side,"{\"format\":\"simgolf-living-club\",\"version\":99}");CHECK(!lc_load(&b,&c,other,err,sizeof err),"unknown version rejected");
  snprintf(other,sizeof other,"%s/legacy-living.sve",argv[2]);fixture(other,"legacy");CHECK(!lc_load(&b,&c,other,err,sizeof err)&&!b.people[4].used,"legacy starts clean");
  // A complete success requires return visits, even after hundreds of good shots.
  lc_reset(&a,c.seed);x=ctx(1,-1,61,1);lc_visit(&a,&c,&x,out,sizeof out);x.event=1;
  for(int i=0;i<200;i++)lc_event(&a,&c,&x,out,sizeof out);
  CHECK(a.people[1].endings==0,"one visit cannot exhaust a multi-visit story");
  CHECK(a.people[1].confidence<=100&&a.people[1].resolve<=100,"bounded dispositions");
  // Exercise each production arc's branch predicates and distinct-visit gates.
  for(int arc=0;arc<c.stories->len;arc++){
    lc_reset(&a,c.seed);x=ctx(6,8,61,7);lc_visit(&a,&c,&x,out,sizeof out);lc_visit(&a,&c,&x,out,sizeof out);
    p=&a.people[6];p->arc=arc;p->stage=1;p->arc_visit=p->visits;p->arc_partner=8;p->arc_hole=p->nemesis=7;
    const char *trigger=json_get(c.stories->items[arc],"trigger")->s;
    int progress=!strcmp(trigger,"scenery")?11:!strcmp(trigger,"practice")?51:!strcmp(trigger,"strategy")?32:!strcmp(trigger,"comfort")?18:1;
    int goal=(int)json_get(c.stories->items[arc],"goal")->n;
    for(int visit=0;visit<goal;visit++){
      x.event=61;lc_visit(&a,&c,&x,out,sizeof out);x.event=progress;
      int prior=p->arc_good;
      for(int j=0;j<5;j++)lc_event(&a,&c,&x,out,sizeof out);
      CHECK(p->arc_good==prior+1,"five matching events earn one story beat per visit");
    }
    CHECK(p->stage==4&&p->endings==1,"each story has an earned multi-visit ending");
    // A subsequent story can suffer a setback without falsely resolving.
    p->arc=arc;p->stage=2;p->arc_visit=p->visits-1;p->arc_bad=p->arc_good=0;p->arc_setbacks=p->arc_setback_visit=0;
    x.event=61;lc_visit(&a,&c,&x,out,sizeof out);
    x.event=3;for(int j=0;j<3;j++)lc_event(&a,&c,&x,out,sizeof out);
    CHECK(p->stage==5&&p->setbacks>0,"each story supports setbacks");
  }
  lc_reset(&a,c.seed);x=ctx(6,8,61,7);lc_visit(&a,&c,&x,out,sizeof out);
  p=&a.people[6];p->arc=2;p->stage=1;p->arc_visit=p->visits;p->arc_partner=8;
  x.partner=9;for(int v=0;v<5;v++)lc_visit(&a,&c,&x,out,sizeof out);
  CHECK(p->stage==4&&p->ending_kind==2,"missing partner gets an honest closure instead of a stuck story");
  CHECK(!strstr(out,"won")&&!strstr(out,"best"),"acceptance ending does not invent a victory");
  lc_reset(&a,c.seed);x=ctx(6,8,61,7);lc_visit(&a,&c,&x,out,sizeof out);
  p=&a.people[6];p->arc=0;p->stage=2;p->arc_visit=0;p->arc_setbacks=2;
  x.event=3;for(int k=0;k<3;k++)lc_event(&a,&c,&x,out,sizeof out);
  CHECK(p->stage==4&&p->ending_kind==2,"repeated setbacks have an alternative ending");
  // A bad/good ping-pong within one round cannot exhaust an entire story.
  lc_reset(&a,c.seed);x=ctx(6,8,61,7);lc_visit(&a,&c,&x,out,sizeof out);lc_visit(&a,&c,&x,out,sizeof out);
  p=&a.people[6];p->arc=0;p->stage=2;p->arc_visit=1;
  for(int k=0;k<100;k++){x.event=k%4==0?1:3;lc_event(&a,&c,&x,out,sizeof out);}
  lc_leave(&a,&c,6,0,0);
  CHECK(p->endings==0&&p->arc_setbacks==1&&p->arc_good==1,"one round permits only one progress and one setback including departure");
  // A troublesome-hole story stays bound even when another hole becomes worse.
  p->arc=11;p->stage=2;p->arc_visit=1;p->arc_progress_visit=0;p->arc_good=0;p->arc_hole=7;p->nemesis=8;
  x.event=1;x.hole=7;lc_event(&a,&c,&x,out,sizeof out);
  CHECK(p->arc_good==1,"original story hole advances after nemesis ranking changes");
  p->arc_setbacks=p->arc_setback_visit=0;p->visit_good=10;p->visit_bad=0;
  x.event=3;for(int k=0;k<3;k++)lc_event(&a,&c,&x,out,sizeof out);
  CHECK(p->arc_setbacks==0,"three mistakes do not label an otherwise strong round a setback");
  // Every persona/event/original sign, including outlying original magnitudes.
  for(int persona=0;persona<25;persona++)for(int event=0;event<LC_EVENTS;event++)for(int value=-10;value<=10;value++){
    p->persona=persona;p->seen[event]=4;int r=lc_reaction(&c,p,event,value);
    CHECK(abs(r-value)<=1,"mood modifier never exceeds one point");
    CHECK(value==0?r==0:value<0?r<0:r>0,"mood sign and neutral events preserved");
    p->seen[event]=3;CHECK(lc_reaction(&c,p,event,value)==value,"three of four occurrences retain exact original reaction");
  }
  p->persona=0;x.event=55;int confidence=p->confidence;
  for(int k=0;k<100;k++)lc_event(&a,&c,&x,out,sizeof out);
  CHECK(p->confidence==confidence,"neutral shot setup cannot farm confidence");
  // Alternating IDs from the same bank also avoid adjacent repeated chatter.
  *last=0;for(int k=0;k<100;k++){
    x.event=k%2?55:56;lc_event(&a,&c,&x,out,sizeof out);
    if(k)CHECK(strcmp(last,out)!=0,"different event IDs cannot repeat adjacent text");
    snprintf(last,sizeof last,"%s",out);
  }
  fixture(other,"balance save");CHECK(lc_save(&a,&c,other,err,sizeof err)&&lc_load(&b,&c,other,err,sizeof err),"balance counters reload");
  CHECK(same_state(&a,&b),"per-visit limits and cross-event chatter history persist");
  malformed(other,11);CHECK(lc_load(&b,&c,other,err,sizeof err),"earlier version-1 companion remains readable");
  CHECK(b.people[6].arc_progress_visit==b.people[6].visits&&b.people[6].arc_setback_visit==b.people[6].visits,"older mid-round histories conservatively reserve current visit");
  lc_content_free(&c);printf("Living Club: %d checks, %d failures\n",checks,fails);return fails?1:0;
}

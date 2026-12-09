// Scenario driver uses the shipped narrative and mood rules, not a parallel model.
#include "mods/living_club.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
static LcWorld world;
static unsigned rng;
static unsigned roll(unsigned n){rng^=rng<<13;rng^=rng>>17;rng^=rng<<5;return rng%n;}
int main(int argc,char **argv){
  if(argc!=3)return 3;
  LcContent c;char err[1000],out[LC_TEXT],last[LC_TEXT];
  if(!lc_content_load(&c,argv[1],err,sizeof err)){puts(err);return 1;}
  JsonVal *table=json_load("data/tables/thought_events.json",err,sizeof err);
  JsonVal *rows=json_get(json_get(table,"x-table"),"rows");int original_mood[LC_EVENTS]={0};
  if(!rows || rows->type!=JS_ARR)return 1;
  for(int i=0;i<rows->len;i++){
    JsonVal *e=json_get(rows->items[i],"event"),*m=json_get(rows->items[i],"mood");
    if(json_is_int(e)&&e->n>=0&&e->n<LC_EVENTS&&json_is_int(m))original_mood[(int)e->n]=(int)m->n;
  }
  FILE *f=fopen(argv[2],"w");if(!f)return 1;
  fprintf(f,"seed,persona,traits,policy,starts,success,closure,total_age,max_age,open_age,mood_delta,events,zero_changed,repeat,confidence,resolve,arc_mask\n");
  // Novice, typical, skilled, impatient/early-leaving, repetition exploit.
  const int streams[5][16]={
    {3,3,13,2,1,11,21,18,32,3,29,3,51,26,3,1},
    {1,3,11,29,32,18,13,21,1,3,39,25,51,2,22,55},
    {1,29,32,1,11,51,18,29,1,22,33,39,1,3,55,56},
    {21,3,21,13,26,3,21,18,3,21,3,11,21,3,13,21},
    {16,17,55,56,16,17,55,56,16,17,55,56,16,17,55,56}};
  const int masks[]={0,31,1,2,4,8,16,21};
  for(int seed=1;seed<=24;seed++)for(int persona=0;persona<25;persona++)for(int t=0;t<8;t++)for(int policy=0;policy<5;policy++){
    lc_reset(&world,265443u+(unsigned)seed*997u);rng=(unsigned)seed*1234567u+19u;
    LcPerson *p=lc_person(&world,&c,7,masks[t]);p->persona=persona;
    int starts=0,success=0,closure=0,total_age=0,max_age=0,started=0,mood=0,events=0,zero=0,repeats=0,arc_mask=0;
    *last=0;
    for(int visit=1;visit<=32;visit++){
      // Stable pairs, changing pairs, and a missing partner on held-out visits.
      int partner=t%3==0?8:t%3==1?8+visit%5:(visit<8?8:-1);
      LcContext x={7,partner,masks[t],1,61,"Alex","Sam"};
      int old=p->endings;lc_visit(&world,&c,&x,out,sizeof out);
      snprintf(last,sizeof last,"%s",out);
      if(p->endings>old){closure++;int age=visit-started;total_age+=age;if(age>max_age)max_age=age;}
      int count=policy==3?8:24;
      for(int k=0;k<count;k++){
        x.hole=1+(int)roll(9);x.event=streams[policy][roll(16)];
        int old_arc=p->arc,old_end=p->endings,old_stage=p->stage;
        lc_event(&world,&c,&x,out,sizeof out);
        if(p->arc>=0 && (old_arc<0 || (old_stage==4 && p->stage==1))){starts++;started=visit;arc_mask|=1<<p->arc;}
        if(p->endings>old_end){if(p->ending_kind==1)success++;else closure++;int age=visit-started;total_age+=age;if(age>max_age)max_age=age;}
        int original=original_mood[x.event];
        // Native emission returns before the modifier for neutral event IDs >47.
        // Remaining values are pre-dampening deltas, not final clamped mood.
        int reaction=!original&&x.event>47?original:lc_reaction(&c,p,x.event,original);
        mood+=reaction-original;zero+=!original&&reaction!=0;events++;
        if(*last && !strcmp(last,out))repeats++;snprintf(last,sizeof last,"%s",out);
      }
      old=p->endings;lc_leave(&world,&c,7,policy==2?70:90,policy!=3);
      if(p->endings>old){closure++;int age=visit-started;total_age+=age;if(age>max_age)max_age=age;}
    }
    fprintf(f,"%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d\n",seed,persona,masks[t],policy,starts,success,closure,total_age,max_age,p->stage!=4&&p->arc>=0?32-started:0,mood,events,zero,repeats,p->confidence,p->resolve,arc_mask);
  }
  fclose(f);json_free(table);lc_content_free(&c);puts("Living Club balance: 24000 trajectories, 768000 visits");return 0;
}

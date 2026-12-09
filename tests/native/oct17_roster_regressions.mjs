// Source-bound downstream fixture. Calls original visitor creation and palette
// routines in a private, hidden, muted native game. Does not award hole ratings.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
const root=path.resolve(import.meta.dirname,'../..');
const profileOnly=process.argv.includes('--profile-only');
const out=path.join(root,profileOnly?'build/oct17-profile':'build/oct17-native');fs.mkdirSync(out,{recursive:true});
if(!process.env.GAMELOCK_SLOT)throw Error('Shared game lease required');
const instances=new Instances(root),results={checks:[],samples:{},captures:[]};let inst;
const check=(ok,name)=>{results.checks.push({ok,name});if(!ok)throw Error(name);};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const hash=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const sources=['port/src/port/golf/roster.c','port/src/port/golf/clothing_palette.c',
 'port/src/port/ui/ui_pages.c','port/src/port/ui/ui_golfers.c','port/tools/translate/golf.roster.json'];
results.identity={exe:hash(root+'/build/native/golf.exe'),sources:Object.fromEntries(sources.map(p=>[p,hash(root+'/'+p)]))};
const watchdog=setTimeout(async()=>{await instances.stopAll();process.exit(1);},540000);
try{
 inst=await instances.launch({gameDir:root+'/build/native_run/game',
  mods:'[ui]\nfrontend=original\ndialogs=frosted_mint\nreports=frosted_mint\ngolfers=frosted_mint\nhud=frosted_mint\n[gameplay]\nnew_roster=1\n',
  env:{SIMGOLF_FRONTEND:'original',SIMGOLF_MUTE:'1',SIMGOLF_DIALOGS:'frosted_mint',SIMGOLF_REPORTS:'frosted_mint',
   SIMGOLF_GOLFERS_LOG:'1',SIMGOLF_REPORTS_LOG:'1',SIMGOLF_REPORTS_DUMP:'texts',SIMGOLF_SEED:'12345',
   SIMGOLF_DISPLAY:'display=windowed;window=1920x1080;render=1920x1080'}});
 const b=inst.bridge,ui=new UI(inst,new Symbols(root+'/data/symbols.json'));
 const peek=async(addr,type='i32',extra={})=>(await b.request('peek',{addr,type,...extra})).value;
 const poke=(addr,type,value)=>b.request('poke',{addr,type,value});
 const call=async(addr,args)=>(await b.request('call',{addr,args})).result;
 const mod=(key,value)=>b.request('mods_set',{key,value:String(value)});
 await instances.waitTitle(inst);await ui.newGame('standard','hard');await b.request('pause');
 // Logical aliases cover only the old image interval. Resolve the bank once
 // before adding an extended profile offset beyond that interval.
 const peopleBase=(await b.request('peek',{addr:0x4d6088,type:'u8'})).addr;
 for(const enabled of (profileOnly?[]:[1,0])){
  await mod('fixes.roster_skill_groups',enabled);const samples=[];
  for(let i=0;i<350;i++){
   const slot=await call(0x421bc0,[0]);if(slot<0||slot>=152)continue;
   const profile=await peek(0x57956e+slot*256,'i16'),mask=await peek(0x5794d1+slot*256,'u8');
   if(profile>=84&&profile<109)samples.push({slot,profile,mask});
   // Compare a stored authored outfit with the palette actually composed.
   if(i<20 || (profile>=84&&profile<109)){
    await call(0x462020,[slot]);const person=peopleBase+profile*560;
    const sex=await call(0x46c940,[slot]),offset=sex?0:139;
    const palette=await peek(0x81ca14,'u32');check(palette>0,'working palette exists');
    const shirt=await peek(person+36,'u8'),src=await peek(0x81ca6c+(shirt+offset)*88,'u32');
    check(src>0,`shirt source exists: slot ${slot} profile ${profile} sex ${sex} shirt ${shirt} offset ${offset} palette ${palette}`);
    const actual=await peek(palette+12,'u8',{count:80}),expected=await peek(src+12,'u8',{count:80});
    check(actual.every((v,n)=>n%4===3||v===expected[n]),`live shirt palette profile ${profile}, mode ${enabled}`);
   }
   // These are isolated arrivals, not a played round. Release the waiting
   // visitor after observing it; vanilla otherwise caps the waiting queue
   // by profile % 19 and prevents the fixture sampling the full cast.
   await poke(0x5794d9+slot*256,'i8',0);
  }
  results.samples[enabled]=samples;
  const identities=new Set(samples.map(x=>x.profile));
  check(identities.size>=15,`mode ${enabled} samples at least 15 added ordinary identities (${identities.size})`);
  check(samples.every(x=>(enabled?[3,5,6,7]:[1,2,4]).includes(x.mask)),`mode ${enabled} uses the expected original/legacy skill groups`);
 }
 await mod('fixes.roster_skill_groups',1);
 // This is a display fixture, not earned skill progress. The original profile
 // formats each byte as level*10 before the native bar receives it.
 for(const [i,v] of [1,3,10,12,0,2,5,8,0,0].entries())await poke(0x5a5a04+i,'u8',v);
 await poke(0x5794d0,'u8',0x20);await poke(0x57956e,'i16',0);
 // Modal calls must return the bridge before entering their own event loop.
 await b.request('call',{addr:0x4385d0,args:[0,0],async:1});
 await b.request('resume');
 for(let i=0;i<80;i++){
  if(fs.readFileSync(inst.log,'utf8').includes('reports: layout kind 30 '))break;
  await sleep(100);
 }
 check(fs.readFileSync(inst.log,'utf8').includes('reports: layout kind 30 '),'actual pro profile opens');
 await sleep(400);
 // This modal presents its own frames. Asking the paused course counter for
 // fresh frames deadlocks its caller; inspect the already presented native UI.
 await instances.screenshot(inst,out+'/pro-bars.png',0,true);results.captures.push(out+'/pro-bars.png');
 const layout=fs.readFileSync(inst.log,'utf8').split(/\r?\n/).filter(x=>x.includes('reports: layout kind 30 ')).pop();
 const done=/ done (\d+),(\d+)/.exec(layout);check(!!done,'profile Done has a real native window target');
 await b.request('wclick',{x:+done[1],y:+done[2]});
 console.log(`PASS ${results.checks.length} native checks; visitor modes ${Object.keys(results.samples).join(',')}`);
}finally{
 clearTimeout(watchdog);await instances.stopAll();
 fs.writeFileSync(out+'/result.json',JSON.stringify(results,null,2));
}

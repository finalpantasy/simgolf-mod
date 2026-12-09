// Real native game on a private muted desktop. Natural-play observations and
// deliberately invoked production functions are reported separately.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { Instances } from '../../tools/mcp/simgolf/lib/instances.js';
import { UI } from '../../tools/mcp/simgolf/lib/ui.js';
import { Symbols } from '../../tools/mcp/simgolf/lib/symbols.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const dir=path.join(root,'build/evidence/living-club');fs.mkdirSync(dir,{recursive:true});
const instances=new Instances(root),symbols=new Symbols(path.join(root,'data/symbols.json'));
const delay=ms=>new Promise(r=>setTimeout(r,ms));
let checks=0;const check=(x,msg)=>{assert.ok(x,msg);checks++;console.log(`ok ${msg}`);};
let inst;
async function launch(extra={}) {
  inst=await instances.launch({gameDir:path.join(root,'build/native_run/game'),
    env:{SIMGOLF_FRONTEND:'original',SIMGOLF_DIALOGS:'frosted_mint',SIMGOLF_GOLFERS_LOG:'1',SIMGOLF_DISPLAY:'display=windowed;window=1920x1080;render=1920x1080',...extra},
    mods:'[golfers]\nlog=1\n[ui]\ndialogs=original\n'});
  await instances.waitTitle(inst);return new UI(inst,symbols);
}
const status=async()=> (await inst.bridge.request('living_club')).club;
try {
  let ui=await launch({SIMGOLF_DIALOGS:'original'}),B=inst.bridge;
  check((await status()).enabled,'Living Club enabled in actual native build');
  await ui.load(path.join(root,'build/native_run/game/Saved Games/Showcase Resort.sve'));
  await B.request('speed',{speed:1,turbo:0});
  const normal=[];
  for(let frame=0;frame<6;frame++){
    await delay(2000);
    await instances.screenshot(inst,path.join(dir,`normal-speed-${frame}.png`),2,true);
    normal.push({ms:frame*2000+2000,tick:await symbols.read(B,'tick'),club:await status()});
  }
  fs.writeFileSync(path.join(dir,'normal-speed.json'),JSON.stringify(normal,null,2));
  check(normal.at(-1).tick>normal[0].tick,'normal-speed play advances while captured for twelve seconds');
  const natural=await status();fs.writeFileSync(path.join(dir,'natural-play.json'),JSON.stringify(natural,null,2));
  check(natural.people.length>0,'natural play creates golfer identities');
  check(natural.people.some(p=>p.seen.some(n=>n>0)),'natural play emits real narrative events');
  await symbols.write(B,'paused_in_game',1);await delay(800);
  // Reading reports and repeated status calls must never advance narrative.
  const before=JSON.stringify(await status());for(let i=0;i<30;i++)await status();
  check(JSON.stringify(await status())===before,'30 readbacks leave visits and stories unchanged');
  const bytes=Buffer.from((await B.request('peek',{addr:0x5794b8,type:'bytes',len:152*256})).value,'hex');
  const slots=[];for(let i=0;i<152;i++){const hole=bytes.readInt8(i*256+0x21),profile=bytes.readInt16LE(i*256+0xb6);if(hole>0&&hole<19&&profile>=0&&profile<75)slots.push({slot:i,hole,profile});}
  check(slots.length>0,'real golfers present for production-hook tests');
  const actor=slots[0],base=0x5794b8+actor.slot*256;
  const person=s=>(s.people.find(p=>p.id===actor.profile));
  const initial=person(await status());check(initial,'selected natural actor has a persistent identity');
  const mood=async()=> (await B.request('peek',{addr:0x57955c+actor.slot*256,type:'i16'})).value;
  const beforeNeutral=await mood();
  for(let k=0;k<8;k++)await B.request('call',{addr:0x467a00,args:[actor.slot,16,0]});
  const neutral=person(await status());
  check(await mood()===beforeNeutral,'eight genuine neutral comments do not create mood rewards');
  check(neutral.confidence===initial.confidence,'eight genuine neutral comments do not farm confidence');
  check(neutral.arc_good-initial.arc_good<=1,'repeated native comments cannot rush multiple progress beats in one visit');
  // Invoke the exact original thought function, without editing mood/score/traits.
  await B.request('call',{addr:0x467a00,args:[actor.slot,3,0]});
  const emitted=person(await status());check(emitted.serial===neutral.serial+1,'one emitted thought records exactly one event');
  const stamp=actor.hole*11+bytes.readInt8(actor.slot*256+0x22);
  await B.request('poke',{addr:0x51a068,type:'u8',value:0});
  await B.request('call',{addr:0x469b00,args:[3,0,stamp,actor.slot]});
  const line=(await B.request('peek',{addr:0x51a068,type:'str',len:600})).value;
  const logged=fs.readFileSync(inst.log,'utf8').split(/\r?\n/).filter(s=>s.startsWith(`living-club: event profile ${actor.profile} `)).at(-1)?.split(': ').slice(2).join(': ');
  check(line.length>0 && line.includes(logged),'original bubble builder returns the exact observed contextual dialogue');
  fs.writeFileSync(path.join(dir,'native-line.txt'),line+'\n');
  const unchanged=JSON.stringify(await status());
  for(let i=0;i<10;i++){await B.request('poke',{addr:0x51a068,type:'u8',value:0});await B.request('call',{addr:0x469b00,args:[3,0,stamp,actor.slot]});}
  check(JSON.stringify(await status())===unchanged,'ten real sentence-builder calls cannot progress stories');
  // Selection is the original card's state, used as a focused UI fixture.
  await B.request('poke',{addr:0x53df54,type:'i32',value:actor.slot+1});await delay(1000);
  await instances.screenshot(inst,path.join(dir,'native-personality-card.png'),2,true);
  const diary=fs.readFileSync(inst.log,'utf8').matchAll(/golfers: club diary centre (\d+) (\d+) layout (\d+)/g);
  const point=[...diary].at(-1);check(point,'native card offers Club diary');
  await B.request('wclick',{x:Number(point[1]),y:Number(point[2])});await delay(900);
  check(/golfers: club diary centre \d+ \d+ layout 2/.test(fs.readFileSync(inst.log,'utf8')),'real mouse click opens persistent diary');
  await instances.screenshot(inst,path.join(dir,'native-club-diary.png'),2,true);
  await B.request('key',{name:'Escape'});await delay(700);
  await symbols.write(B,'paused_in_game',0);
  const saved=await ui.save('Living Club Continuity');
  const side=JSON.parse(fs.readFileSync(saved.saved+'.living-club.json','utf8'));
  check(side.format==='simgolf-living-club'&&side.state.people.length>0,'native save writes versioned history companion');
  const savedPerson=side.state.people.find(p=>p.id===actor.profile);check(savedPerson,'native save contains selected golfer');
  fs.copyFileSync(saved.saved,path.join(dir,'continuity.sve'));
  for(const suffix of ['.living-club.json','.mods.toml','.camera-tiles'])fs.copyFileSync(saved.saved+suffix,path.join(dir,'continuity.sve')+suffix);
  await instances.stop(inst.id);
  ui=await launch({SIMGOLF_DIALOGS:'original'});B=inst.bridge;
  await ui.load(path.join(dir,'continuity.sve'));
  await symbols.write(B,'paused_in_game',1);await delay(500);
  const reloaded=person(await status());
  check(reloaded?.visits===savedPerson.visits,'load resumes the existing visit instead of inventing another');
  check(reloaded?.persona===savedPerson.persona&&reloaded?.arc===savedPerson.arc,'load preserves personality and active story');
  check(reloaded?.serial>=savedPerson.serial,'load retains observed event history');
  const snap=await status();await B.request('mods_set',{key:'golfers.living',value:'0'});
  await B.request('call',{addr:0x467a00,args:[actor.slot,3,0]});
  const off=await status();check(!off.enabled,'original behavior switch takes effect live');
  check(JSON.stringify(off.people)===JSON.stringify(snap.people),'disabled expansion does not mutate histories');
  await instances.stop(inst.id);
  ui=await launch({SIMGOLF_PROFILE:'vanilla',SIMGOLF_DIALOGS:'original'});
  check(!(await status()).enabled,'vanilla profile remains original');
  console.log(`Living Club native: ${checks} checks, 0 failures`);
  fs.writeFileSync(path.join(dir,'native-result.json'),JSON.stringify({checks,passed:true,naturalProfiles:natural.people.length,line},null,2));
} finally { await instances.stopAll(); }

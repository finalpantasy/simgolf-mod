// Hidden native downstream fixtures. Uses actual report controls, not earned progress.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
const root=process.cwd(),out=path.join(root,'build/oct17-remaining');fs.mkdirSync(out,{recursive:true});
if(!process.env.GAMELOCK_SLOT)throw Error('Shared native game lease required');
const games=new Instances(root),wait=ms=>new Promise(r=>setTimeout(r,ms));let game;
const result={checks:[],captures:[],exe:crypto.createHash('sha256').update(fs.readFileSync('build/native/golf.exe')).digest('hex')};
const check=(ok,name)=>{result.checks.push({ok,name});assert.ok(ok,name);};
const watchdog=setTimeout(async()=>{await games.stopAll();process.exit(1);},540000);
try {
 game=await games.launch({gameDir:root+'/build/native_run/game',mods:'[ui]\nfrontend=original\nhud=frosted_mint\nreports=frosted_mint\ndialogs=original\ngolfers=frosted_mint\n[environment]\nenabled=0\n',
  env:{SIMGOLF_FRONTEND:'original',SIMGOLF_DIALOGS:'frosted_mint',SIMGOLF_REPORTS:'frosted_mint',SIMGOLF_REPORTS_LOG:'1',SIMGOLF_REPORTS_DUMP:'texts',SIMGOLF_GOLFERS_LOG:'1',SIMGOLF_SEED:'12345',SIMGOLF_DISPLAY:'render=1920x1080;window=1920x1080;fps=30;vsync=0'}});
 const b=game.bridge,ui=new UI(game,new Symbols(root+'/data/symbols.json'));
 const pk=async(addr,type='i32')=>(await b.request('peek',{addr,type})).value;
 const put=(addr,type,value)=>b.request('poke',{addr,type,value});
 const log=()=>fs.readFileSync(game.log,'utf8');
 const until=async(fn,label)=>{for(let i=0;i<150;i++){if(fn())return;await wait(100);}throw Error('Timed out: '+label);};
 const shot=async name=>{await wait(500);await games.screenshot(game,out+'/'+name+'.png',0,true);result.captures.push(name+'.png');};
 const key=async name=>{await b.request('keydown',{name});await b.request('keyup',{name});await wait(500);};
 await games.waitTitle(game);await ui.newGame('standard','hard');await b.request('pause');
 result.initialLandmarkMask=await pk(0x543cfc);result.initialFlags=await pk(0x59e7b8);result.difficulty=await pk(0x822c88);
 result.property=await pk(0x59bf90);
 // courseActionMenu 0x0046f550 grants the purchased site's own landmark.
 check(result.initialLandmarkMask===(1<<result.property),'New career keeps only its purchased-site landmark: '+result.initialLandmarkMask);
 await b.request('mods_set',{key:'ui.dialogs',value:'frosted_mint'});
 await put(0x4e3db8,'i32',99);await put(0x839338,'i32',20);await put(0x4c2c9c,'i16',0);
 await b.request('call',{addr:0x46e810,args:[],async:1});await b.request('resume');
 await until(()=>log().includes('reports: layout kind 31 '),'accomplishments');await shot('accomplishments');
 let layout=log().split(/\r?\n/).filter(x=>x.includes('reports: layout kind 31 ')).pop();
 let xy=/ continue (\d+),(\d+)/.exec(layout);check(!!xy,'Board Continue has a native hit target');
 await b.request('wclick',{x:+xy[1],y:+xy[2]});await until(()=>log().includes('reports: closed 31'),'board closes');
 const easy=(await pk(0x822c88))<2;
 for(const goal of [easy?'Dogleg Right':'Challenge Hole',easy?'Dogleg Left':'Heroic Hole','Skill Upgrade'])check(log().includes(goal),'Original next goal is retained: '+goal);
 await b.request('pause');
 // Read the live relocated pool through the supported staff command.
 const staff=await b.request('staff');result.staff=staff;
 const base=staff.base ?? staff.address;check(Number.isInteger(base),'Staff pool base is exposed');
 for(const [i,job,x,y] of [[1,-2,20,20],[2,-4,30,25]]){
  const p=base+i*76;await put(p,'i32',x*1024+512);await put(p+4,'i32',y*1024+512);
  await put(p+0x10,'u8',x);await put(p+0x11,'u8',y);await put(p+0x12,'u8',1);await put(p+0x13,'i8',job);
 }
 await put(0x4d20dc,'i32',0);
 await b.request('call',{addr:0x456be0,args:[],async:1});await b.request('resume');
 await until(()=>log().includes('reports: map mode 0 staff zones 2'),'routing staff zones');await shot('routing-staff');
 layout=log().split(/\r?\n/).filter(x=>x.includes('reports: layout kind 37 ')).pop();
 xy=/ mode2 (\d+),(\d+)/.exec(layout);check(!!xy,'Aura tab has a native hit target');
 await b.request('wclick',{x:+xy[1],y:+xy[2]});
 await until(()=>log().includes('reports: map mode 1 '),'aura map');await shot('routing-aura');
 check(/map mode 1 staff zones 0 varied heat cells [1-9]/.test(log()),'Aura renders varying original tile values');
 await key('Escape');await until(()=>log().includes('reports: closed 37'),'overview closes');
 // A live paired-round fixture: original score bytes and selection route.
 await b.request('pause');
 await put(0x5a59f8,'i32',0);await put(0x5794d0,'u8',0);await put(0x5795d0,'u8',0);
 await put(0x57956e,'i16',0);await put(0x57966e,'i16',1);
 await put(0x57955a,'i16',1);await put(0x57965a,'i16',0);
 await put(0x5794d9,'i8',2);await put(0x5795d9,'i8',2);
 await put(0x5794dc,'i8',4);await put(0x5795dc,'i8',5);
 await put(0x5794da,'i8',2);await put(0x5795da,'i8',3);
 await put(0x53df54,'i32',1);await b.request('resume');await wait(600);await shot('match-card');
 check(log().includes('golfers: card of golfer 0:'),'Real selected golfer card draws the pro fixture');
 // The original title transition is triggered by its own quit-course state.
 await key('Escape');await b.request('pause');await put(0x543cfc,'i32',0x2a55);
 // Save/load mask coverage runs separately through the existing UI helper.
 result.result='PASS';console.log('PASS remaining native:',result.checks.length,'checks');
} catch(e){result.result='FAIL';result.error=String(e);throw e;}
finally{clearTimeout(watchdog);if(game&&fs.existsSync(game.log))fs.copyFileSync(game.log,out+'/game.log');fs.writeFileSync(out+'/result.json',JSON.stringify(result,null,2));await games.stopAll();}

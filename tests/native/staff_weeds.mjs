// Relocated staff member 100 covers known weeds, then its notice opens Staff.
import fs from 'node:fs';
import path from 'node:path';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
if (!process.env.GAMELOCK_SLOT) throw Error('Machine lock required');
const root=path.resolve(import.meta.dirname,'../..'), out=path.join(root,'evidence/task-104/weeds');
fs.mkdirSync(out,{recursive:true});
const instances=new Instances(root); let inst,checks=0;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const check=(ok,name)=>{checks++;console.log(`${ok?'PASS':'FAIL'}: ${name}`);if(!ok)throw Error(name);};
const watchdog=setTimeout(async()=>{await instances.stopAll();process.exit(1);},90000);
try {
 inst=await instances.launch({env:{SIMGOLF_DISPLAY:'display=windowed;window=1920x1080',SIMGOLF_FRONTEND:'original'}});
 const B=inst.bridge, S=new Symbols(path.join(root,'data/symbols.json'));
 await instances.waitTitle(inst);await new UI(inst,S).load(path.join(root,'build/task-104-fixture.sve'));
 await S.write(B,'paused_in_game',1);await B.request('pause');
 const staff=await B.request('staff'), grid=await B.request('grid'), w=grid.map_w||grid.w||50, h=grid.map_h||grid.h||50;
 check(staff.paid===100,'fixture contains 100 actual hired staff');
 const rec=staff.base+100*staff.stride;
 check((await B.request('peek',{addr:rec+0x12,type:'u8'})).value!==0,'staff member 100 is active in the relocated pool');
 for(let i=0;i<staff.capacity;i++) await B.request('poke',{addr:staff.base+i*staff.stride+0x10,type:'bytes',value:'ffff'});
 // Isolate three weed tiles on hole 18 from unrelated saved-course notices.
 for(let off=0;off<w*h*2;off+=512) await B.request('poke',{addr:0x53caf0+off,type:'bytes',value:'00'.repeat(Math.min(512,w*h*2-off))});
 await B.request('poke',{addr:rec+0x10,type:'bytes',value:'191909fc'}); // center25,25, active upgraded technician
 for(const [x,y] of [[25,25],[25,26],[26,25]]) await B.request('poke',{addr:0x53caf0+2*(x*w+y),type:'u16',value:0x812});
 const log=()=>fs.readFileSync(inst.log,'utf8');let mark=log().length;
 const wait=async(re,ms=30000)=>{const end=Date.now()+ms;while(Date.now()<end){const found=log().slice(mark).match(re);if(found)return found;await sleep(150);}return null;};
 await B.request('resume');
 check(!!await wait(/hud: weeds scan: 3 weedy tiles, 0 outside every turf zone, 1 zones/),'member 100 covers all three weeds');
 await sleep(2200);check(!/hud: weeds hole 18:/.test(log().slice(mark)),'covered weeds produce no warning');
 await instances.screenshot(inst,path.join(out,'covered.png'),3,true);
 mark=log().length;await B.request('poke',{addr:rec+0x10,type:'bytes',value:'ffff'});
 check(!!await wait(/hud: weeds scan: 3 weedy tiles, 3 outside every turf zone, 0 zones/),'moving member 100 leaves exactly three weeds uncovered');
 check(!!await wait(/hud: weeds hole 18: 3 uncovered weedy tiles, 0 turf zones/),'uncovered hole posts its weed notice');
 await instances.screenshot(inst,path.join(out,'notice.png'),3,true);
 await B.request('wclick',{x:1632,y:135});await sleep(1600);
 check(/hud: show staff/.test(log().slice(mark)),'weed notice opens the Staff page');
 await sleep(2500);check((log().slice(mark).match(/hud: weeds hole 18:/g)||[]).length===1,'one notice for this hole and month');
 console.log(`PASS: ${checks} upper-staff weed checks`);
} catch(e) {console.log('FAIL: '+e.stack);process.exitCode=1;}
finally {clearTimeout(watchdog);if(inst){fs.copyFileSync(inst.log,path.join(out,'runtime.txt'));await instances.stopAll();}}

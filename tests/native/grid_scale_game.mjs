// Verify the configuration boundary with actual allocated game arrays.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
const root=path.resolve(import.meta.dirname,'../..');
if(!process.env.GAMELOCK_SLOT)throw Error('Shared game lease required');
const ev=path.join(root,'evidence/grid-scale-native',new Date().toISOString().replaceAll(':','-'));
fs.mkdirSync(ev,{recursive:true});
const hash=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const source=hash(path.join(root,'port/src/port/golf/grid.c')),exe=hash(path.join(root,'build/native/golf.exe'));
const I=new Instances(root),S=new Symbols(path.join(root,'data/symbols.json'));
const rows=[];let failures=0,inst;
const check=(ok,message)=>{rows.push({ok:!!ok,message});console.log((ok?'PASS ':'FAIL ')+message);if(!ok)failures++;};
const timer=setTimeout(async()=>{await I.stopAll();process.exit(1)},180000);
try{
  inst=await I.launch({gameDir:path.join(root,'build/audit-game'),env:{SIMGOLF_MAP_SCALE:'1e309',
    SIMGOLF_FRONTEND:'original',SIMGOLF_MUTE:'1',SIMGOLF_DISPLAY:'display=windowed;window=1920x1080'}});
  await I.waitTitle(inst);check(true,'extreme scale reaches the real title without an allocation crash');
  let grid=await inst.bridge.request('grid');
  check(grid.w===160 && grid.h===160 && grid.arrays.length>0,'actual relocated arrays use bounded 160 by 160 dimensions');
  const ui=new UI(inst,S);await ui.load(path.join(root,'build/audit-game/Saved Games/Showcase Resort.sve'));
  grid=await inst.bridge.request('grid');check(grid.w===50 && grid.h===50,'loading an original save resizes back to its original dimensions');
  check(Number(await S.read(inst.bridge,'tick'))>0,'the loaded original course runs normally');
  await I.screenshot(inst,path.join(ev,'course.png'),3,true);
  const end=await I.stop(inst.id);inst=null;check(end.exit===0,'owned game quits cleanly');
  check(hash(path.join(root,'build/native/golf.exe'))===exe,'executable remains unchanged');
}catch(error){check(false,error.stack||String(error));}
finally{await I.stopAll();clearTimeout(timer);fs.writeFileSync(path.join(ev,'receipt.json'),JSON.stringify({source,exe,rows,failures},null,2));}
console.log(`Native map scale: ${rows.length} assertions, ${failures} failures; ${ev}`);
process.exit(failures?1:0);

// Real original employee panel on a tall, enlarged native course.
import fs from 'node:fs';import crypto from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';import {UI} from '../../tools/mcp/simgolf/lib/ui.js';import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
const root=process.cwd(),out=root+'/build/oct17-staff-circle';fs.mkdirSync(out,{recursive:true});
if(!process.env.GAMELOCK_SLOT)throw Error('Shared lease required');
const games=new Instances(root),wait=ms=>new Promise(r=>setTimeout(r,ms));let game;
const receipt={exe:crypto.createHash('sha256').update(fs.readFileSync('build/native/golf.exe')).digest('hex'),centers:[]};
const watchdog=setTimeout(async()=>{await games.stopAll();process.exit(1);},240000);
try {
 game=await games.launch({gameDir:root+'/build/native_run/game',mods:'[ui]\nfrontend=original\nhud=original\ndialogs=original\n[environment]\nenabled=0\n',env:{SIMGOLF_FRONTEND:'original',SIMGOLF_DIALOGS:'original',SIMGOLF_MAP_SCALE:'10.24',SIMGOLF_SEED:'12345',SIMGOLF_DISPLAY:'render=1280x720;window=1280x720;ui_scale=1;fps=30;vsync=0'}});
 const b=game.bridge,ui=new UI(game,new Symbols(root+'/data/symbols.json'));
 const pk=async(addr,type='i32')=>(await b.request('peek',{addr,type})).value,put=(addr,type,value)=>b.request('poke',{addr,type,value});
 await games.waitTitle(game);await ui.newGame('standard','hard');await b.request('pause');
 const grid=await b.request('grid');if(grid.w!==160)throw Error('Expected 160-tile course');
 const staff=await b.request('staff');for(let i=0;i<staff.capacity;i++)await put(staff.base+i*76+0x12,'u8',0);
 const p=staff.base+76;await put(p+0x12,'u8',1);await put(p+0x13,'i8',-4);
 await put(0x59e7b8,'u32',(await pk(0x59e7b8,'u32'))|4);
 for(const a of [0x561254,0x59ca54])await put(a,'i32',1);
 await put(0x567afc,'i32',2);await put(0x4c7aec,'i32',0);await put(0x5aa558,'i32',0);await put(0x4c2e10,'i32',-1);
 for(const tile of [20,130])for(const rotation of [0,2,4,6]) {
  await put(p,'i32',tile*1024+512);await put(p+4,'i32',tile*1024+512);await put(p+0x10,'u8',tile);await put(p+0x11,'u8',tile);
  await put(0x4c2ba0,'i32',tile);await put(0x4c2ba4,'i32',tile);await put(0x5685f4,'i32',rotation);
  await b.request('call',{addr:0x42fb90,args:[tile*1024+512,tile*1024+512,0x51a068,0x51a06c,0]});
  const center=[await pk(0x51a068),await pk(0x51a06c)];receipt.centers.push({tile,rotation,center});
  await b.request('resume');
  for(const fix of [0,1]) {
   await b.request('mods_set',{key:'fixes.staff_circle',value:String(fix)});await wait(450);
   await games.screenshot(game,out+`/tile-${tile}-rotation-${rotation}-fix-${fix}.png`,0,true);
  }
  await b.request('pause');
 }
 receipt.result='PASS';console.log('PASS native staff circle: eight ordinary/high-coordinate rotation fixtures captured');
}catch(e){receipt.result='FAIL';receipt.error=String(e);throw e;}
finally{clearTimeout(watchdog);if(game)fs.copyFileSync(game.log,out+'/game.log');fs.writeFileSync(out+'/result.json',JSON.stringify(receipt,null,2));await games.stopAll();}

import fs from 'node:fs';import path from 'node:path';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
import {tileToScreen} from '../../tools/mcp/simgolf/lib/tiles.js';
if(!process.env.GAMELOCK_SLOT)throw Error('Machine lock required');
const root=path.resolve(import.meta.dirname,'../..'),out=path.join(root,'evidence/staff-large-map');fs.mkdirSync(out,{recursive:true});
const instances=new Instances(root),sleep=ms=>new Promise(r=>setTimeout(r,ms));let inst,n=0;
const check=(v,s)=>{console.log(`${v?'PASS':'FAIL'}: ${s}`);if(!v)throw Error(s);n++};
const timer=setTimeout(async()=>{await instances.stopAll();process.exit(1)},220000);
try{
 inst=await instances.launch({env:{SIMGOLF_FRONTEND:'original',SIMGOLF_DISPLAY:'display=windowed;window=1920x1080;vsync=0;fps=60'}});
 const B=inst.bridge,S=new Symbols(path.join(root,'data/symbols.json')),ui=new UI(inst,S);
 const pk=(addr,type='i32')=>B.request('peek',{addr,type}).then(r=>r.value),po=(addr,value,type='i32')=>B.request('poke',{addr,type,value});
 await instances.waitTitle(inst);const save=process.argv[2]||path.join(root,'build/staff-large-map-fixture.sve');
 if(!fs.existsSync(save))throw Error('158-tile fixture missing: pass its save path');
 await ui.load(save);
 const grid=await B.request('grid'), flagBase=grid.arrays.find(a=>a.addr===0x53caf0).base, tilesBase=grid.arrays.find(a=>a.addr===0x5722e8).base;
 const w=grid.w;check(w===158,'actual enlarged saved course loads at158 tiles');
 await po(0x4c2ba0,84);await po(0x4c2ba4,68);await S.write(B,'paused_in_game',0);
 const beforeHire=await B.request('staff');let rowId=1;while(rowId<beforeHire.capacity&&await pk(beforeHire.base+rowId*beforeHire.stride+0x12,'u8'))rowId++;
 await B.request('call',{addr:0x40aa80,args:[],async:1});await sleep(900);await B.request('click',{x:390,y:323});
 const wait=async(fn,ms=16000)=>{const end=Date.now()+ms;while(Date.now()<end){const v=await fn();if(v)return v;await sleep(100)}return null};
 check(!!await wait(async()=>(await B.request('staff')).paid===beforeHire.paid+1),'actual hire handler creates one employee');
 await S.write(B,'paused_in_game',1);await B.request('pause');
 const st=await B.request('staff'),rec=st.base+rowId*st.stride;
 for(let i=0;i<st.capacity;i++)await B.request('poke',{addr:st.base+i*st.stride+0x10,type:'bytes',value:'ffff'});
 check(await pk(rec+0x13,'i8')===-4,'real hire initializes the groundskeeper role');
 for(let off=0;off<w*w*2;off+=512)await B.request('poke',{addr:flagBase+off,type:'bytes',value:'00'.repeat(Math.min(512,w*w*2-off))});
 const log=()=>fs.readFileSync(inst.log,'utf8');
 for(const [x,y] of [[127,126],[128,126],[126,128],[130,130]]){
  await B.request('pause');
  for(let a=x-1;a<=x+1;a++)for(let b=y-1;b<=y+1;b++){await po(tilesBase+a*w+b,4,'u8');await po(flagBase+2*(a*w+b),0,'u16')}
  await po(0x4c2ba0,x);await po(0x4c2ba4,y);await B.request('resume');await sleep(1200);
  const t=await tileToScreen(S,B,x,y);check(!!t.screen,`target${x},${y} has an actual projected ground position`);
  await po(0x4c2854,-1);await po(0x4c2848,-1);await po(0x4c2e10,rowId);
  await B.request('wmove',{x:Math.round(t.screen[0]*1.5),y:Math.round(t.screen[1]*1.5)});await sleep(400);
  await B.request('wclick',{x:Math.round(t.screen[0]*1.5),y:Math.round(t.screen[1]*1.5)});await sleep(700);
  check(await pk(rec+0x10,'u8')===x&&await pk(rec+0x11,'u8')===y,`real course click stores employee zone${x},${y}`);
  await B.request('pause');
  for(const [a,b] of [[x,y],[x+1,y],[x,y+1]])await po(flagBase+2*(a*w+b),0x812,'u16');
  for(const fix of [0,1]){
   await B.request('mods_set',{key:'fixes.staff_tiles',value:String(fix)});const mark=log().length;await B.request('resume');
   const covered=fix||Math.max(x,y)<128;
   const expected=new RegExp(`hud: weeds scan: 3 weedy tiles, ${covered?0:3} outside every turf zone, ${covered?1:0} zones`);
   await B.request('step',{frames:100},30000); const scan=log().split(/\r?\n/).filter(l=>l.startsWith('hud: weeds scan:')).pop()||'';
   check(expected.test(scan),`coordinate${x},${y} switch${fix}: ${covered?'zone covers':'original negative zone misses'} the weeds`);
   await B.request('pause');
  }
  await instances.screenshot(inst,path.join(out,`zone-${x}-${y}.png`),0,true);
  for(const [a,b] of [[x,y],[x+1,y],[x,y+1]])await po(flagBase+2*(a*w+b),0,'u16');
 }
 await B.request('poke',{addr:rec+0x10,type:'bytes',value:'ffff'});
 for(const [a,b] of [[130,130],[131,130],[130,131]])await po(flagBase+2*(a*w+b),0x812,'u16');
 const mark=log().length;await B.request('resume');check(!!await wait(()=>/hud: weeds scan: 3 weedy tiles, 3 outside every turf zone, 0 zones/.test(log().slice(mark))),'legacy255 sentinel still has no assigned zone');
 await B.request('pause');await B.request('poke',{addr:rec+0x10,type:'bytes',value:'8282'});
 await po(0x838eac,'Staff High Map','str');
 const saved=await B.request('call',{addr:0x40b4a0,args:[0x838eac]},120000);
 check(saved.result!==0xffffffff,'actual game save writes the large-map employee fixture');
 const file=path.join(ui.savesDir(),'Staff High Map.sve');check(fs.existsSync(file)&&fs.readFileSync(file).subarray(100,104).toString()==='SGMP','save retains the expanded map header');
 await B.request('poke',{addr:rec+0x10,type:'bytes',value:'0101'});
 await po(0x838eac,'Staff High Map.sve','str');
 const loaded=await B.request('call',{addr:0x40b9b0,args:[0x838eac,0,0,0]},120000);
 check(loaded.result!==0xffffffff,'actual game loader accepts the new save');
 check(await pk(rec+0x10,'u8')===130&&await pk(rec+0x11,'u8')===130,'save reload preserves both high-coordinate employee zone bytes');
 check((await B.request('grid')).w===158,'save reload preserves expanded map dimensions');
 console.log(`PASS: ${n} actual large-map staff assertions`);
}catch(e){console.log('FAIL: '+e.stack);process.exitCode=1}
finally{clearTimeout(timer);if(inst)fs.copyFileSync(inst.log,path.join(out,'runtime.log'));await instances.stopAll()}

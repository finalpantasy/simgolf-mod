// Disposable paused fixtures call the actual translated arrival and golfer update.
// These prove the production hook branches, not a natural player arrival or shot.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
const root=process.cwd(),out=path.join(root,'build/environment-gameplay');fs.mkdirSync(out,{recursive:true});
const games=new Instances(root),wait=ms=>new Promise(r=>setTimeout(r,ms));
const receipt={arrivals:[],rolls:[],binarySha256:createHash('sha256').update(fs.readFileSync('build/native/golf.exe')).digest('hex'),limits:'Actual original functions in a hidden muted native game. Explicit disposable state fixtures, not natural arrivals or a real played shot.'};
let game,b;
const read=async(addr,type='u32',extra={})=>(await b.request('peek',{addr,type,...extra})).value;
const write=async(addr,value,type='u32')=>b.request('poke',{addr,value,type});
async function bytes(addr,length){const chunks=[];for(let off=0;off<length;off+=1024)chunks.push(Buffer.from(await read(addr+off,'bytes',{len:Math.min(1024,length-off)}),'hex'));return Buffer.concat(chunks);}
async function put(addr,buffer){for(let off=0;off<buffer.length;off+=1024)await write(addr+off,buffer.subarray(off,off+1024).toString('hex'),'bytes');}
async function configure(weather,gameplay){
  await b.request('resume');
  for(const [key,value]of Object.entries({enabled:1,weather,gameplay,day_night:0,hour:14,rain_strength:.65}))await b.request('mods_set',{key:`environment.${key}`,value:String(value)});
  await wait(800);await b.request('pause');
}
try{
  game=await games.launch({gameDir:path.join(root,'build/runtime-game'),mods:'[environment]\nenabled=1\nweather=clear\ngameplay=1\n',env:{SIMGOLF_FRONTEND:'original',SIMGOLF_SEED:'2',SIMGOLF_DISPLAY:'render=1280x720;canvas=auto;window=1280x720;vsync=0;fps=30'}});b=game.bridge;
  await games.waitTitle(game);await new UI(game,new Symbols(path.join(root,'data/symbols.json'))).newGame('sandbox');await wait(2000);await b.request('pause');
  const base=0x5794b8,records=await bytes(base,152*256);
  const regions=[{addr:base,data:records},{addr:0x822d9c,data:await bytes(0x822d9c,64)},{addr:0x59ae7c,data:await bytes(0x59ae7c,4)},{addr:0x59dea0,data:await bytes(0x59dea0,128)}];
  const restore=async()=>{for(const r of regions)await put(r.addr,r.data);};
  let template;
  for(const [weather,gameplay]of [['clear',1],['rain',0],['rain',1],['storm',1]]){
    await configure(weather,gameplay);await restore();
    const {result:slot}=await b.request('call',{addr:0x421bc0,args:[1]});assert.ok(slot<152,'Original arrival returns a valid golfer');
    const rec=await bytes(base+slot*256,256),mood=rec.readInt16LE(0xa4);
    assert.equal(rec.readInt8(0x21),-1,'Original arrival initialized its real arrival state');
    receipt.arrivals.push({weather,gameplay,slot,mood,profile:rec.readInt16LE(0xb6)});
    if(!template)template=rec;
  }
  const [clear,disabled,rain,storm]=receipt.arrivals;
  assert.equal(disabled.mood,clear.mood,'Gameplay off restores original arrival mood');
  assert.equal(rain.mood,clear.mood-1,'Real arrival hook applies rain once');assert.equal(storm.mood,clear.mood-2,'Real arrival hook caps storm at two mood points');
  assert.ok(receipt.arrivals.every(a=>a.profile===clear.profile&&a.slot===clear.slot),'Identical seed and initial golfer state');
  // Find a real uniform rough patch. Use the original slope function to choose flat ground.
  const grid=await b.request('grid'),terrain=grid.arrays.find(a=>a.addr===0x5722e8);assert.ok(terrain);
  const map=await bytes(terrain.base,grid.w*grid.h);let tile;
  for(let x=4;x<grid.w-4&&!tile;x++)for(let y=4;y<grid.h-4&&!tile;y++){
    if(![-1,0,1].every(dx=>[-1,0,1].every(dy=>map[(x+dx)*grid.w+y+dy]===4)))continue;
    const bx=x*1024+512,by=y*1024+512;
    const a=(await b.request('call',{addr:0x40c450,args:[bx+64,by,0]})).result|0;
    const c=(await b.request('call',{addr:0x40c450,args:[bx+64,by,2]})).result|0;
    if(a===0&&c===0)tile={x,y,bx,by};
  }
  assert.ok(tile,'An actual flat uniform rough patch exists');receipt.tile=tile;
  const friction=await read(0x578371+4*0x30,'i8');assert.ok(friction>=2&&friction<5,'Known original rough drag');receipt.originalFriction=friction;
  const fixture=Buffer.alloc(152*256);template.copy(fixture,0);
  fixture.writeInt32LE(tile.bx,0);fixture.writeInt32LE(tile.by,4);fixture.writeUInt32LE(0,0x10);
  fixture.writeInt16LE(0,0x14);fixture[0x1a]=0;fixture[0x1d]=11;fixture[0x20]=0;fixture[0x21]=1;fixture.writeInt16LE(0,0xa2);
  fixture.writeInt32LE(tile.bx,0xc4);fixture.writeInt32LE(tile.by,0xc8);fixture.writeInt32LE(tile.bx,0xd4);fixture.writeInt32LE(tile.by,0xd8);
  fixture.writeInt32LE(0,0xdc);fixture.writeInt32LE(0,0xe0);fixture.writeInt32LE(1024,0xe4);fixture.writeInt32LE(0,0xe8);fixture.writeInt32LE(0,0xec);
  for(const height of [0,500])for(const [weather,gameplay]of [['clear',1],['rain',0],['rain',1],['storm',1]]){
    await configure(weather,gameplay);await restore();const state=Buffer.from(fixture);state.writeInt32LE(height,0xdc);await put(base,state);
    await write(0x834170,128);await write(0x56962c,128);
    await b.request('call',{addr:0x4289e0,args:[]});
    const rec=await bytes(base,256);const speed=rec.readInt32LE(0xe4);
    receipt.rolls.push({weather,gameplay,height,speed,x:rec.readInt32LE(0xd4),y:rec.readInt32LE(0xd8),resultHeight:rec.readInt32LE(0xdc)});
  }
  const grounded=receipt.rolls.filter(r=>r.height===0),air=receipt.rolls.filter(r=>r.height===500);
  assert.equal(grounded[0].speed,1024-(1024>>friction)/2,'Original ground branch matched predicted rough drag');
  assert.equal(grounded[1].speed,grounded[0].speed,'Weather gameplay off keeps original roll');
  assert.equal(grounded[2].speed,1024-(1024>>(friction-1))/2,'Actual rain hook adds drag');
  assert.equal(grounded[3].speed,1024-(1024>>(friction-2))/2,'Actual storm hook adds bounded drag');
  assert.ok(air.every(r=>r.speed===air[0].speed&&r.x===air[0].x&&r.y===air[0].y&&r.resultHeight===air[0].resultHeight),'Ball flight remains identical across weather');
  receipt.stop=await games.stop(game.id);assert.equal(receipt.stop.exit,0);fs.copyFileSync(game.log,path.join(out,'game.log'));
  fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2));
  console.log(`PASS original weather hooks: ${receipt.arrivals.length} seeded arrivals, ${receipt.rolls.length} original update fixtures, clear/off identity and flight identity`);
}catch(e){fs.writeFileSync(path.join(out,'failed-receipt.json'),JSON.stringify(receipt,null,2));throw e;}finally{await games.stopAll();}

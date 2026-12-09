// Actual Practice player input from prepared rough lies. No update/shot calls,
// velocity writes, endpoint writes or ground-roll helper calls.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
import {tileToScreen} from '../../tools/mcp/simgolf/lib/tiles.js';
const skillLevel=Number(process.env.SIMGOLF_PLAYER_SKILL||10);
assert.ok(Number.isInteger(skillLevel)&&skillLevel>=1&&skillLevel<=10,'Original skill fixture range');
const root=process.cwd(),out=path.join(root,`build/environment-play/skills-${skillLevel}`);fs.mkdirSync(out,{recursive:true});
const games=new Instances(root),wait=ms=>new Promise(r=>setTimeout(r,ms));
const symbols=new Symbols(path.join(root,'data/symbols.json'));
const source=path.join(root,'build/runtime-game/Saved Games/Showcase Resort.sve');
const receipt={skillLevel,binarySha256:createHash('sha256').update(fs.readFileSync('build/native/golf.exe')).digest('hex'),saveSha256:createHash('sha256').update(fs.readFileSync(source)).digest('hex'),shots:[],limits:'Original Practice spawn and actual player click. Prepared initial skill readiness, actor/ball lie, camera and RNG. No velocity/endpoint writes. World continues normally; cross-run noise is reported, not treated as a precise causal flight comparison. Pure production-function fixtures separately prove weather drag/flight identity.'};
const save=()=>fs.writeFileSync(path.join(out,'shot-receipt.json'),JSON.stringify(receipt,null,2));
async function until(fn,label,ms=45000){const end=Date.now()+ms;while(Date.now()<end){if(await fn())return;await wait(100);}assert.fail(label);}
try{
  for(const [weather,gameplay]of [['clear',1],['rain',0],['rain',1],['storm',1]]){
    const label=`${weather}-${gameplay}`;
    const game=await games.launch({gameDir:path.join(root,'build/runtime-game'),
      mods:`[environment]\nenabled=1\nweather=${weather}\ngameplay=${gameplay}\nhour=14\nrain_strength=0.65\n`,
      env:{SIMGOLF_FRONTEND:'original',SIMGOLF_SEED:'12345',SIMGOLF_PRO_SETUP:'original',SIMGOLF_AIM_LOG:'1',SIMGOLF_DISPLAY:'render=1920x1080;canvas=auto;window=1280x720;vsync=0;fps=30'}});
    const b=game.bridge,read=async(addr,type='i32',extra={})=>(await b.request('peek',{addr,type,...extra})).value;
    const put=(addr,value,type='i32')=>b.request('poke',{addr,value,type});
    await games.waitTitle(game);await new UI(game,symbols).load(source);
    // Initial readiness fixture, using the original Practice allocation route.
    for(let i=0;i<10;i++)await put(0x5a5a04+i,skillLevel,'u8');
    await put(0x4c2c9c,0x3ff,'u16');
    await put(0x59e7b8,((await read(0x59e7b8,'u32')&~0x2000)|0x4000)>>>0,'u32');
    await until(async()=>await read(0x567afc)===3,'Original Practice spawned');
    await b.request('mods_set',{key:'gameplay.speed',value:'5'});
    const slot=await read(0x5a59f8);assert.ok(slot>=0&&slot<152,'Practice allocated a valid pro');
    const base=0x5794b8+slot*256;
    await until(async()=>await read(base+0xcc)===-1,'Pro reaches shot readiness',60000);
    await b.request('mods_set',{key:'gameplay.speed',value:'1'});await symbols.write(b,'paused_in_game',1);
    const width=await symbols.read(b,'map_width'),tiles=await symbols.read(b,'map_tiles');
    let origin;
    for(let x=7;x<width-4&&!origin;x++)for(let y=4;y<width-4&&!origin;y++){
      if([-1,0,1].every(dx=>[-1,0,1].every(dy=>tiles[(x+dx)*width+y+dy]===4))&&
        Array.from({length:7},(_,i)=>tiles[(x-i)*width+y]).every(t=>t===4))origin=[x,y];
    }
    assert.ok(origin,'Natural dry rough starting patch and corridor');
    const target=[origin[0]-1,origin[1]],start=[origin[0]*1024+512,origin[1]*1024+512];
    await put(base,start[0]);await put(base+4,start[1]);
    await put(base+0xd4,start[0]);await put(base+0xd8,start[1]);await put(base+0xdc,0);
    await symbols.write(b,'camera_tile_x',origin[0]-3);await symbols.write(b,'camera_tile_y',origin[1]);await wait(1200);
    const p=await tileToScreen(symbols,b,...target),ping=await b.request('ping');
    assert.ok(p.on_screen&&p.clickable,'Aim target is visible and playable');
    const mouse={x:Math.round(p.screen[0]*1280/ping.canvas_w),y:Math.round(p.screen[1]*720/ping.canvas_h)};
    await b.request('wmove',mouse);await wait(1000);
    await games.screenshot(game,path.join(out,`${label}-aim.png`),2,true);
    const record={weather,gameplay,slot,origin,target,start,mouse,trace:[],fixture:'Ready skills, original Practice, initial lie/camera/RNG only'};
    receipt.shots.push(record);save();
    await symbols.write(b,'paused_in_game',0);await put(0x822d9c,0x2545f491,'u32');
    record.startTick=await symbols.read(b,'tick');await b.request('wclick',mouse);
    let launched=false,airShot=false;
    const end=Date.now()+60000;
    while(Date.now()<end){
      const v=await read(base+0xd4,'i32',{count:6});
      const frame={tick:await symbols.read(b,'tick'),x:v[0],y:v[1],z:v[2],direction:v[3],speed:v[4],verticalSpeed:v[5],timer:await read(base+0xcc)};
      record.trace.push(frame);
      if(frame.z>0||Math.hypot(frame.x-start[0],frame.y-start[1])>16)launched=true;
      if(frame.z>0&&!airShot){await games.screenshot(game,path.join(out,`${label}-flight.png`),2,true);airShot=true;}
      if(launched&&frame.speed===0&&frame.z===0&&frame.timer===-1&&frame.tick>record.startTick+5)break;
      await wait(40);
    }
    const final=record.trace.at(-1);record.launched=launched;record.final=final;
    record.travelYards=Math.hypot(final.x-start[0],final.y-start[1])*25/1024;
    record.maxHeight=Math.max(...record.trace.map(s=>s.z));
    const actor=await read(base,'i32',{count:2});record.finalActor=actor;
    record.actorWalkDistance=Math.hypot(actor[0]-start[0],actor[1]-start[1]);
    assert.ok(launched&&airShot&&record.maxHeight>0,'Actual aiming click launches a real airborne shot');
    assert.equal(final.speed,0,'Ball settles through original simulation');assert.equal(final.z,0,'Ball is grounded');
    assert.equal(final.timer,-1,'Original pro returns to shot readiness');
    assert.ok(record.travelYards>0&&record.travelYards<50,'One-tile shot has a bounded nonzero result');
    assert.ok(record.actorWalkDistance>32,'Pro still walks after the shot');
    await games.screenshot(game,path.join(out,`${label}-settled.png`),2,true);
    assert.equal((await games.stop(game.id)).exit,0);fs.copyFileSync(game.log,path.join(out,`${label}-shot.log`));save();
    console.log(`Player ${label}: ${record.travelYards.toFixed(3)}yd, apex${record.maxHeight}, actor walked${record.actorWalkDistance.toFixed(0)}, original ready`);
  }
  assert.equal(createHash('sha256').update(fs.readFileSync(source)).digest('hex'),receipt.saveSha256,'Source save stays unchanged');
  receipt.result='PASS four player-click Practice shots: launch, flight, settlement, walking and original readiness';save();console.log(receipt.result);
}catch(e){receipt.error=String(e);save();throw e;}finally{await games.stopAll();}

// Normal scheduler arrivals, then separately actual player-hit shot evidence.
// No direct arrival/update function calls and no calendar or arrival-counter writes.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
const root=process.cwd(),out=path.join(root,'build/environment-play');fs.mkdirSync(out,{recursive:true});
const games=new Instances(root),wait=ms=>new Promise(r=>setTimeout(r,ms));
const symbols=new Symbols(path.join(root,'data/symbols.json'));
const receipt={binarySha256:createHash('sha256').update(fs.readFileSync('build/native/golf.exe')).digest('hex'),arrivals:[],limits:'Hidden muted native game. Natural arrival scheduler uses actual ticks, no original-function calls or date/counter writes. Human visual/audio/feel acceptance separate.'};
const save=()=>fs.writeFileSync(path.join(out,'arrival-receipt.json'),JSON.stringify(receipt,null,2));
async function until(fn,label,ms=20000){const end=Date.now()+ms;while(Date.now()<end){if(await fn())return;await wait(100);}assert.fail(label);}
try{
  for(const [weather,gameplay]of [['clear',1],['rain',0],['rain',1],['storm',1]]){
    const label=`${weather}-${gameplay}`;
    const game=await games.launch({gameDir:path.join(root,'build/runtime-game'),
      mods:`[environment]\nenabled=1\nweather=${weather}\ngameplay=${gameplay}\nhour=14\nrain_strength=0.65\n`,
      env:{SIMGOLF_FRONTEND:'original',SIMGOLF_SEED:'2',SIMGOLF_DISPLAY:'render=1920x1080;canvas=auto;window=1280x720;vsync=0;fps=30'}});
    const b=game.bridge,read=async(addr,type='i32',extra={})=>(await b.request('peek',{addr,type,...extra})).value;
    await games.waitTitle(game);
    await b.request('pause_at',{addr:0x834170,value:127});
    await new UI(game,symbols).newGame('sandbox');
    await until(async()=>await symbols.read(b,'tick')===127,'Natural pre-arrival tick127');
    const before=await read(0x59ae7c),slot=before%152,base=0x5794b8+slot*256;
    assert.equal(await read(base+0x21,'i8'),0,'Next arrival slot was vacant');
    await b.request('pause_at',{addr:0x59ae7c,value:before+1});await b.request('resume');
    await until(async()=>await read(0x59ae7c)===before+1,'Normal game scheduler creates next golfer');
    // The original loop executes tick128 work, then increments before present.
    const tick=await symbols.read(b,'tick');assert.equal(tick,129,'Normal tick128 arrival is presented at tick129');
    const state={weather,gameplay,slot,tick,counterBefore:before,counterAfter:await read(0x59ae7c),
      status:await read(base+0x21,'i8'),profile:await read(base+0xb6,'i16'),mood:await read(base+0xa4,'i16'),
      position:await read(base,'i32',{count:2}),record:await read(base,'bytes',{len:256})};
    assert.equal(state.status,-1,'Natural arrival initialized real arrival state');
    receipt.arrivals.push(state);
    await games.screenshot(game,path.join(out,`${label}-arrival.png`),0,true);
    const stopped=await games.stop(game.id);assert.equal(stopped.exit,0);
    fs.copyFileSync(game.log,path.join(out,`${label}-arrival.log`));save();
    console.log(`Natural ${label} arrival at tick${tick}: profile${state.profile}, mood${state.mood}`);
  }
  const [clear,off,rain,storm]=receipt.arrivals;
  assert.ok(receipt.arrivals.every(a=>a.slot===clear.slot&&a.profile===clear.profile),'Identical natural arrival ordinal and seeded profile');
  assert.equal(off.mood,clear.mood,'Look-only weather preserves original natural arrival comfort');
  assert.equal(rain.mood,clear.mood-1,'Natural rain arrival has bounded one-point comfort penalty');
  assert.equal(storm.mood,clear.mood-2,'Natural storm arrival has capped two-point comfort penalty');
  receipt.result='PASS four normal scheduler arrivals, original identity and bounded comfort changes';save();console.log(receipt.result);
}catch(e){receipt.error=String(e);save();throw e;}finally{await games.stopAll();}

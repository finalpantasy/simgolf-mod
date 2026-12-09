// Uncaptured, live-simulation 4K A/B. Run alone under the shared native lease.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
const root=process.cwd(),out=path.resolve(process.env.SIMGOLF_DEPTH_PERF_OUT||'build/lighting-depth/performance-4k');
fs.mkdirSync(out,{recursive:true});
const hash=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const games=new Instances(root),symbols=new Symbols(path.join(root,'data/symbols.json'));
const receipt={binarySha256:hash('build/native/golf.exe'),harnessSha256:hash('tests/native/environment_course_depth_performance.mjs'),timings:[],budget:{targetMs:1000/60,tailMs:1000/30},limitations:'Single hardware, seeded50x50 closest zoom4, fixed camera, live simulation and production solar clock. Repeated off/on after warmup. No frame capture or shadow verification readback during samples. The five additions are toggled together; not individual GPU attribution or largest-map certification.'};
const save=()=>fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2));let game;
for(const key of ["SIMGOLF_SHADOW_CACHE_VERIFY","SIMGOLF_SHADOW_CACHE_LOG"])delete process.env[key];
try{
 game=await games.launch({waitMs:90000,gameDir:path.join(root,'build/runtime-game'),mods:'[environment]\nenabled=1\nday_night=1\nday_minutes=20\nnight_minutes=10\nhour=7\nweather=rain\nregional_weather=0\nrain_strength=1\ncloud_strength=.4\nmist=1\nlightning=0\nglowbugs=0\nshadow_cache=1\nlinear_light=1\nedge_aa=.65\n[art]\nlook=original\ntrees=upscaled\nbuildings=upscaled\npeople=upscaled\n',env:{SIMGOLF_FRONTEND:'original',SIMGOLF_DIALOGS:'original',SIMGOLF_SEED:'2',SIMGOLF_ART_DIR:'F:/dev/simgolf/art_local/upscaled',SIMGOLF_PROFILE:'default',SIMGOLF_RENDER_PROFILE:'1',SIMGOLF_DISPLAY:`render=3840x2160;canvas=auto;window=1280x720;vsync=0;fps=60;fpslog=${path.join(out,'frames.csv').replaceAll('\\','/')}`}});
 receipt.instance=game.dir;save();const b=game.bridge;await games.waitTitle(game);await new UI(game,symbols).newGame('sandbox');
 assert.equal((await b.request('peek',{addr:0x4c2844,type:'u32'})).value,4);
 let scotland=-1;for(let i=0;i<17;i++)if(/scotland/i.test((await b.request('peek',{addr:0x571fd8+i*46,type:'str',len:24})).value))scotland=i;
 assert.ok(scotland>=0);await b.request('poke',{addr:0x59bf90,type:'i32',value:scotland});receipt.presentationRegionOverride=scotland;
 await b.request('move',{x:600,y:400});await b.request('mods_set',{key:'fixes.present_pacing',value:'1'});
 await wait(25000);
 assert.match(fs.readFileSync(game.log,'utf8'),/render profile: thread/);
 assert.doesNotMatch(fs.readFileSync(game.log,'utf8'),/hd: off|missing_profile/);
 for(const[name,on]of (process.env.SIMGOLF_DEPTH_PERF_ISOLATE==='1'?[['off',0],['relief',0],['enclosure',0],['materials',0],['on',1]]:[['off',0],['on',1],['off-repeat',0],['on-repeat',1]])){
  for(const[k,v]of Object.entries({relief_shadows:on||+(name==='relief'),weather_shadows:on,enclosure_shade:(on||+(name==='enclosure'))*.55,material_wetness:on||+(name==='materials'),valley_mist:on}))await b.request('mods_set',{key:'environment.'+k,value:String(v)});
  await wait(5000);const start=await b.request('perf');start.tick=await symbols.read(b,'tick');
  await wait(10000);const end=await b.request('perf');end.tick=await symbols.read(b,'tick');
  assert.ok(end.tick>start.tick);assert.ok(end.real_ms-start.real_ms>=9900);receipt.timings.push({name,start,end});save();
 }
 await wait(1500);await b.request('quit',{code:0});
 if(game.exited===null)await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('Clean exit timeout')),30000);game.ps.once('exit',()=>{clearTimeout(timer);resolve();});});
 assert.equal((await games.stop(game.id)).exit,0);fs.copyFileSync(game.log,path.join(out,'game.log'));
 assert.doesNotMatch(fs.readFileSync(game.log,'utf8'),/shadow verify:|fatal:|crash:|lighting: windows /);
 const raw=fs.readFileSync(path.join(out,'frames.csv'),'utf8'),lines=raw.trimEnd().split(/\r?\n/),keys=lines.shift().split(',');if(!raw.endsWith('\n'))lines.pop();
 const rows=lines.map(l=>Object.fromEntries(l.split(',').map((v,i)=>[keys[i],Number(v)])));
 assert.ok(rows.every(r=>Number.isFinite(r.t_ms)&&r.frame_ms>0));assert.ok(rows.at(-1).t_ms>receipt.timings.at(-1).end.real_ms);
 for(const s of receipt.timings){
  const samples=rows.filter(r=>r.t_ms>s.start.real_ms+100&&r.t_ms<s.end.real_ms).map(r=>r.frame_ms).sort((a,b)=>a-b);
  assert.ok(samples.length>60);const q=p=>samples[Math.floor((samples.length-1)*p)];
  s.presentation={frames:samples.length,medianMs:q(.5),p95Ms:q(.95),p99Ms:q(.99),maxMs:samples.at(-1),over33:samples.filter(v=>v>1000/30).length};
  console.log(s.name,JSON.stringify(s.presentation));
 }
 receipt.tailBudgetPassed=receipt.timings.every(s=>s.presentation.p99Ms<=1000/30);
 receipt.result='PASS uncaptured4K depth A/B collected, live simulation, production cycle, exit0; tail budget '+(receipt.tailBudgetPassed?'PASS':'FAIL');save();console.log(receipt.result);
}catch(e){receipt.error=String(e);save();if(game&&fs.existsSync(game.log))fs.copyFileSync(game.log,path.join(out,'failed-game.log'));throw e;}
finally{await games.stopAll();}

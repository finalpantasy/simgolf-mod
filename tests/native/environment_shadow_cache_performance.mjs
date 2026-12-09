// Actual fixed-camera comparisons and an uncaptured timing A/B in one owned,
// hidden, muted native game. No player saves or installed data are changed.
import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';import {UI} from '../../tools/mcp/simgolf/lib/ui.js';import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';import {readBmp} from '../../tools/mcp/simgolf/lib/png.js';
const root=process.cwd(),out=path.resolve(process.env.SIMGOLF_RENDER_OUT||'build/render-fidelity/native');fs.mkdirSync(out,{recursive:true});
const games=new Instances(root),symbols=new Symbols(path.join(root,'data/symbols.json')),wait=ms=>new Promise(r=>setTimeout(r,ms)),hash=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const liveCycle=process.env.SIMGOLF_RENDER_LIVE_CYCLE==='1',pacingAB=process.env.SIMGOLF_RENDER_PACING_AB==='1';
const size=process.env.SIMGOLF_RENDER_SIZE||'1920x1080',timing=process.env.SIMGOLF_RENDER_TIMING==='1';
const receipt={binarySha256:hash('build/native/golf.exe'),harnessSha256:hash('tests/native/environment_shadow_cache_performance.mjs'),size,stages:[],timings:[],limitations:'Seed2 course, actual closest zoom4. Fixed paused light A/B. Frame times are actual presented frames at cap60; no capture within timed samples. Not largest-map or all-hardware certification. Optional live cycle samples use real20minute day/10minute night. Human art judgment remains open.'};
const save=()=>fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2));let game;
try{
 game=await games.launch({waitMs:90000,gameDir:path.join(root,'build/runtime-game'),mods:'[environment]\nenabled=1\nday_night=0\nhour=12\nweather=clear\ncloud_strength=0\nblack_background=1\nglowbugs=0\nlinear_light=0\nedge_aa=0\n[art]\nlook=original\ntrees=upscaled\nbuildings=upscaled\npeople=upscaled\n',env:{SIMGOLF_RENDER_FIDELITY_LOG:'1',SIMGOLF_FRONTEND:'original',SIMGOLF_DIALOGS:'original',SIMGOLF_SEED:'2',SIMGOLF_ART_DIR:'F:/dev/simgolf/art_local/upscaled',SIMGOLF_DISPLAY:`render=${size};canvas=auto;window=1280x720;vsync=0;fps=60;fpslog=${path.join(out,'frames.csv').replaceAll('\\','/')}`}});
 receipt.liveProductionCycle=liveCycle||pacingAB;receipt.pacingComparison=pacingAB;receipt.instance=game.dir;save();const b=game.bridge;await games.waitTitle(game);await new UI(game,symbols).newGame('sandbox');await wait(2000);
 assert.equal((await b.request('peek',{addr:0x4c2844,type:'u32'})).value,4);
 const set=async v=>{for(const[k,x]of Object.entries(v))await b.request('mods_set',{key:'environment.'+k,value:String(x)});};
 await games.screenshot(game,path.join(out,'preflight.png'),2,true);await wait(1000);await b.request('move',{x:600,y:400});
 if(timing){
  await wait(20000); // Additional initial texture and presentation warmup, outside all samples.
  for(const[name,cache,pacing=1]of (pacingAB?[['production-cycle-pacing-off',1,0],['production-cycle-pacing-on',1,1],['production-cycle-pacing-off-repeat',1,0],['production-cycle-pacing-on-repeat',1,1]]:liveCycle?[['rebuild',0],['reuse',1],['rebuild-repeat',0],['reuse-repeat',1],['production-cycle',1],['production-cycle-repeat',1]]:[['rebuild',0],['reuse',1],['rebuild-repeat',0],['reuse-repeat',1]])){
   await b.request('mods_set',{key:'fixes.present_pacing',value:String(pacing)});
   await set({hour:12,day_night:name.startsWith('production-cycle')?1:0,day_minutes:20,night_minutes:10,linear_light:1,edge_aa:.65,shadow_cache:cache});await wait(5000);
   const start=await b.request('perf');start.tick=await symbols.read(b,'tick');await wait(10000);const end=await b.request('perf');end.tick=await symbols.read(b,'tick');
   assert.ok(end.tick>start.tick);assert.ok(end.real_ms-start.real_ms>=9900);receipt.timings.push({name,start,end});save();
  }
 }else{
  for(let attempt=0;attempt<3;attempt++){if((await b.request('peek',{addr:0x59e7b8,type:'u32'})).value&4)break;await b.request('wclick',{x:1250,y:23});await wait(1500);}assert.ok((await b.request('peek',{addr:0x59e7b8,type:'u32'})).value&4);const tick=await symbols.read(b,'tick');
  const shot=async name=>{await wait(600);await games.screenshot(game,path.join(out,name+'.png'),2,true);const p=path.join(out,name+'.bmp');await b.request('hdshot',{path:p.replaceAll('\\','/'),fresh:2});return readBmp(fs.readFileSync(p));};
  const diff=(a,z)=>{let course=0,blackLeaks=0,isolatedBlackTexels=0,glyphs=0,glyphChanges=0;for(let i=0;i<a.rgb.length;i+=3){const x=i/3%a.width,y=Math.floor(i/3/a.width),changed=[0,1,2].some(c=>a.rgb[i+c]!==z.rgb[i+c]);if(changed&&y>55)course++;if(a.rgb[i]+a.rgb[i+1]+a.rgb[i+2]===0&&changed){let area=true;for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){const j=((y+dy)*a.width+x+dx)*3;if(x+dx<0||x+dx>=a.width||y+dy<0||y+dy>=a.height||a.rgb[j]+a.rgb[j+1]+a.rgb[j+2]>0)area=false;}if(area)blackLeaks++;else isolatedBlackTexels++;}if(y>=14&&y<55&&x>=1270&&[11,42,28].every((v,c)=>a.rgb[i+c]===v)){glyphs++;if(changed)glyphChanges++;}}return {course,blackLeaks,isolatedBlackTexels,glyphs,glyphChanges};};
  for(const[name,hour]of [['noon',12],['sunset',17.2],['night',0]]){
   await set({hour,linear_light:0,edge_aa:0});const baseline=await shot(name+'-legacy');
   for(const[mode,linear,aa]of [['light',1,0],['aa',0,.65],['combined',1,.65]]){
    await set({linear_light:linear,edge_aa:aa});const active=await shot(name+'-'+mode),delta=diff(baseline,active);assert.ok(delta.course>100);assert.equal(delta.blackLeaks,0);assert.ok(delta.glyphs>400);assert.equal(delta.glyphChanges,0);receipt.stages.push({name,mode,...delta});save();
   }
  }
  // Deliberately chosen Pixel HD must ignore spatial AA.
  await b.request('mods_set',{key:'art.textures',value:'pixel_hd'});await set({hour:12,linear_light:1,edge_aa:0});const pixelOff=await shot('pixel-aa-off');await set({edge_aa:1});const pixelOn=await shot('pixel-aa-on');
  const pixelDelta=diff(pixelOff,pixelOn);receipt.pixelHd=pixelDelta;
  const pixelLog=fs.readFileSync(game.log,'utf8');assert.match(pixelLog,/pixel_grid [2-9] linear 1 requested_aa 1.000 effective_aa 0.000/);
  let staticGridChanges=0;for(let y=490;y<540;y++)for(let x=740;x<1100;x++){const i=(y*pixelOff.width+x)*3;if([0,1,2].some(c=>pixelOff.rgb[i+c]!==pixelOn.rgb[i+c]))staticGridChanges++;}assert.equal(staticGridChanges,0);receipt.pixelHdStaticGridIdentical=true;
  receipt.pixelHdLimitation='Whole-frame isolated animated pixels counted above; exact identity is asserted on the static grass ROI. Runtime receipt proves effective AA0 with requested AA1.';
  await b.request('mods_set',{key:'art.textures',value:'original'});for(const key of ['trees','buildings','people'])await b.request('mods_set',{key:'art.'+key,value:'upscaled'});
  await set({shader:0,edge_aa:0,linear_light:0,hour:17.2});const fallbackOff=await shot('fallback-legacy');await set({linear_light:1,edge_aa:.65});const fallbackOn=await shot('fallback-light');const fallbackDelta=diff(fallbackOff,fallbackOn);assert.ok(fallbackDelta.course>100);assert.equal(fallbackDelta.blackLeaks,0);receipt.fallback=fallbackDelta;
  await set({shader:1,linear_light:1,edge_aa:.65,hour:17.2});await b.request('wclick',{x:1220,y:23});await wait(500);assert.ok((await symbols.read(b,'tick'))>tick);
  const raw=path.join(out,'pan-zoom.rgb');await b.request('hddump',{path:raw.replaceAll('\\','/')});
  for(const name of ['d','a','w','s']){await b.request('keydown',{name});await wait(150);await b.request('keyup',{name});await wait(550);}for(const text of ['x','z']){await b.request('text',{text});await wait(700);}await b.request('hddump',{});await wait(600);
  const csv=fs.readFileSync(raw+'.csv','utf8').trim().split(/\r?\n/),dims=/w=(\d+),h=(\d+)/.exec(csv[0]);assert.ok(dims);assert.equal(fs.statSync(raw).size,(csv.length-2)*+dims[1]*+dims[2]*3);receipt.motionFrames=csv.length-2;
 }
 await wait(2500);await b.request('quit',{code:0});if(game.exited===null)await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('Clean launcher exit timeout')),30000);game.ps.once('exit',()=>{clearTimeout(timer);resolve();});});assert.equal((await games.stop(game.id)).exit,0);fs.copyFileSync(game.log,path.join(out,'game.log'));assert.doesNotMatch(fs.readFileSync(game.log,'utf8'),/lighting: windows |lighting: local lights [1-9]|fatal:|crash:/);
 if(timing){
  const raw=fs.readFileSync(path.join(out,'frames.csv'),'utf8'),lines=raw.trimEnd().split(/\r?\n/),keys=lines.shift().split(',');if(!raw.endsWith('\n'))lines.pop();const rows=lines.map(l=>Object.fromEntries(l.split(',').map((v,i)=>[keys[i],Number(v)])));
  assert.ok(rows.every(r=>Number.isFinite(r.t_ms)&&r.frame_ms>0));assert.ok(rows.at(-1).t_ms>receipt.timings.at(-1).end.real_ms);
  for(const s of receipt.timings){const samples=rows.filter(r=>r.t_ms>s.start.real_ms+100&&r.t_ms<s.end.real_ms).map(r=>r.frame_ms).sort((a,b)=>a-b);assert.ok(samples.length>60);const q=p=>samples[Math.floor((samples.length-1)*p)];s.presentation={frames:samples.length,medianMs:q(.5),p95Ms:q(.95),p99Ms:q(.99),maxMs:samples.at(-1),over33:samples.filter(v=>v>33.333).length};console.log(s.name,s.presentation);}
 }
 receipt.result='PASS native rendering fidelity '+(timing?'active timing A/B':'fixed-camera comparisons, Pixel HD identity, fallback and pan/zoom')+', clean exit0';save();console.log(receipt.result);
}catch(e){receipt.error=String(e);save();if(game&&fs.existsSync(game.log))fs.copyFileSync(game.log,path.join(out,'failed-game.log'));throw e;}finally{await games.stopAll();}

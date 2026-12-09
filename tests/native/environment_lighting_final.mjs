// Combined lighting acceptance: exact cache/legacy comparisons, real input,
// production solar clock and an explicitly accelerated visual sweep.
import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';import {UI} from '../../tools/mcp/simgolf/lib/ui.js';import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';import {readBmp,bmpToPng} from '../../tools/mcp/simgolf/lib/png.js';
const root=process.cwd(),out=path.resolve(process.env.SIMGOLF_LIGHT_FINAL_OUT||'build/lighting-lockup/native');fs.mkdirSync(out,{recursive:true});
const games=new Instances(root),symbols=new Symbols(path.join(root,'data/symbols.json')),wait=ms=>new Promise(r=>setTimeout(r,ms));
const hash=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const receipt={binarySha256:hash('build/native/golf.exe'),harnessSha256:hash('tests/native/environment_lighting_final.mjs'),stages:[],limits:'Seed2,50x50course, actual zoom4. Native1800second production cycle checked by rate; full visual sweep is explicit manual hour acceleration. Original water animation continues during game pause, so framebuffer pixel differences are diagnostics. Exact native GPU shadow-mask and caster replacement identity is asserted in-process against a fresh rebuild on identical inputs. Human art/feel judgment is separate.'};
const save=()=>fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2));let game;
try{
 game=await games.launch({waitMs:90000,gameDir:path.join(root,'build/runtime-game'),mods:'[environment]\nenabled=1\nday_night=0\nhour=12\nweather=clear\ncloud_strength=0\nblack_background=1\nglowbugs=0\nshadow_cache=1\nlinear_light=1\nedge_aa=.65\n[art]\nlook=original\ntrees=upscaled\nbuildings=upscaled\npeople=upscaled\n',env:{SIMGOLF_FRONTEND:'original',SIMGOLF_DIALOGS:'original',SIMGOLF_SEED:'2',SIMGOLF_ART_DIR:'F:/dev/simgolf/art_local/upscaled',SIMGOLF_SHADOW_CACHE_LOG:'1',SIMGOLF_SHADOW_CACHE_VERIFY:'1',SIMGOLF_ATMOSPHERE_LOG:'1',SIMGOLF_WEATHER_SURFACE_LOG:'1',SIMGOLF_DISPLAY:'render=1920x1080;canvas=auto;window=1280x720;vsync=0;fps=30'}});
 receipt.instance=game.dir;save();const b=game.bridge;
 await games.waitTitle(game);await new UI(game,symbols).newGame('sandbox');
 let readyHits=null,shadowReady=false;
 for(let attempt=0;attempt<900;attempt++){
  const row=[...fs.readFileSync(game.log,'utf8').matchAll(/shadow cache: hits (\d+) rebuilds (\d+) casters (\d+)/g)].at(-1);
  if(row&&+row[3]>=240){if(readyHits===null)readyHits=+row[1];if(+row[1]-readyHits>=60){shadowReady=true;break;}}
  await wait(100);
 }
 assert.ok(shadowReady,'All seeded course shadows must warm before A/B');receipt.shadowReady=true;save();
 const set=async v=>{for(const[k,x]of Object.entries(v))await b.request('mods_set',{key:'environment.'+k,value:String(x)});};
 const paused=async want=>{for(let i=0;i<4;i++){if(Boolean((await b.request('peek',{addr:0x59e7b8,type:'u32'})).value&4)===want)return;await b.request('wclick',{x:want?1250:1220,y:23});await wait(800);}assert.fail('Pause input did not reach intended state');};
 const shot=async name=>{let im;for(let attempt=0;attempt<4;attempt++){await wait(600);const p=path.join(out,name+'.bmp');await b.request('hdshot',{path:p.replaceAll('\\','/'),fresh:2});const bytes=fs.readFileSync(p);im=readBmp(bytes);let glyphs=0;for(let y=14;y<55;y++)for(let x=1270;x<1906;x++){const i=(y*im.width+x)*3;if(im.rgb[i]===11&&im.rgb[i+1]===42&&im.rgb[i+2]===28)glyphs++;}if(glyphs>400){fs.writeFileSync(path.join(out,name+'.png'),bmpToPng(bytes));return im;}await b.request('wmove',{x:1200,y:23});}assert.fail(name+': visible, fully rendered HUD required');};
 await shot('preflight');await paused(true);const tick=await symbols.read(b,'tick');
 const compare=(a,z)=>{const points=new Set();let glyphChanges=0,blackLeaks=0;for(let y=0;y<a.height;y++)for(let x=0;x<a.width;x++){
  const i=(y*a.width+x)*3,d=Math.max(...[0,1,2].map(c=>Math.abs(a.rgb[i+c]-z.rgb[i+c])));if(d<2)continue;
  if(y>55)points.add(y*a.width+x);
  if(y>=14&&y<55&&x>=1270&&a.rgb[i]===11&&a.rgb[i+1]===42&&a.rgb[i+2]===28)glyphChanges++;
  if(a.rgb[i]+a.rgb[i+1]+a.rgb[i+2]===0){let empty=true;for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){const j=((y+dy)*a.width+x+dx)*3;if(x+dx<0||x+dx>=a.width||y+dy<0||y+dy>=a.height||a.rgb[j]+a.rgb[j+1]+a.rgb[j+2]>0)empty=false;}if(empty)blackLeaks++;}
 }const changed=points.size;let largest=0;while(points.size){const start=points.values().next().value;points.delete(start);const queue=[start];for(let q=0;q<queue.length;q++)for(const next of [queue[q]-1,queue[q]+1,queue[q]-a.width,queue[q]+a.width])if(points.delete(next))queue.push(next);largest=Math.max(largest,queue.length);}return {changed,largest,glyphChanges,blackLeaks};};
 for(const[name,hour,weather,cloud]of [['morning',7.5,'clear',0],['noon',12,'clear',0],['golden',17.2,'clear',0],['moonlight',0,'clear',0],['clouds',12,'cloudy',.8],['rain',14,'rain',.8],['storm',14,'storm',1]]){
  let mark=fs.readFileSync(game.log,'utf8').length;
  await set({hour,weather,cloud_strength:cloud,shadow_cache:1});
  await wait(1400);
  if(name==='storm')mark=fs.readFileSync(game.log,'utf8').length;
  const changedInput=await shot(name+'-changed-input-reuse');
  await set({shadow_cache:0});const before=await shot(name+'-rebuild'),control=compare(before,await shot(name+'-rebuild-control'));
  await set({shadow_cache:1});const after=await shot(name+'-reuse'),delta=compare(before,after),invalidation=compare(before,changedInput);
  for(const d of [control,delta,invalidation]){assert.equal(d.glyphChanges,0);assert.equal(d.blackLeaks,0);}
  await wait(1200);
  const log=fs.readFileSync(game.log,'utf8').slice(mark);
  assert.doesNotMatch(log,/shadow verify: FAILED/);
  const checks=[...log.matchAll(/shadow verify: PASS bytes (\d+) casters (\d+) slope ([\d.-]+) ([\d.-]+)/g)].map(m=>({bytes:+m[1],casters:+m[2],slope:[+m[3],+m[4]]}));
  if(name==='storm'){
   const shadows=[...log.matchAll(/weather: solar shadows enabled (\d+) drawn (\d+) slope [\d.-]+ [\d.-]+ opacity ([\d.]+)/g)];
   assert.ok(shadows.length>0,'Full overcast must exercise actual native shadow suppression');
   assert.ok(shadows.every(m=>+m[1]===1&&+m[3]===0),'Full overcast keeps fixed artwork shadows replaced with zero directional opacity');
   assert.equal(checks.length,0,'Suppressed shadows must not build or reuse a directional mask');
  }else assert.ok(checks.length>0,name+': actual retained GPU mask and replacement flags must exactly match a fresh rebuild');
  receipt.stages.push({name,hour,weather,control,invalidation,...delta,exactMaskChecks:checks});save();

 }
 assert.equal(await symbols.read(b,'tick'),tick,'All matched comparisons pause the actual simulation');
 await set({hour:17.2,weather:'clear',cloud_strength:0,shadow_softness:0});await shot('hard-shadows');await set({shadow_softness:1.8});await shot('soft-shadows');
 await set({shader:0});await shot('fallback');await set({shader:1});
 await paused(false);await wait(600);
 const dump=async(name,action)=>{const raw=path.join(out,name+'.rgb');const mark=fs.readFileSync(game.log,'utf8').length;await b.request('hddump',{path:raw.replaceAll('\\','/')});await action();await b.request('hddump',{});
  let match;for(let i=0;i<150;i++){match=/hd: dump closed, (\d+) frames/.exec(fs.readFileSync(game.log,'utf8').slice(mark));if(match)break;await wait(100);}assert.ok(match,name+': renderer must acknowledge capture closure');
  const lines=fs.readFileSync(raw+'.csv','utf8').trim().split(/\r?\n/),dims=/w=(\d+),h=(\d+)/.exec(lines[0]);assert.ok(dims);assert.equal(+match[1],lines.length-2);assert.equal(fs.statSync(raw).size,+dims[1]*+dims[2]*3*(lines.length-2));return lines.length-2;};
 receipt.panFrames=await dump('pan-zoom',async()=>{for(const name of ['d','a','w','s']){await b.request('keydown',{name});await wait(140);await b.request('keyup',{name});await wait(550);}for(const text of ['x','z']){await b.request('text',{text});await wait(800);}});save();
 await set({day_night:1,day_minutes:20,night_minutes:10});await wait(1500);
 const cycles=()=>[...fs.readFileSync(game.log,'utf8').matchAll(/weather: cycle host_ms ([\d.]+) seconds ([\d.]+) tick (\d+) hour ([\d.]+)/g)].map(m=>({host:+m[1],seconds:+m[2],tick:+m[3],hour:+m[4]}));
 const first=cycles().at(-1);assert.ok(first);await wait(10000);const last=cycles().at(-1);let hourDelta=last.hour-first.hour;if(hourDelta<0)hourDelta+=24;const rate=hourDelta/((last.host-first.host)/1000);assert.ok(rate>.009&&rate<.011,'Real20minute daylight pace');receipt.clock={first,last,hourPerSecond:rate};
 await paused(true);await wait(1300);const held=cycles().at(-1);await wait(1500);assert.equal(cycles().at(-1).seconds,held.seconds);await paused(false);
 await set({day_night:0});receipt.sweepFrames=await dump('lighting-sweep',async()=>{for(let step=0;step<=240;step++){await set({hour:(6+step*.1)%24});await wait(80);}});save();
 await set({day_night:1,day_minutes:20,night_minutes:10,shadow_cache:1});
 const log=fs.readFileSync(game.log,'utf8'),hits=[...log.matchAll(/shadow cache: hits (\d+)/g)].map(m=>+m[1]);assert.ok(hits.length&&Math.max(...hits)>30);receipt.cacheHits=Math.max(...hits);assert.doesNotMatch(log,/lighting: windows |lighting: local lights [1-9]|fatal:|crash:/);
 await b.request('quit',{code:0});if(game.exited===null)await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('Clean exit timeout')),30000);game.ps.once('exit',()=>{clearTimeout(timer);resolve();});});assert.equal((await games.stop(game.id)).exit,0);fs.copyFileSync(game.log,path.join(out,'game.log'));
 receipt.result='PASS combined lighting:6native light/weather states with exact GPU shadow-mask checks, full-overcast suppression, live softness/fallback, pan/zoom, production clock/pause, visual sweep and clean exit0';save();console.log(receipt.result);
}catch(e){receipt.error=String(e);save();if(game&&fs.existsSync(game.log))fs.copyFileSync(game.log,path.join(out,'failed-game.log'));throw e;}finally{await games.stopAll();}

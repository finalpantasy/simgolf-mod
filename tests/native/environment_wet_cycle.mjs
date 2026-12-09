// Normal-speed native wetting, natural lightning, and drying. Hidden and muted.
import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';import {UI} from '../../tools/mcp/simgolf/lib/ui.js';import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
const root=process.cwd(),out=path.join(root,'build/weather-wet',process.env.SIMGOLF_WET_STAGE||'native');fs.mkdirSync(out,{recursive:true});
const games=new Instances(root),wait=ms=>new Promise(r=>setTimeout(r,ms));let game;
const receipt={binarySha256:createHash('sha256').update(fs.readFileSync('build/native/golf.exe')).digest('hex'),stages:[],limits:'Normal shipped wet/dry tuning; actual source frames at wall-clock pace. Hidden/muted; no physical-device audio proof or human feel verdict.'};
const save=()=>fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2));
try{
 game=await games.launch({waitMs:90000,gameDir:path.join(root,'build/runtime-game'),mods:'[environment]\nenabled=1\nhour=14\nweather=clear\ncloud_strength=0.85\nrain_strength=1\ncast_shadows=0\nwet_surfaces=1\nsplashes=1\nreduced_flashes=0\n[art]\nlook=original\ntrees=upscaled\nbuildings=upscaled\npeople=upscaled\n[audio]\nmusic=0\n',env:{SIMGOLF_FRONTEND:'original',SIMGOLF_DIALOGS:'original',SIMGOLF_SEED:'2',SIMGOLF_ART_DIR:'F:/dev/simgolf/art_local/upscaled',SIMGOLF_WEATHER_AUDIO_DIR:path.join(root,'art_local/weather-fisher-local'),SIMGOLF_WEATHER_SURFACE_LOG:'1',SIMGOLF_DISPLAY:`render=1920x1080;canvas=auto;window=1280x720;vsync=0;fps=30;fpslog=${path.join(out,'frames.csv').replaceAll('\\','/')}`}});
 receipt.instance=game.dir;save();const b=game.bridge,symbols=new Symbols(path.join(root,'data/symbols.json'));
 const set=async(key,value)=>b.request('mods_set',{key:'environment.'+key,value:String(value)});
 const stamp=async name=>{const s={name,hostMs:(await b.request('ping')).real_ms,tick:await symbols.read(b,'tick')};receipt.stages.push(s);save();console.log(name);return s;};
 const shot=async name=>games.screenshot(game,path.join(out,name+'.png'),2,true);
 const begin=async name=>{await stamp(name+' start');await b.request('hddump',{path:path.join(out,name+'.rgb').replaceAll('\\','/')});};
 const end=async name=>{
  await b.request('hddump',{});await wait(700);const csv=fs.readFileSync(path.join(out,name+'.rgb.csv'),'utf8'),rows=csv.trim().split(/\r?\n/),dims=/w=(\d+),h=(\d+)/.exec(rows[0]);
  const closed=[...fs.readFileSync(game.log,'utf8').matchAll(/hd: dump closed, (\d+) frames/g)].at(-1);assert.ok(dims&&csv.endsWith('\n'));assert.equal(+closed[1],rows.length-2);assert.ok(rows.length>62);assert.equal(fs.statSync(path.join(out,name+'.rgb')).size,(rows.length-2)*+dims[1]*+dims[2]*3);await stamp(name+' end');
 };
 await games.waitTitle(game);await new UI(game,symbols).newGame('sandbox');await b.request('move',{x:600,y:400});await wait(3000);await shot('dry');await stamp('dry');
 await set('weather','rain');await begin('wetting');await wait(5000);await shot('starting-wet');await stamp('starting wet');await wait(14000);await shot('soaked');await end('wetting');
 await set('weather','storm');await begin('storm');
 for(const key of ['d','a']){await b.request('keydown',{name:key});await wait(120);await b.request('keyup',{name:key});await wait(800);}
 await wait(18500);await shot('storm');await end('storm');
 await set('shader',0);await begin('fallback');await wait(3000);await shot('fallback-wet');await end('fallback');await set('shader',1);
 await b.request('wclick',{x:1250,y:23});await wait(700);assert.ok((await b.request('peek',{addr:0x59e7b8,type:'u32'})).value&4);await stamp('pause settled');
 const pausedWet=[...fs.readFileSync(game.log,'utf8').matchAll(/weather: surface host_ms [\d.]+ seconds [\d.]+ rain [\d.]+ wet ([\d.]+)/g)].at(-1);assert.ok(+pausedWet[1]>.94,'Pause preserves accumulated wetness');await wait(2200);await stamp('pause end');
 await b.request('wclick',{x:1220,y:23});await wait(500);assert.equal((await b.request('peek',{addr:0x59e7b8,type:'u32'})).value&4,0);
 await set('weather','clear');await begin('drying');await wait(12000);await shot('drying');await end('drying');
 // Shipped dry_seconds is the approximate 95% drying interval. Allow the
 // whole interval, including the clear-weather cloud/wind adjustment.
 await stamp('drying long wait');for(let i=0;i<18;++i){await wait(5000);await b.request('ping',{},5000);}
 await shot('almost-dry');await begin('dry-finish');await wait(6000);await end('dry-finish');await stamp('finished');
 const log=fs.readFileSync(game.log,'utf8');assert.match(log,/surface tuning loaded/);assert.match(log,/recorded thunder variants 4\/4/);assert.doesNotMatch(log,/crash:|fatal:/);
 receipt.surfaces=[...log.matchAll(/weather: surface host_ms ([\d.]+) seconds ([\d.]+) rain ([\d.]+) wet ([\d.]+) pool ([\d.]+) evaporation ([\d.]+) water_pixels (\d+)/g)].map(m=>({hostMs:+m[1],seconds:+m[2],rain:+m[3],wet:+m[4],pool:+m[5],evaporation:+m[6],waterPixels:+m[7]}));
 assert.ok(receipt.surfaces.some(s=>s.wet>.94&&s.pool>.2));assert.ok(receipt.surfaces.some(s=>s.evaporation>.05));assert.ok(receipt.surfaces.at(-1).wet<.06);assert.ok(receipt.surfaces.some(s=>s.waterPixels>1000));
 const paused=receipt.surfaces.filter(s=>s.hostMs>=receipt.stages.find(s=>s.name==='pause settled').hostMs&&s.hostMs<=receipt.stages.find(s=>s.name==='pause end').hostMs);assert.ok(paused.length>=1);assert.ok(Math.max(...paused.map(s=>s.wet))-Math.min(...paused.map(s=>s.wet))<.0002);
 receipt.lightning=[...log.matchAll(/weather: lightning event (\d+) seconds ([\d.]+) host_ms ([\d.]+)/g)].map(m=>({id:+m[1],seconds:+m[2],hostMs:+m[3]}));assert.ok(receipt.lightning.length>0);
 assert.ok(receipt.stages.at(-1).tick>receipt.stages[0].tick);await b.request('quit',{code:0});await wait(1800);assert.equal((await games.stop(game.id)).exit,0);fs.copyFileSync(game.log,path.join(out,'game.log'));receipt.result='PASS native wetting/splashes/natural sheet flashes/SDL fallback/paused moisture/default drying, simulation advance, exit0';save();console.log(receipt.result);
}catch(e){receipt.error=String(e);save();if(game&&fs.existsSync(game.log))fs.copyFileSync(game.log,path.join(out,'failed-game.log'));throw e;}finally{await games.stopAll();}

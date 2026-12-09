// Actual elapsed calendar cycle, without writing the tick or accelerating the main run.
import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';import {UI} from '../../tools/mcp/simgolf/lib/ui.js';import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
const root=process.cwd(),out=path.join(root,'build/weather-atmosphere/calendar');fs.mkdirSync(out,{recursive:true});
const games=new Instances(root),symbols=new Symbols(path.join(root,'data/symbols.json')),wait=ms=>new Promise(r=>setTimeout(r,ms));
const receipt={binarySha256:createHash('sha256').update(fs.readFileSync('build/native/golf.exe')).digest('hex'),samples:[],captures:[],limits:'Fresh seeded sandbox, unmodified calendar, normal speed for a complete actual month. Separate speed test uses the existing game speed option. Muted hidden desktop; human appearance approval remains open.'};
const save=()=>fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2));let game;
try{
 game=await games.launch({waitMs:90000,gameDir:path.join(root,'build/runtime-game'),mods:'[environment]\nenabled=1\nday_night=1\nweather=clear\ncloud_strength=.35\ncast_shadows=1\nblack_background=1\n[gameplay]\nspeed=1\n[art]\nlook=original\ntrees=upscaled\nbuildings=upscaled\npeople=upscaled\n',env:{SIMGOLF_FRONTEND:'original',SIMGOLF_DIALOGS:'original',SIMGOLF_SEED:'2',SIMGOLF_ART_DIR:'F:/dev/simgolf/art_local/upscaled',SIMGOLF_ATMOSPHERE_LOG:'1',SIMGOLF_DISPLAY:'render=1920x1080;canvas=auto;window=1280x720;vsync=0;fps=30'}});
 receipt.instance=game.dir;save();const b=game.bridge;await games.waitTitle(game);await new UI(game,symbols).newGame('sandbox');await wait(1000);
 const start=await symbols.read(b,'tick'),began=Date.now();
 const raw=path.join(out,'month-cycle.rgb');await b.request('hddump',{path:raw.replaceAll('\\','/')});
 const phases=new Set();
 while(Date.now()-began<150000){
  const tick=await symbols.read(b,'tick');receipt.samples.push({ms:Date.now()-began,tick});
  const p=tick&1023,phase=p<128?'dawn':p<600?'day':p<768?'evening':p<960?'night':'next-dawn';
  if(!phases.has(phase)){phases.add(phase);await games.screenshot(game,path.join(out,phase+'.png'),2,true);receipt.captures.push({phase,tick});save();}
  if(tick-start>=1024)break;await wait(500);
 }
 await b.request('hddump',{});await wait(500);
 const last=receipt.samples.at(-1);assert.ok(last.tick-start>=1024,'One entire real month elapsed');
 assert.ok(phases.has('day')&&phases.has('night')&&phases.has('evening'));
 receipt.observedMonthSeconds=last.ms/1000*1024/(last.tick-start);
 await b.request('wclick',{x:1250,y:23});await wait(700);assert.ok((await b.request('peek',{addr:0x59e7b8,type:'u32'})).value&4);
 const paused=await symbols.read(b,'tick');await wait(2000);assert.equal(await symbols.read(b,'tick'),paused);
 const latest=()=>[...fs.readFileSync(game.log,'utf8').matchAll(/weather: calendar host_ms ([\d.]+) tick (\d+) hour ([\d.]+)/g)];
 receipt.pause={tick:paused,lastLoggedTick:+latest().at(-1)[2]};
 await b.request('wclick',{x:1220,y:23});await wait(500);
 await b.request('mods_set',{key:'gameplay.speed',value:'3'});await wait(1000);
 const fastStart=await symbols.read(b,'tick'),fastTime=Date.now();await wait(6000);const fastEnd=await symbols.read(b,'tick');
 receipt.speed={setting:3,ticks:fastEnd-fastStart,ms:Date.now()-fastTime};assert.ok((fastEnd-fastStart)/receipt.speed.ms>1.7*(last.tick-start)/last.ms,'Game speed advances the real calendar faster');
 const logged=latest();assert.ok(logged.length>1000);
 for(const m of logged){const p=+m[2]&1023,expected=(p<768?6+p/64:18+(p-768)*12/256)%24;assert.ok(Math.abs(+m[3]-expected)<.000002);}
 receipt.loggedSamples=logged.length;assert.doesNotMatch(fs.readFileSync(game.log,'utf8'),/fatal:|crash:/);
 const csv=fs.readFileSync(raw+'.csv','utf8').trim().split(/\r?\n/),dims=/w=(\d+),h=(\d+)/.exec(csv[0]);assert.ok(dims);assert.equal(fs.statSync(raw).size,(csv.length-2)*+dims[1]*+dims[2]*3);
 await b.request('quit',{code:0});await wait(1600);assert.equal((await games.stop(game.id)).exit,0);fs.copyFileSync(game.log,path.join(out,'game.log'));
 receipt.result='PASS actual monthly cycle, 75/25 mapping, pause and game speed, exit0';save();console.log(receipt.result,receipt.observedMonthSeconds);
}catch(e){receipt.error=String(e);save();if(game&&fs.existsSync(game.log))fs.copyFileSync(game.log,path.join(out,'failed-game.log'));throw e;}finally{await games.stopAll();}

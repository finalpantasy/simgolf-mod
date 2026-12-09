// Production clock-rate checks, then explicitly shortened 10x visual QA cycle.
import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';import {UI} from '../../tools/mcp/simgolf/lib/ui.js';import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
const root=process.cwd(),out=path.join(root,'build/weather-atmosphere/realtime-cycle');fs.mkdirSync(out,{recursive:true});
const games=new Instances(root),symbols=new Symbols(path.join(root,'data/symbols.json')),wait=ms=>new Promise(r=>setTimeout(r,ms));
const receipt={binarySha256:createHash('sha256').update(fs.readFileSync('build/native/golf.exe')).digest('hex'),checks:[],stages:[],limits:'Production20min day/10min night sampled at normal and3x game speed, real pause and isolated calendar jump. Full visual loop is a clearly identified10x QA tuning fixture (2min day/1min night), not a30minute elapsed run. Muted hidden desktop; appearance/AAA quality approval remains the owner.'};
const save=()=>fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2));let game;
try{
 game=await games.launch({waitMs:90000,gameDir:path.join(root,'build/runtime-game'),mods:'[environment]\nenabled=1\nday_night=1\ncycle_minutes=2\nweather=clear\ncloud_strength=.35\ncast_shadows=1\nblack_background=1\n[gameplay]\nspeed=1\n[art]\nlook=original\ntrees=upscaled\nbuildings=upscaled\npeople=upscaled\n',env:{SIMGOLF_FRONTEND:'original',SIMGOLF_DIALOGS:'original',SIMGOLF_SEED:'2',SIMGOLF_ART_DIR:'F:/dev/simgolf/art_local/upscaled',SIMGOLF_ATMOSPHERE_LOG:'1',SIMGOLF_DISPLAY:'render=1920x1080;canvas=auto;window=1280x720;vsync=0;fps=30'}});
 receipt.instance=game.dir;save();const b=game.bridge;await games.waitTitle(game);await new UI(game,symbols).newGame('sandbox');await wait(1500);
 const set=async(values)=>{for(const[key,value]of Object.entries(values))await b.request('mods_set',{key:'environment.'+key,value:String(value)});};
 const rows=()=>[...fs.readFileSync(game.log,'utf8').matchAll(/weather: cycle host_ms ([\d.]+) seconds ([\d.]+) tick (\d+) hour ([\d.]+) key ([\d.]+) daylight ([\d.]+)/g)].map(m=>({host:+m[1],seconds:+m[2],tick:+m[3],hour:+m[4],key:+m[5],daylight:+m[6]}));
 const rate=async(name)=>{await wait(1200);const start=rows().at(-1);assert.ok(start);await wait(10000);const end=rows().at(-1),elapsed=(end.host-start.host)/1000;assert.ok(elapsed>8);const slope=(end.hour-start.hour)/elapsed;assert.ok(slope>.0085&&slope<.0115,`${name}: solar hour rate matches20minute daylight, independent of calendar`);receipt.stages.push({name,start,end,hourPerSecond:slope});save();};
 await rate('production-normal');await b.request('mods_set',{key:'gameplay.speed',value:'3'});await rate('production-speed3');
 const [normal,fast]=receipt.stages;assert.ok((fast.end.tick-fast.start.tick)/(normal.end.tick-normal.start.tick)>2,'Calendar runs faster while solar rate holds');
 await b.request('wclick',{x:1250,y:23});await wait(600);assert.ok((await b.request('peek',{addr:0x59e7b8,type:'u32'})).value&4);const paused=rows().at(-1);await wait(3000);assert.equal(rows().at(-1).seconds,paused.seconds);receipt.pause=paused;
 await b.request('wclick',{x:1220,y:23});await b.request('mods_set',{key:'gameplay.speed',value:'1'});await wait(1300);
 const before=rows().at(-1),tick=await symbols.read(b,'tick');await symbols.write(b,'tick',tick+1024);await wait(1500);const after=rows().at(-1);assert.ok(after.tick-before.tick>1024);assert.ok(after.hour-before.hour<.04,'Month jump cannot move or reset solar phase');receipt.calendarJump={before,after};
 // Same course and camera, phase is the only intended visual variable.
 await set({day_night:0});
 for(const [name,hour]of [['blue-hour',5.4],['sunrise',6.6],['morning',7.3],['noon',12],['sunset',17.2],['dusk',18.6],['moonlit',0]]){
  await set({hour});await wait(1100);await games.screenshot(game,path.join(out,name+'.png'),2,true);
 }
 await set({moon_strength:0});await wait(800);await games.screenshot(game,path.join(out,'moonlight-off.png'),2,true);await set({moon_strength:.18});
 const raw=path.join(out,'qa-cycle-10x.rgb');await set({day_minutes:2,night_minutes:1,day_night:1});await wait(1000);await b.request('hddump',{path:raw.replaceAll('\\','/')});
 const begin=Date.now();while(Date.now()-begin<181000)await wait(1000);
 await b.request('hddump',{});await wait(500);
 const csv=fs.readFileSync(raw+'.csv','utf8').trim().split(/\r?\n/),dims=/w=(\d+),h=(\d+)/.exec(csv[0]);assert.ok(dims);assert.equal(fs.statSync(raw).size,(csv.length-2)*+dims[1]*+dims[2]*3);receipt.visualFixture={dayMinutes:2,nightMinutes:1,actualMs:Date.now()-begin,frames:csv.length-2};
 const solar=[...fs.readFileSync(game.log,'utf8').matchAll(/weather: solar shadows enabled 1 drawn (\d+)/g)].map(m=>+m[1]);assert.ok(solar.some(n=>n>10));
 await set({day_minutes:20,night_minutes:10});assert.doesNotMatch(fs.readFileSync(game.log,'utf8'),/fatal:|crash:/);
 await b.request('quit',{code:0});await wait(1600);assert.equal((await games.stop(game.id)).exit,0);fs.copyFileSync(game.log,path.join(out,'game.log'));
 receipt.result='PASS production real-time cycle rate, pause, speed/calendar independence, lighting phase captures and full10x visual QA loop, exit0';save();console.log(receipt.result);
}catch(e){receipt.error=String(e);save();if(game&&fs.existsSync(game.log))fs.copyFileSync(game.log,path.join(out,'failed-game.log'));throw e;}finally{await games.stopAll();}

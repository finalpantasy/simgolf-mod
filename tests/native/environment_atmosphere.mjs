// Actual hidden/muted game. Forced region is an isolated presentation fixture.
import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';import {UI} from '../../tools/mcp/simgolf/lib/ui.js';import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
const root=process.cwd(),out=path.join(root,process.env.SIMGOLF_ATMOSPHERE_OUT||'build/weather-atmosphere/native');fs.mkdirSync(out,{recursive:true});
const climateFixture=path.join(out,'climate-fixture.csv');
const climateRows=['# Integration fixture, NOT production odds'];
for(const place of ['Scotland','Parkland','Desert','Tropical','Links'])for(let season=0;season<3;season++)climateRows.push(`${place},${season},${season===0?'97,1,1,1':'1,1,1,97'},0.8,1,0`);
fs.writeFileSync(climateFixture,climateRows.join('\n')+'\n');
const games=new Instances(root),wait=ms=>new Promise(r=>setTimeout(r,ms)),symbols=new Symbols(path.join(root,'data/symbols.json'));
const receipt={binarySha256:createHash('sha256').update(fs.readFileSync('build/native/golf.exe')).digest('hex'),checks:[],stages:[],limits:'Isolated seed2 fresh course. Region metadata selected by reading actual course table for cool humid mist. Cloud-first storm integration uses an identified authored probability fixture; production odds verified separately. No player save altered; art/feel approval remains the owner.'};
const save=()=>fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2));let game,b;
const set=async(settings)=>{for(const [key,value]of Object.entries(settings))await b.request('mods_set',{key:'environment.'+key,value:String(value)});};
const shot=async(name)=>{await games.screenshot(game,path.join(out,name+'.png'),2,true);};
async function clip(name,ms,action){const raw=path.join(out,name+'.rgb');await b.request('hddump',{path:raw.replaceAll('\\','/')});if(action)await action();else await wait(ms);await b.request('hddump',{});await wait(400);const rows=fs.readFileSync(raw+'.csv','utf8').trim().split(/\r?\n/);const dims=/w=(\d+),h=(\d+)/.exec(rows[0]);assert.ok(dims);assert.equal(fs.statSync(raw).size,(rows.length-2)*+dims[1]*+dims[2]*3);receipt.stages.push({name,frames:rows.length-2});save();}
try{
 game=await games.launch({waitMs:90000,gameDir:path.join(root,'build/runtime-game'),mods:'[environment]\nenabled=1\nhour=14\nweather=clear\ncloud_strength=.65\ncast_shadows=1\nreport_icon=1\nreduced_flashes=0\ngameplay=0\n[ui]\nhud_density=jwe\n[art]\nlook=original\ntrees=upscaled\nbuildings=upscaled\npeople=upscaled\n',env:{SIMGOLF_FRONTEND:'original',SIMGOLF_DIALOGS:'original',SIMGOLF_SEED:'2',SIMGOLF_ART_DIR:'F:/dev/simgolf/art_local/upscaled',SIMGOLF_OPTIONS_LOG:'1',SIMGOLF_WEATHER_CLIMATE_FILE:climateFixture,SIMGOLF_ATMOSPHERE_LOG:'1',SIMGOLF_WEATHER_SURFACE_LOG:'1',SIMGOLF_WEATHER_AUDIO_DIR:path.join(root,'art_local/weather-fisher-local'),SIMGOLF_DISPLAY:'render=1920x1080;canvas=auto;window=1280x720;vsync=0;fps=30'}});
 receipt.instance=game.dir;save();b=game.bridge;await games.waitTitle(game);await new UI(game,symbols).newGame('sandbox');await wait(3500);
 const tick=await symbols.read(b,'tick');await shot('day');await set({hour:17.2});await wait(2000);await shot('golden');
 await set({golden_hour:0});await wait(600);await shot('golden-off');await set({golden_hour:1});
 await set({cast_shadows:0});await wait(600);await shot('shadows-off');await set({cast_shadows:1});await wait(1600);await shot('shadows-on');
 const earlySolar=[...fs.readFileSync(game.log,'utf8').matchAll(/weather: solar shadows enabled 1 drawn (\d+)/g)].map(m=>+m[1]);assert.ok(earlySolar.some(n=>n>10),'Actual solar shadow pass draws visible casters');
 // Known course region metadata from named seedCourseTable / formatCourseTitle.
 let scotland=-1;for(let i=0;i<17;i++){const p=(await b.request('peek',{addr:0x571fd8+i*46,type:'str',len:24})).value;if(/scotland/i.test(p))scotland=i;}
 assert.ok(scotland>=0,'Named course table contains Scotland');receipt.regionIndex=scotland;
 await b.request('poke',{addr:0x59bf90,type:'i32',value:scotland});await set({hour:7,weather:'cloudy',cloud_strength:.45});await wait(2500);await shot('mist');
 let log=fs.readFileSync(game.log,'utf8'),m=[...log.matchAll(/weather: atmosphere seconds ([\d.]+) hour ([\d.]+) mist ([\d.]+) haze ([\d.]+)/g)].at(-1);
 assert.ok(m&&+m[3]>.015,'Real atmosphere is cool/humid and mist visible');receipt.mist={seconds:+m[1],hour:+m[2],amount:+m[3]};
 await clip('morning-mist',12000);
 await b.request('wclick',{x:1250,y:23});await wait(900);assert.ok((await b.request('peek',{addr:0x59e7b8,type:'u32'})).value&4);
 await shot('mist-paused');await set({mist:0,haze:0});await wait(600);await shot('mist-off');await set({mist:1,haze:1});
 await clip('mist-pan',0,async()=>{for(const name of ['d','a','w','s']){await b.request('keydown',{name});await wait(150);await b.request('keyup',{name});await wait(500);}});
 await b.request('wclick',{x:1220,y:23});await wait(800);assert.equal((await b.request('peek',{addr:0x59e7b8,type:'u32'})).value&4,0);
 await set({hour:12,weather:'storm',rain_strength:1});await wait(12000);await shot('storm');await clip('wind-rain',9000);
 // Retention: advance actual active time, no surface writes or accelerated clock.
 await set({weather:'clear',hour:14,cloud_strength:.1});await wait(75000);await shot('lingering-puddles');
 const surface=[...fs.readFileSync(game.log,'utf8').matchAll(/weather: surface host_ms [\d.]+ seconds [\d.]+ rain ([\d.]+) wet ([\d.]+) pool ([\d.]+)/g)].at(-1);
 assert.ok(surface&&+surface[3]>+surface[2],'Puddles persist after sheen recedes');receipt.retention={wet:+surface[2],pool:+surface[3]};
 // Natural regional front, shortened through the existing player-facing duration.
 await b.request('poke',{addr:0x834170,type:'u32',value:0});await set({regional_weather:1,weather_minutes:1,hour:14});await wait(1500);await b.request('poke',{addr:0x834170,type:'u32',value:3072});let remote;
 const end=Date.now()+100000;
 while(Date.now()<end){
   await wait(1000);log=fs.readFileSync(game.log,'utf8');remote=[...log.matchAll(/weather: distant approach event (\d+) seconds ([\d.]+) age ([-\d.]+) gain ([\d.]+) rain ([\d.]+)/g)].at(-1);
   if(remote)break;
 }
 if(remote){
   receipt.approach={event:+remote[1],seconds:+remote[2],age:+remote[3],gain:+remote[4],rain:+remote[5]};save();
   await shot('approaching-storm');await clip('storm-arrival',22000);log=fs.readFileSync(game.log,'utf8');
   assert.ok(new RegExp('weather: recorded thunder event '+remote[1]+' variant').test(log),'Actual recorded remote cue reaches mixer');
   receipt.checks.push('Authored integration fixture regional cloud-first approach and recorded distant thunder');
 }else assert.fail('FAIL controlled regional front did not approach within100s');
 assert.ok((await symbols.read(b,'tick'))>tick);assert.doesNotMatch(fs.readFileSync(game.log,'utf8'),/fatal:|crash:/);
 const solar=[...fs.readFileSync(game.log,'utf8').matchAll(/weather: solar shadows enabled 1 drawn (\d+)/g)].map(m=>+m[1]);
 assert.ok(solar.some(n=>n>10),'Actual scene draws solar shadows, not only baked shadows');receipt.solarMax=Math.max(...solar);
 await b.request('quit',{code:0});await wait(1600);assert.equal((await games.stop(game.id)).exit,0);fs.copyFileSync(game.log,path.join(out,'game.log'));
 receipt.result='PASS native atmosphere lighting/mist/pan/gusts/retention and advancing simulation, exit0';save();console.log(receipt.result);
}catch(e){receipt.error=String(e);save();if(game&&fs.existsSync(game.log))fs.copyFileSync(game.log,path.join(out,'failed-game.log'));throw e;}finally{await games.stopAll();}

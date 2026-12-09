// Real mouse controls, scrolling, restart persistence and muted native mixer A/B.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
const root=process.cwd(),out=path.join(root,process.env.SIMGOLF_CONTROLS_OUT||'build/environment-controls');
fs.mkdirSync(out,{recursive:true});
const options=path.join(out,`options-${Date.now()}.ini`),wav=path.join(out,'actual-mix.wav');
const games=new Instances(root),wait=ms=>new Promise(r=>setTimeout(r,ms));
const receipt={checks:[],audio:[],binarySha256:createHash('sha256').update(fs.readFileSync('build/native/golf.exe')).digest('hex')};
const config={waitMs:90000,gameDir:path.join(root,'build/runtime-game'),mods:'[environment]\nenabled=0\n[audio]\nmusic=0\nmaster=100\neffects=100\n',
  env:{SIMGOLF_DIALOGS:'original',SIMGOLF_FRONTEND:'original',SIMGOLF_SEED:'2',SIMGOLF_OPTIONS_LOG:'1',SIMGOLF_OPTIONS_FILE:options,SIMGOLF_TEST_MIXWAV:wav,SIMGOLF_DISPLAY:'render=1920x1080;canvas=auto;window=1280x720;vsync=0;fps=30'}};
let game,b;
// Control positions follow the current Weather table, including display rows
// and the regional spell-length controls added after the original fixture.
const weatherSource=fs.readFileSync('port/src/port/options_frosted.c','utf8').split('static const Row k_weather[] = {')[1].split('\n};')[0];
const weatherRows={};let weatherSlot=0;
for(const m of weatherSource.matchAll(/\{\.type\s*=\s*(OT_\w+)(.*?)(?=\{\.type|$)/gs)){
 if(m[1]==='OT_HEAD')continue;
 const key=/\.key\s*=\s*"environment\.([^"]+)"/.exec(m[2]);
 if(key)weatherRows[key[1]]=weatherSlot;weatherSlot++;
}
const check=(name)=>{receipt.checks.push(name);console.log(`PASS ${name}`);};
const get=async key=>(await b.request('mods_get',{key:`environment.${key}`})).value;
const set=async(key,value)=>b.request('mods_set',{key:`environment.${key}`,value:String(value)});
const shot=async name=>games.screenshot(game,path.join(out,`${name}.png`),2,true);
async function layout(){
  await wait(1250);
  const line=fs.readFileSync(game.log,'utf8').split(/\r?\n/).filter(x=>/options: layout tab 4 .* end$/.test(x)).at(-1);
  assert.ok(line,'Current complete Weather layout');
  const L={};for(const m of line.matchAll(/ ([a-z]+\d*(?:s\d+)?) (-?\d+),(-?\d+)/g))L[m[1]]=[Math.round(+m[2]*2/3),Math.round(+m[3]*2/3)];
  return L;
}
async function click(name,key,value){
  assert.ok(weatherRows[key]!==undefined,'Current Weather control exists: '+key);
  name=name.replace(/row\d+/,`row${weatherRows[key]}`);
  let L=await layout(),p=L[name];
  for(let attempt=0;attempt<10&&(!p||p[1]<=160||p[1]>=599);attempt++) {
    const row=Number(/row(\d+)/.exec(name)?.[1]);
    const visible=Object.keys(L).filter(x=>/^row\d+s0$/.test(x)).map(x=>Number(/row(\d+)/.exec(x)[1]));
    await b.request('key',{name:p?(p[1]>=599?'PageDown':'PageUp'):(row>Math.max(...visible)?'PageDown':'PageUp')});
    L=await layout();p=L[name];
  }
  assert.ok(p,`${name} logged`);
  assert.ok(p[1]>160&&p[1]<599,`${name} is visible inside scrolling body: ${p}`);
  await b.request('wmove',{x:p[0],y:p[1]});await wait(500);await b.request('wclick',{x:p[0],y:p[1]});
  const until=Date.now()+5000;
  while(Date.now()<until&&String(await get(key))!==String(value))await wait(100);
  assert.equal(String(await get(key)),String(value),`${key} applied by actual mouse`);
  const savedUntil=Date.now()+5000;
  while(Date.now()<savedUntil&&!new RegExp(`^${key}=${value}$`,'m').test(fs.readFileSync(options,'utf8')))await wait(100);
  assert.match(fs.readFileSync(options,'utf8'),new RegExp(`^${key}=${value}$`,'m'),`${key} persisted`);
  check(`mouse ${key}=${value}`);
}
const wavFrame=()=>Math.max(0,(fs.statSync(wav).size-44)/4);
async function audio(name,key,value){
  await set(key,value);await wait(2300);const start=wavFrame();await wait(2300);const end=wavFrame();
  assert.ok(end-start>44100,'Fresh native mixer samples');receipt.audio.push({name,start,end});
}
try{
  game=await games.launch(config);b=game.bridge;
  await games.waitTitle(game);await new UI(game,new Symbols(path.join(root,'data/symbols.json'))).newGame('sandbox');await wait(1500);
  await b.request('key',{name:'F12'});for(let i=0;i<4;i++){await b.request('key',{name:'Right'});await wait(130);}
  await click('row0s0','enabled',1);await click('row1s3','weather','storm');await click('row2s1','rain_strength',0.25);await click('row2s2','rain_strength',0.65);await click('row2s3','rain_strength',1);await click('row3s0','cloud_strength',0);await click('row3s3','cloud_strength',1);await click('row4s3','hour',0);
  await click('row5s0','day_night',1);await click('row5s0','day_night',0);
  await click('row0s0','report_icon',0);await click('row0s0','report_icon',1);
  await click('row1s1','temperature_units','celsius');await click('row1s0','temperature_units','fahrenheit');
  await click('row5s0','weather_minutes',2);await click('row5s2','weather_minutes',5);await click('row5s1','weather_minutes',3);
  await shot('upper');
  await b.request('key',{name:'PageDown'});await shot('middle');
  for(const [row,key]of [[9,'black_background'],[10,'glowbugs'],[11,'lightning'],[12,'reduced_flashes']]){
    await click(`row${row}s0`,key,0);await click(`row${row}s0`,key,1);
  }
  await b.request('key',{name:'End'});await shot('lower');
  for(const [row,key]of [[13,'gameplay'],[14,'sound'],[16,'shader']]){
    await click(`row${row}s0`,key,0);await click(`row${row}s0`,key,1);
  }
  await click('row15s0','weather_volume',0);await click('row15s1','weather_volume',100);
  await b.request('key',{name:'Escape'});await set('weather','rain');await set('hour',14);
  await audio('full','weather_volume',100);await audio('half','weather_volume',50);
  await audio('zero','weather_volume',0);await set('weather_volume',100);await audio('muted','sound',0);
  await audio('restored','sound',1);
  const pcm=fs.readFileSync(wav);
  for(const s of receipt.audio){let sum=0,peak=0,n=0;for(let i=Math.ceil(s.start);i<Math.floor(s.end);i++)for(let c=0;c<2;c++){const v=pcm.readInt16LE(44+i*4+c*2)/32768;sum+=v*v;peak=Math.max(peak,Math.abs(v));n++;}s.rms=Math.sqrt(sum/n);s.peak=peak;}
  const [full,half,zero,muted,restored]=receipt.audio;
  assert.ok(full.rms>.001&&restored.rms>.001,'Weather sound present in actual mixer');
  assert.ok(half.rms/full.rms>.43&&half.rms/full.rms<.57,'Volume applies once, half amplitude');
  assert.ok(zero.rms<full.rms*.01&&muted.rms<full.rms*.01,'Zero volume and sound off silence weather');
  assert.ok(restored.rms/full.rms>.8&&restored.rms/full.rms<1.2,'Sound resumes at original level');
  check('actual native mixer: volume, mute, restoration and no clipped samples');
  assert.ok(receipt.audio.every(s=>s.peak<1));
  await b.request('quit',{code:0});if(game.exited===null)await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('Shutdown timeout')),30000);game.ps.once('exit',()=>{clearTimeout(timer);resolve();});});assert.equal((await games.stop(game.id)).exit,0);fs.copyFileSync(game.log,path.join(out,'game.log'));
  // Restart with the identical options file and no bridge writes to verify loading.
  const restart={...config,env:{...config.env,SIMGOLF_TEST_MIXWAV:path.join(out,'restart.wav')}};
  game=await games.launch(restart);b=game.bridge;await games.waitTitle(game);
  for(const [key,value]of Object.entries({enabled:1,weather:'storm',hour:0,day_night:0,weather_minutes:3,report_icon:1,temperature_units:'fahrenheit',rain_strength:1,cloud_strength:1,weather_volume:100,shader:1,sound:1,gameplay:1}))assert.equal(String(await get(key)),String(value),`Restart restores ${key}`);
  check('restart loads all mouse-selected Weather options');
  await b.request('quit',{code:0});if(game.exited===null)await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('Shutdown timeout')),30000);game.ps.once('exit',()=>{clearTimeout(timer);resolve();});});assert.equal((await games.stop(game.id)).exit,0);fs.copyFileSync(game.log,path.join(out,'restart.log'));
  receipt.options=options;fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2));
  console.log(`PASS Weather controls: ${receipt.checks.length} checks, real clicks and native sound A/B`);
}catch(e){fs.writeFileSync(path.join(out,'failed-receipt.json'),JSON.stringify(receipt,null,2));if(game&&fs.existsSync(game.log))fs.copyFileSync(game.log,path.join(out,`failed-${Date.now()}.log`));throw e;}finally{await games.stopAll();}

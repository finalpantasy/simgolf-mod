// Hidden muted real-game storm/night review and reachable Weather controls.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
const root=process.cwd(),out=path.join(root,'build/environment-storm');fs.mkdirSync(out,{recursive:true});
const games=new Instances(root),wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const receipt={stages:[],binarySha256:createHash('sha256').update(fs.readFileSync('build/native/golf.exe')).digest('hex')};
try {
  const game=await games.launch({gameDir:path.join(root,'build/runtime-game'),
    mods:'[environment]\nenabled=0\n[art]\nlook=original\ntrees=upscaled\nbuildings=upscaled\npeople=upscaled\n[audio]\nmusic=0\nmaster=70\neffects=70\n',
    env:{SIMGOLF_FRONTEND:'original',SIMGOLF_SEED:'2',SIMGOLF_ART_DEFAULT:'upscaled',SIMGOLF_ART_DIR:'F:/dev/simgolf/art_local/upscaled',SIMGOLF_OPTIONS_LOG:'1',SIMGOLF_TEST_MIXWAV:path.join(out,'actual-mix.wav'),SIMGOLF_DISPLAY:`render=1920x1080;canvas=auto;window=1280x720;vsync=0;fps=30;fpslog=${path.join(out,'frames.csv').replaceAll('\\','/')}`}});
  receipt.instance=game.dir;
  const b=game.bridge,symbols=new Symbols(path.join(root,'data/symbols.json'));
  const set=async values=>{for(const [key,value]of Object.entries(values))await b.request('mods_set',{key:`environment.${key}`,value:String(value)});};
  const shot=async name=>{await games.screenshot(game,path.join(out,`${name}.png`),2,true);receipt.stages.push(name);};
  await games.waitTitle(game);await new UI(game,symbols).newGame('sandbox');await wait(2500);
  assert.equal((await b.request('peek',{addr:0x4c2844,type:'u32'})).value,4);
  await b.request('move',{x:600,y:400});await shot('original');
  await set({enabled:1,weather:'clear',hour:14.22447,day_night:0});
  await wait(1000);await shot('closest-shadow-alignment');
  await set({enabled:1,weather:'storm',hour:14,day_night:0,reduced_flashes:0});
  await b.request('hddump',{path:path.join(out,'storm.rgb').replaceAll('\\','/')});
  await wait(2500);await shot('storm');await wait(8500);
  await b.request('hddump',{});await wait(300);
  let log=fs.readFileSync(game.log,'utf8');
  assert.match(log,/weather: backend 2 shader_compiled 1 receiver 1/,'Real game must use the actual shader');
  assert.match(log,/weather: lightning event/,'A scheduled lightning event must occur');
  assert.match(log,/weather: thunder event/,'Delayed shared thunder event must occur');
  receipt.stages.push('actual shader/lightning/thunder scheduling');
  for(let i=0;i<2;i++){await b.request('text',{text:'x'});await wait(500);}
  assert.equal((await b.request('peek',{addr:0x4c2844,type:'u32'})).value,1);
  await b.request('hddump',{path:path.join(out,'storm-wide.rgb').replaceAll('\\','/')});
  await wait(16000);await shot('storm-wide');await b.request('hddump',{});await wait(250);
  await set({weather:'clear',hour:0,reduced_flashes:1});
  await wait(800); // The original game must publish the changed config before capture.
  await shot('night-sky');
  await b.request('hddump',{path:path.join(out,'night.rgb').replaceAll('\\','/')});await wait(3500);
  await set({shader:0});await wait(600);await shot('night-fallback');
  await set({shader:1});await wait(600);await shot('night-shader-restored');
  await b.request('hddump',{});await wait(250);
  log=fs.readFileSync(game.log,'utf8');
  assert.match(log,/weather: backend 1/,'Explicit fallback is reachable');
  assert.ok((log.match(/weather: backend 2/g)||[]).length>=2,'Actual shader resumes after toggle');
  await b.request('key',{name:'F12'});await wait(600);
  // Original tab indices remain intact. Weather is appended as the fifth tab.
  for(let i=0;i<4;i++){await b.request('key',{name:'Right'});await wait(150);}
  await wait(1000);await shot('weather-options');
  log=fs.readFileSync(game.log,'utf8');
  assert.match(log,/options: layout tab 4 target/,'Weather page is reachable by actual input');
  await b.request('key',{name:'Escape'});await wait(600);
  await set({enabled:0});await wait(600);await shot('restored');
  receipt.finalTick=await symbols.read(b,'tick');
  receipt.stop=await games.stop(game.id);assert.equal(receipt.stop.exit,0);
  fs.copyFileSync(game.log,path.join(out,'game.log'));
  assert.match(fs.readFileSync(path.join(out,'game.log'),'utf8'),/device open \(dummy driver/,'Automated audio must stay muted');
  assert.ok(fs.statSync(path.join(out,'actual-mix.wav')).size>44100*4,'Actual mixed WAV must contain more than1second');
  receipt.limits='Gameplay hook proof is separate. Sampled rendered captures need inspection. No human visual/audio approval.';
  fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2));
  console.log(`PASS storm runtime: ${receipt.stages.length} stages, actual shader, native mix recording, Weather page and clean exit0`);
} finally {await games.stopAll();}

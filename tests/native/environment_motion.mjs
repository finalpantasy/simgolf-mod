// Actual presented course frames with weather, then UI. Hidden, muted and separate saves.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
const root=process.cwd(),out=path.join(root,'build/environment-motion');
fs.mkdirSync(out,{recursive:true});
const games=new Instances(root), wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const receipt={events:[],binarySha256:createHash('sha256').update(fs.readFileSync('build/native/golf.exe')).digest('hex'),limitations:'Actual presented course dump, 640px wide, before UI. Review close stills for fine shadow detail. No audio. No human art/motion acceptance.'};
try {
  const game=await games.launch({gameDir:path.join(root,'build/runtime-game'),
    mods:'[environment]\nenabled=0\n[art]\nlook=original\ntrees=upscaled\nbuildings=upscaled\npeople=upscaled\n',
    env:{SIMGOLF_FRONTEND:'original',SIMGOLF_SEED:'2',SIMGOLF_ART_DEFAULT:'upscaled',SIMGOLF_ART_DIR:'F:/dev/simgolf/art_local/upscaled',SIMGOLF_DISPLAY:'render=1920x1080;canvas=auto;window=1280x720;vsync=0;fps=30'}});
  receipt.instance=game.dir;
  const b=game.bridge,symbols=new Symbols(path.join(root,'data/symbols.json'));
  const paused=async want=>{
    const deadline=Date.now()+5000;
    while(Date.now()<deadline) {
      if(Boolean((await b.request('peek',{addr:0x59e7b8,type:'u32'})).value&4)===want)return;
      await wait(100);
    }
    assert.fail(`Actual HUD pause state did not become ${want}`);
  };
  const stamp=async label=>receipt.events.push({label,perf:await b.request('perf'),zoom:(await b.request('peek',{addr:0x4c2844,type:'u32'})).value,tick:await symbols.read(b,'tick')});
  await games.waitTitle(game);await new UI(game,symbols).newGame('sandbox');
  await b.request('move',{x:600,y:400});await wait(4000);
  assert.equal((await b.request('peek',{addr:0x4c2844,type:'u32'})).value,4);
  for(const [key,value] of Object.entries({enabled:'1',hour:'14',day_night:'1',cycle_minutes:'1',weather:'clear',cloud_strength:'0.65'}))await b.request('mods_set',{key:`environment.${key}`,value});
  await wait(1600);
  await b.request('hddump',{path:path.join(out,'cycle.rgb').replaceAll('\\','/')});
  await stamp('cycle start, closest zoom');
  await games.screenshot(game,path.join(out,'day.png'),2,true);
  await wait(6500);
  await games.screenshot(game,path.join(out,'dusk.png'),2,true);await stamp('dusk');
  await wait(5500);
  await b.request('wclick',{x:1250,y:23});await paused(true);
  await stamp('actual pause');await wait(1500);
  await b.request('wclick',{x:1220,y:23});await paused(false);
  await stamp('actual resume');await wait(7000);
  await games.screenshot(game,path.join(out,'night.png'),2,true);
  await b.request('hddump',{});await wait(250);await stamp('cycle end');
  for(const [key,value] of Object.entries({day_night:'0',hour:'14',weather:'rain'}))await b.request('mods_set',{key:`environment.${key}`,value});
  await wait(1200);
  await b.request('hddump',{path:path.join(out,'rain-camera.rgb').replaceAll('\\','/')});
  await stamp('rain start');
  const cameraBefore=await symbols.read(b,'camera_tile_x');
  await b.request('keydown',{name:'d'});await wait(700);await b.request('keyup',{name:'d'});await wait(650);
  const cameraAfter=await symbols.read(b,'camera_tile_x');assert.notEqual(cameraBefore,cameraAfter,'Actual pan moves camera');
  receipt.pan={cameraBefore,cameraAfter};await stamp('pan');
  for(const [text,want] of [['x',2],['x',1],['z',2],['z',4]]) {
    await b.request('text',{text});await wait(650);
    assert.equal((await b.request('peek',{addr:0x4c2844,type:'u32'})).value,want);await stamp(`zoom ${want}`);
  }
  await b.request('key',{name:'PageUp'});await wait(1500);await stamp('rotation');
  await games.screenshot(game,path.join(out,'rain-camera.png'),2,true);
  await b.request('hddump',{});await wait(300);
  assert.ok(receipt.events.at(-1).tick>receipt.events[0].tick,'Original simulation advances through actual play');
  receipt.stop=await games.stop(game.id);assert.equal(receipt.stop.exit,0);
  fs.copyFileSync(game.log,path.join(out,'game.log'));
  fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2));
  console.log(`PASS environment motion: ${receipt.events.length} actual input stages, clean exit0`);
} finally {await games.stopAll();}

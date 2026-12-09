// Actual play-zoom rain, clouds and flash-only storm, hidden and muted.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
const root=process.cwd(),out=path.join(root,process.env.SIMGOLF_RAIN_OUT||'build/weather-fisher-review');
fs.mkdirSync(out,{recursive:true});
const hash=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const wait=ms=>new Promise(r=>setTimeout(r,ms)),games=new Instances(root);
const wav=path.join(out,'actual-mix.wav');
assert.ok(process.env.SIMGOLF_WEATHER_AUDIO_DIR,'Explicit local recorded weather pack required');
const receipt={binarySha256:hash('build/native/golf.exe'),harnessSha256:hash('tests/native/environment_fisher_storm_review.mjs'),
  harnessPath:'tests/native/environment_fisher_storm_review.mjs',stages:[],anchors:[],limitations:'Actual zoom4, fresh seeded sandbox, gameplay-weather off for presentation review. Muted dummy-driver mix with measured clock anchors, not physical device latency or human approval.'};
const save=()=>fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2));
let audioFile;
try {
  const game=await games.launch({waitMs:90000,gameDir:path.join(root,'build/runtime-game'),
    mods:'[environment]\nenabled=1\nhour=14\nweather=clear\ncloud_strength=0\ncast_shadows=0\ngameplay=0\nweather_volume=70\n[art]\nlook=original\ntrees=upscaled\nbuildings=upscaled\npeople=upscaled\n[audio]\nmusic=0\nmaster=70\neffects=70\n',
    env:{SIMGOLF_DIALOGS:'original',SIMGOLF_FRONTEND:'original',SIMGOLF_SEED:'2',SIMGOLF_ART_DEFAULT:'upscaled',
      SIMGOLF_ART_DIR:'F:/dev/simgolf/art_local/upscaled',SIMGOLF_TEST_MIXWAV:wav,
      SIMGOLF_DISPLAY:`render=1920x1080;canvas=auto;window=1280x720;vsync=0;fps=30;fpslog=${path.join(out,'frames.csv').replaceAll('\\','/')}`}});
  receipt.instance=game.dir;save();
  const b=game.bridge,symbols=new Symbols(path.join(root,'data/symbols.json'));
  const set=async values=>{for(const[key,value]of Object.entries(values))await b.request('mods_set',{key:`environment.${key}`,value:String(value)});};
  await games.waitTitle(game);await new UI(game,symbols).newGame('sandbox');
  await b.request('move',{x:600,y:400});await wait(3500);
  assert.equal((await b.request('peek',{addr:0x4c2844,type:'u32'})).value,4,'Actual closest zoom');
  assert.equal((await b.request('peek',{addr:0x59e7b8,type:'u32'})).value&4,0,'Actual game is running');
  await set({weather:'storm',rain_strength:1,cloud_strength:1,reduced_flashes:1});await wait(15000);
  audioFile=fs.openSync(wav,'r');const header=Buffer.alloc(44);
  const anchor=async()=>{
    const before=await b.request('ping');fs.readSync(audioFile,header,0,44,0);const after=await b.request('ping');
    assert.equal(header.toString('ascii',0,4),'RIFF');assert.equal(header.readUInt32LE(24),44100);
    const frames=header.readUInt32LE(40)/4;assert.ok(Number.isInteger(frames)&&44+frames*4<=fs.fstatSync(audioFile).size);
    receipt.anchors.push({beforeMs:before.real_ms,afterMs:after.real_ms,frames});
  };
  await anchor();await b.request('hddump',{path:path.join(out,'weather-review.rgb').replaceAll('\\','/')});
  receipt.startTick=await symbols.read(b,'tick');
  for(const[name,seconds,config]of [
    ['storm-flashes',54,{}],
  ]) {
    await set(config);
    receipt.stages.push({name,hostMs:(await b.request('ping')).real_ms,seconds,config,zoom:4});save();
    const until=Date.now()+seconds*1000;
    while(Date.now()<until){await anchor();await wait(20);}

  }
  await b.request('hddump',{});
  const until=Date.now()+3000;let closed;
  while(Date.now()<until){closed=/hd: dump closed, (\d+) frames/.exec(fs.readFileSync(game.log,'utf8'));if(closed)break;await wait(50);}
  assert.ok(closed,'Actual render-thread capture closure');
  const csv=fs.readFileSync(path.join(out,'weather-review.rgb.csv'),'utf8'),lines=csv.trim().split(/\r?\n/),dims=/w=(\d+),h=(\d+)/.exec(lines[0]);
  receipt.capturedFrames=lines.length-2;assert.ok(dims&&csv.endsWith('\n'));
  assert.equal(receipt.capturedFrames,Number(closed[1]));
  assert.equal(fs.statSync(path.join(out,'weather-review.rgb')).size,receipt.capturedFrames*Number(dims[1])*Number(dims[2])*3);
  await anchor();receipt.finalTick=await symbols.read(b,'tick');assert.ok(receipt.finalTick>receipt.startTick);
  fs.closeSync(audioFile);audioFile=undefined;
  await b.request('quit',{code:0});
  if(game.exited===null)await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('Shutdown timeout')),30000);game.ps.once('exit',()=>{clearTimeout(timer);resolve();});});
  receipt.stop=await games.stop(game.id);assert.equal(receipt.stop.exit,0);
  fs.copyFileSync(game.log,path.join(out,'game.log'));const log=fs.readFileSync(game.log,'utf8');
  assert.match(log,/device open \(dummy driver/);assert.match(log,/recorded rain layers 3\/3 loaded/);assert.match(log,/recorded thunder variants 4\/4/);
  assert.match(log,/weather: backend 2 shader_compiled 1 receiver 1/);
  receipt.lightning=[...log.matchAll(/weather: lightning event (\d+) seconds ([\d.]+) host_ms ([\d.]+)/g)].map(m=>({id:Number(m[1]),seconds:Number(m[2]),hostMs:Number(m[3])}));
  receipt.thunder=[...log.matchAll(/weather: thunder event (\d+) seconds ([\d.]+) host_ms ([\d.]+)/g)].map(m=>({id:Number(m[1]),seconds:Number(m[2]),hostMs:Number(m[3])}));
  receipt.recordedThunder=[...log.matchAll(/weather: recorded thunder event (\d+) variant (\d+)/g)].map(m=>({id:Number(m[1]),variant:Number(m[2])}));
  assert.ok(receipt.recordedThunder.length>=4,'Four actual recorded cues including warmup');
  assert.equal(new Set(receipt.recordedThunder.slice(0,4).map(e=>e.variant)).size,4,'Actual first shuffle bag uses all four sounds');
  assert.ok(receipt.lightning.length&&receipt.thunder.length,'Actual occasional flash and delayed recorded thunder');
  assert.ok(receipt.anchors.length>250);assert.equal(hash('build/native/golf.exe'),receipt.binarySha256);
  const times=lines.slice(2).map(x=>Number(x.split(',')[1]));receipt.maxFrameGapMs=Math.max(...times.slice(1).map((t,i)=>t-times[i]));assert.ok(receipt.maxFrameGapMs<250,'Continuous motion capture without long frame gaps');receipt.result='PASS current fixed storm motion, occasional flashes and installed local recorded rain/thunder mix, clean exit0';save();console.log(receipt.result);
} catch(e){receipt.error=String(e);save();throw e;}finally{if(audioFile!==undefined)fs.closeSync(audioFile);await games.stopAll();}

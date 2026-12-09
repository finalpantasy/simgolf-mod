// Actual frames and native mixed samples, with measured sample/host anchors.
// Automated capture stays on the hidden desktop and SDL's dummy audio driver.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
const root=process.cwd(),out=path.join(root,process.env.SIMGOLF_AV_OUT||'build/environment-audiovisual');
fs.mkdirSync(out,{recursive:true});
const wav=path.join(out,'actual-mix.wav'),games=new Instances(root);
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const hash=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const receipt={binarySha256:hash('build/native/golf.exe'),anchors:[],stages:[],
  limits:'Actual native mix on dummy driver, no speakers. WAV position anchors have buffer/poll uncertainty; not sample-exact physical output latency. No human visual/audio approval.'};
const save=()=>fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2));
let audioFile;
try{
  const game=await games.launch({gameDir:path.join(root,'build/runtime-game'),
    mods:'[environment]\nenabled=0\n[art]\nlook=original\ntrees=upscaled\nbuildings=upscaled\npeople=upscaled\n[audio]\nmusic=0\nmaster=70\neffects=70\n',
    env:{SIMGOLF_FRONTEND:'original',SIMGOLF_SEED:'2',SIMGOLF_ART_DEFAULT:'upscaled',
      SIMGOLF_ART_DIR:'F:/dev/simgolf/art_local/upscaled',SIMGOLF_TEST_MIXWAV:wav,
      SIMGOLF_DISPLAY:'render=1920x1080;canvas=auto;window=1280x720;vsync=0;fps=30'}});
  receipt.instance=game.dir;save();
  const b=game.bridge,symbols=new Symbols(path.join(root,'data/symbols.json'));
  const set=async values=>{for(const [key,value]of Object.entries(values))await b.request('mods_set',{key:`environment.${key}`,value:String(value)});};
  await games.waitTitle(game);await new UI(game,symbols).newGame('sandbox');
  await b.request('move',{x:600,y:400});await wait(2500);
  for(let i=0;i<2;i++){await b.request('text',{text:'x'});await wait(500);}
  assert.equal((await b.request('peek',{addr:0x4c2844,type:'u32'})).value,1);
  audioFile=fs.openSync(wav,'r');
  const header=Buffer.alloc(44);
  const anchor=async()=>{
    const before=await b.request('ping');
    fs.readSync(audioFile,header,0,44,0);
    const bytes=header.readUInt32LE(40);
    const after=await b.request('ping');
    assert.equal(header.toString('ascii',0,4),'RIFF');
    assert.equal(header.readUInt32LE(24),44100);
    assert.equal(header.readUInt16LE(22),2);
    assert.equal(header.readUInt16LE(34),16);
    assert.equal(bytes%4,0);
    assert.ok(bytes+44<=fs.fstatSync(audioFile).size);
    const item={beforeMs:before.real_ms,afterMs:after.real_ms,frames:bytes/4};
    assert.ok(!receipt.anchors.length||item.frames>=receipt.anchors.at(-1).frames);
    receipt.anchors.push(item);
  };
  const captureFor=async(ms)=>{
    const end=Date.now()+ms;
    while(Date.now()<end){await anchor();await wait(80);}
    await anchor();save();
  };
  await set({enabled:1,weather:'storm',hour:14,day_night:0,reduced_flashes:0,weather_volume:70});
  await anchor();
  await b.request('hddump',{path:path.join(out,'weather-review.rgb').replaceAll('\\','/')});
  receipt.stages.push({name:'storm',hostMs:(await b.request('ping')).real_ms});
  receipt.startTick=await symbols.read(b,'tick');
  await captureFor(30000);
  await games.screenshot(game,path.join(out,'storm.png'),2,true);
  await set({weather:'clear',hour:0,reduced_flashes:1});
  receipt.stages.push({name:'night',hostMs:(await b.request('ping')).real_ms});
  await captureFor(9000);
  await games.screenshot(game,path.join(out,'night.png'),2,true);
  await b.request('hddump',{});
  // The render thread closes/flushed capture files on its next frame. A quit
  // immediately after the bridge reply can leave partial stdio buffers.
  const closeEnd=Date.now()+3000;
  while(Date.now()<closeEnd&&!/hd: dump closed, \d+ frames/.test(fs.readFileSync(game.log,'utf8')))await wait(50);
  const closed=/hd: dump closed, (\d+) frames/.exec(fs.readFileSync(game.log,'utf8'));
  assert.ok(closed,'Render thread confirms capture file closure before quit');
  const csv=fs.readFileSync(path.join(out,'weather-review.rgb.csv'),'utf8');
  const lines=csv.trim().split(/\r?\n/),dims=/w=(\d+),h=(\d+)/.exec(lines[0]);
  assert.ok(dims&&csv.endsWith('\n'),'Complete capture dimensions and final row');
  receipt.capturedFrames=lines.length-2;
  assert.equal(receipt.capturedFrames,Number(closed[1]));
  assert.equal(fs.statSync(path.join(out,'weather-review.rgb')).size,receipt.capturedFrames*Number(dims[1])*Number(dims[2])*3);
  await anchor();
  receipt.finalTick=await symbols.read(b,'tick');
  assert.ok(receipt.finalTick>receipt.startTick,'Original simulation advances');
  fs.closeSync(audioFile);audioFile=undefined;
  receipt.stop=await games.stop(game.id);assert.equal(receipt.stop.exit,0);
  fs.copyFileSync(game.log,path.join(out,'game.log'));
  const log=fs.readFileSync(path.join(out,'game.log'),'utf8');
  assert.match(log,/device open \(dummy driver/,'No speakers');
  assert.match(log,/weather: backend 2 shader_compiled 1 receiver 1/,'Actual D3D shader');
  receipt.lightning=[...log.matchAll(/weather: lightning event (\d+) seconds ([\d.]+) host_ms ([\d.]+)/g)].map(m=>({id:Number(m[1]),seconds:Number(m[2]),hostMs:Number(m[3])}));
  receipt.thunder=[...log.matchAll(/weather: thunder event (\d+) seconds ([\d.]+) host_ms ([\d.]+)/g)].map(m=>({id:Number(m[1]),seconds:Number(m[2]),hostMs:Number(m[3])}));
  assert.ok(receipt.lightning.length>=1&&receipt.thunder.length>=1,'Actual storm events');
  assert.ok(receipt.anchors.length>250,'Measured audio/host clock coverage');
  assert.equal(hash('build/native/golf.exe'),receipt.binarySha256,'Unchanged binary');
  receipt.harnessSha256=hash('tests/native/environment_audiovisual.mjs');
  receipt.result='PASS actual storm/night frames, native mix and measured clock anchors';save();
  console.log(receipt.result,receipt.anchors.length,'anchors',receipt.lightning.length,'flashes',receipt.thunder.length,'thunders');
}catch(e){receipt.error=String(e);save();throw e;}finally{
  if(audioFile!==undefined)fs.closeSync(audioFile);
  await games.stopAll();
}

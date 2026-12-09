// Fixed rain comparison at actual play zoom. Hidden desktop and muted by Instances.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
const root=process.cwd(),out=path.join(root,process.env.SIMGOLF_RAIN_OUT||'build/weather-irregular-review');
fs.mkdirSync(out,{recursive:true});
const games=new Instances(root),wait=ms=>new Promise(r=>setTimeout(r,ms));
const hash=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const receipt={runs:[],harnessSha256:hash('tests/native/environment_irregular_rain.mjs'),
  limitations:'Fresh seeded sandbox, actual zoom4, fixed weather and capture workload. Sequential observations, not a controlled performance benchmark. Silent visual review. Thunder remains Blocked.'};
const save=()=>fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2));
try {
  for(const [label,exe,amount,shader] of [
    ['before','build/weather-irregular-baseline/golf.exe',1,1],
    ['after','build/native/golf.exe',1,1],
    ['steady','build/native/golf.exe',.65,1],
    ['light','build/native/golf.exe',.25,1],
    ['fallback','build/native/golf.exe',1,0],
  ].filter(([label])=>!process.env.SIMGOLF_RAIN_CASES||process.env.SIMGOLF_RAIN_CASES.split(',').includes(label))) {
    const run={label,binarySha256:hash(exe),rain:amount,shader};receipt.runs.push(run);save();
    const game=await games.launch({waitMs:90000,exe,gameDir:path.join(root,'build/runtime-game'),
      mods:`[environment]\nenabled=1\nhour=14\nweather=rain\nrain_strength=${amount}\ncloud_strength=0.65\ncast_shadows=0\ngameplay=0\nshader=${shader}\n[art]\nlook=original\ntrees=upscaled\nbuildings=upscaled\npeople=upscaled\n`,
      env:{SIMGOLF_DIALOGS:'original',SIMGOLF_FRONTEND:'original',SIMGOLF_SEED:'2',SIMGOLF_ART_DEFAULT:'upscaled',
        SIMGOLF_ART_DIR:'F:/dev/simgolf/art_local/upscaled',
        SIMGOLF_DISPLAY:`render=1920x1080;canvas=auto;window=1280x720;vsync=0;fps=30;fpslog=${path.join(out,label+'-frames.csv').replaceAll('\\','/')}`}});
    run.instance=game.dir;save();
    const b=game.bridge,symbols=new Symbols(path.join(root,'data/symbols.json'));
    await games.waitTitle(game);await new UI(game,symbols).newGame('sandbox');
    await b.request('move',{x:600,y:400});await wait(10000);
    run.zoom=(await b.request('peek',{addr:0x4c2844,type:'u32'})).value;assert.equal(run.zoom,4);
    assert.equal((await b.request('peek',{addr:0x59e7b8,type:'u32'})).value&4,0);
    run.startTick=await symbols.read(b,'tick');run.startMs=(await b.request('ping')).real_ms;
    const raw=path.join(out,label+'.rgb');
    await b.request('hddump',{path:raw.replaceAll('\\','/')});await wait(10000);await b.request('hddump',{});
    const until=Date.now()+3000;let closed;
    while(Date.now()<until){closed=/hd: dump closed, (\d+) frames/.exec(fs.readFileSync(game.log,'utf8'));if(closed)break;await wait(50);}
    assert.ok(closed,'Render-thread capture closure');
    const csv=fs.readFileSync(raw+'.csv','utf8'),lines=csv.trim().split(/\r?\n/),dims=/w=(\d+),h=(\d+)/.exec(lines[0]);
    assert.ok(dims&&csv.endsWith('\n'));run.frames=lines.length-2;assert.equal(run.frames,Number(closed[1]));
    assert.equal(fs.statSync(raw).size,run.frames*Number(dims[1])*Number(dims[2])*3);
    const times=lines.slice(2).map(x=>Number(x.split(',')[1]));
    run.maxFrameGapMs=Math.max(...times.slice(1).map((t,i)=>t-times[i]));
    assert.ok(run.maxFrameGapMs<250,'Continuous capture');
    run.endTick=await symbols.read(b,'tick');assert.ok(run.endTick>run.startTick);
    run.still=await games.screenshot(game,path.join(out,label+'-full.png'),2,true);
    delete run.still.png;
    await b.request('quit',{code:0});
    if(game.exited===null)await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('Shutdown timeout')),30000);game.ps.once('exit',()=>{clearTimeout(timer);resolve();});});
    run.stop=await games.stop(game.id);assert.equal(run.stop.exit,0);
    fs.copyFileSync(game.log,path.join(out,label+'-game.log'));
    const log=fs.readFileSync(game.log,'utf8');
    assert.match(log,shader?/weather: backend 2 shader_compiled 1 receiver 1/:/weather: backend 1/);
    assert.equal(hash(exe),run.binarySha256);run.result='PASS';save();console.log(label,run.frames,run.maxFrameGapMs);
  }
  receipt.result='PASS fixed rain at zoom4, all exits0';save();
}catch(e){receipt.error=String(e);save();throw e;}finally{await games.stopAll();}

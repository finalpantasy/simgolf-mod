// User-equivalent storm from startup, full weather gameplay, hidden and muted.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Instances as HiddenInstances} from '../../tools/mcp/simgolf/lib/instances.js';
import {pathToFileURL} from 'node:url';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
const root=process.cwd(),normalHost=process.env.SIMGOLF_STORM_NORMAL_HOST==='1';
const out=path.join(root,`build/weather-crash-20261015/${normalHost?'normal-host':'exact-startup'}`);fs.mkdirSync(out,{recursive:true});
let Instances=HiddenInstances;
if(normalHost) {
  // Preserve the shared hidden-desktop/job owner while exercising the human
  // host path without --headless. Mute and hidden desktop remain mandatory.
  const ghost=path.join(out,'ghost-normal.ps1');
  let ps=fs.readFileSync('tools/ghost_launch.ps1','utf8');
  ps=ps.replace('$root = (Resolve-Path "$PSScriptRoot/..").Path',`$root = '${root.replaceAll("'","''")}'`)
    .replace('--headless --mute --log','--mute --log')
    .replace('$env:SIMGOLF_HEADLESS = "1"','$env:SIMGOLF_HEADLESS = "0"')
    .replace('(Join-Path $PSScriptRoot "refresh_gamelock.ps1")','(Join-Path $root "tools/refresh_gamelock.ps1")');
  assert.ok(ps.includes('CreateDesktopW')&&!ps.includes('--headless --mute --log'));fs.writeFileSync(ghost,ps);
  let lib=fs.readFileSync('tools/mcp/simgolf/lib/instances.js','utf8');
  for(const file of ['bridge.js','png.js'])lib=lib.replace(`'./${file}'`,JSON.stringify(pathToFileURL(path.join(root,'tools/mcp/simgolf/lib',file)).href));
  lib=lib.replace("path.join(this.root, 'tools', 'ghost_launch.ps1')",JSON.stringify(ghost))
    .replace("SIMGOLF_HEADLESS: '1'","SIMGOLF_HEADLESS: '0'");
  const module=path.join(out,'instances-normal.mjs');fs.writeFileSync(module,lib);
  Instances=(await import(pathToFileURL(module).href)).Instances;
}
const games=new Instances(root),wait=ms=>new Promise(r=>setTimeout(r,ms));
const sha=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const receipt={binarySha256:sha('build/native/golf.exe'),runs:[],limits:'Hidden and muted. Same storm-from-start config, default golfer weather, audio/music and 1600x900 view. Original frontend used only for reproducible course creation. Dummy audio does not certify a physical device.'};
const save=()=>fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2));
let game;
try {
  for(const seed of (process.env.SIMGOLF_STORM_SEEDS||'2,19,255').split(',')) {
    const run={seed};receipt.runs.push(run);save();
    game=await games.launch({gameDir:path.join(root,'build/runtime-game'),waitMs:90000,
      mods:fs.readFileSync('build/weather-crash-20261015/mods.ini','utf8'),
      env:{SIMGOLF_DIALOGS:'original',SIMGOLF_FRONTEND:'original',SIMGOLF_SEED:seed,
        SIMGOLF_ART_DIR:'F:/dev/simgolf/art_local/upscaled',SIMGOLF_WEATHER_AUDIO_DIR:path.join(root,'art_local/weather-fisher-local'),
        SIMGOLF_DISPLAY:'render=1600x900;canvas=auto;window=1600x900;vsync=0;fps=60'}});
    run.instance=game.dir;save();const b=game.bridge,symbols=new Symbols(path.join(root,'data/symbols.json'));
    await games.waitTitle(game);await new UI(game,symbols).newGame('sandbox');await b.request('move',{x:600,y:400});
    run.startTick=await symbols.read(b,'tick');const start=Date.now();
    while(Date.now()-start<65000){await b.request('ping',{},5000);await wait(250);}
    run.finalTick=await symbols.read(b,'tick');assert.ok(run.finalTick>run.startTick);
    const log=fs.readFileSync(game.log,'utf8');
    assert.match(log,/recorded thunder variants 4\/4/);
    run.flashes=[...log.matchAll(/weather: lightning event (\d+)/g)].map(m=>+m[1]);
    run.thunder=[...log.matchAll(/weather: recorded thunder event (\d+) variant (\d+)/g)].map(m=>({id:+m[1],variant:+m[2]}));
    assert.ok(run.flashes.length>=3&&run.thunder.length>=3,'Repeated real flash/thunder events');
    assert.ok(new Set(run.thunder.map(e=>e.variant)).size>=3,'Distinct recorded cues');
    assert.doesNotMatch(log,/crash:|fatal:/);
    await games.screenshot(game,path.join(out,`seed-${seed}.png`),2,true);
    await b.request('quit',{code:0});if(game.exited===null)await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Quit timeout')),30000);game.ps.once('exit',()=>{clearTimeout(timer);resolve();});});
    assert.equal((await games.stop(game.id)).exit,0);
    fs.copyFileSync(game.log,path.join(out,`seed-${seed}.log`));run.result='PASS repeated storm events, simulation advances, clean exit0';save();console.log(`PASS seed${seed}: ${run.flashes.length}flashes/${run.thunder.length}recordings`);
  }
  receipt.result=`PASS ${receipt.runs.length} user-equivalent storm-from-start run(s)`;save();
}catch(e){receipt.error=String(e);save();if(game&&fs.existsSync(game.log)){fs.copyFileSync(game.log,path.join(out,'failed-game.log'));if(fs.existsSync(game.log+'.crash.txt'))fs.copyFileSync(game.log+'.crash.txt',path.join(out,'fault.crash.txt'));}throw e;}
finally{await games.stopAll();}

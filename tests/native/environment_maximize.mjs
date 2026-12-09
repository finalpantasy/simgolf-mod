import {execFileSync} from 'node:child_process';
// Real title-bar commands against the SDL game window, hidden and muted.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Instances as HiddenInstances} from '../../tools/mcp/simgolf/lib/instances.js';
import {pathToFileURL} from 'node:url';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
const root=process.cwd(),normalHost=true;
const out=path.join(root,`build/weather-maximize/${process.env.SIMGOLF_MAX_STAGE||'review'}`);fs.mkdirSync(out,{recursive:true});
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
const exe=process.env.SIMGOLF_MAX_EXE||path.join(root,'build/native/golf.exe');
const receipt={binarySha256:createHash('sha256').update(fs.readFileSync(exe)).digest('hex'),actions:[]};
const save=()=>fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2));
let game;
try {
 game=await games.launch({exe,waitMs:90000,gameDir:path.join(root,'build/runtime-game'),mods:'[environment]\nenabled=1\nday_night=0\nhour=14\ncycle_minutes=2\nweather=storm\nregional_weather=0\ncloud_strength=0.85\nrain_strength=1\ncast_shadows=1\nblack_background=1\n[art]\nlook=original\ntrees=upscaled\nbuildings=upscaled\npeople=upscaled\n',env:{SIMGOLF_DIALOGS:'original',SIMGOLF_FRONTEND:'original',SIMGOLF_SEED:'2',SIMGOLF_ART_DIR:'F:/dev/simgolf/art_local/upscaled',SIMGOLF_WEATHER_AUDIO_DIR:path.join(root,'art_local/weather-fisher-local'),SIMGOLF_DISPLAY:process.env.SIMGOLF_MAX_DISPLAY||'display=windowed;window=1600x900'}});
 receipt.instance=game.dir;receipt.pid=game.pid;save();
 const b=game.bridge,symbols=new Symbols(path.join(root,'data/symbols.json'));
 await games.waitTitle(game);await new UI(game,symbols).newGame('sandbox');await b.request('move',{x:600,y:400});await wait(3000);
 for(const zoom of [4,1]) {
  for(let i=0;i<4;++i){const z=(await b.request('peek',{addr:0x4c2844,type:'u32'})).value;if(z===zoom)break;await b.request('text',{text:z>zoom?'x':'z'});await wait(500);}
  assert.equal((await b.request('peek',{addr:0x4c2844,type:'u32'})).value,zoom);
  for(let cycle=0;cycle<4;++cycle)for(const action of ['maximize','restore']) {
   const entry={action,zoom,cycle};receipt.actions.push(entry);save();
   const start=await symbols.read(b,'tick');
   const args=['-NoProfile','-File','tests/native/window_command.ps1','-GamePid',String(game.pid),'-Desktop',`SimGolfGhost-${process.pid}-${game.id}`,'-Action',action];
   entry.window=JSON.parse(execFileSync('powershell.exe',args,{windowsHide:true,encoding:'utf8'}));save();
   assert.equal(entry.window.maximized,action==='maximize');
   await wait(1200);await b.request('ping',{},5000);
   entry.tickBefore=start;entry.tickAfter=await symbols.read(b,'tick');assert.ok(entry.tickAfter>start);
   const shot=await games.screenshot(game,path.join(out,`${zoom}-${cycle}-${action}.png`),2,true);
   entry.renderSize=[shot.png.readUInt32BE(16),shot.png.readUInt32BE(20)];
   // WM_SYSCOMMAND is posted asynchronously. IsZoomed can update before the
   // client size, so compare against the window after the presented capture.
   entry.commandWindow=entry.window;
   entry.window=JSON.parse(execFileSync('powershell.exe',[...args.slice(0,-1),'inspect'],{windowsHide:true,encoding:'utf8'}));
   assert.equal(entry.window.maximized,action==='maximize');
   if(!process.env.SIMGOLF_MAX_DISPLAY?.includes('render='))assert.deepEqual(entry.renderSize,[entry.window.width,entry.window.height]);
   entry.pass=true;save();console.log(`PASS ${zoom} ${cycle} ${action} ${entry.renderSize}`);
  }
 }
 await wait(12000);await b.request('ping',{},5000);
 const log=fs.readFileSync(game.log,'utf8');receipt.flashes=[...log.matchAll(/weather: lightning event (\d+)/g)].map(m=>+m[1]);assert.ok(receipt.flashes.length>=2);
 receipt.thunder=[...log.matchAll(/weather: recorded thunder event (\d+)/g)].length;assert.ok(receipt.thunder>=2);
 await b.request('quit',{code:0});if(game.exited===null)await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('Clean exit timeout')),30000);game.ps.once('exit',()=>{clearTimeout(timer);resolve();});});assert.equal((await games.stop(game.id)).exit,0);
 receipt.result='PASS 8 maximize/restore cycles, 16 transitions, storm flashes/thunder, advancing simulation, exit0';save();console.log(receipt.result);
}catch(e){receipt.error=String(e);save();console.error(e);if(game&&process.env.SIMGOLF_MAX_DEBUG_HOLD==='1'){console.log(`HANG INSPECT PID ${game.pid}`);await wait(45000);}process.exitCode=1;}
finally {if(game&&fs.existsSync(game.log))fs.copyFileSync(game.log,path.join(out,'game.log'));await games.stopAll();}

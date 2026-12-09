// Same hidden desktop, art, zoom and capture workload on old/current executables.
import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';import {UI} from '../../tools/mcp/simgolf/lib/ui.js';import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
const root=process.cwd(),out=path.join(root,'build/weather-capture-control');fs.mkdirSync(out,{recursive:true});
const games=new Instances(root),wait=ms=>new Promise(r=>setTimeout(r,ms));const receipt={runs:[],limitations:'Sequential observations with uncontrolled external machine load. Preserve every measured frame; no speed or causal guarantee.'};
const save=()=>fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2));
try{for(const[label,exe]of [['prior','build/weather-capture-control-bin/golf.exe'],['current','build/native/golf.exe']]){
 const game=await games.launch({waitMs:90000,exe,gameDir:path.join(root,'build/runtime-game'),mods:'[environment]\nenabled=1\nhour=14\nweather=rain\nrain_strength=1\ncloud_strength=1\ncast_shadows=0\ngameplay=0\n[art]\nlook=original\ntrees=upscaled\nbuildings=upscaled\npeople=upscaled\n',env:{SIMGOLF_DIALOGS:'original',SIMGOLF_FRONTEND:'original',SIMGOLF_SEED:'2',SIMGOLF_ART_DEFAULT:'upscaled',SIMGOLF_ART_DIR:'F:/dev/simgolf/art_local/upscaled',SIMGOLF_DISPLAY:`render=1920x1080;canvas=auto;window=1280x720;vsync=0;fps=30;fpslog=${path.join(out,label+'-frames.csv').replaceAll('\\','/')}`}});
 const b=game.bridge;await games.waitTitle(game);const symbols=new Symbols(path.join(root,'data/symbols.json'));await new UI(game,symbols).newGame('sandbox');await b.request('move',{x:600,y:400});await wait(10000);
 const run={label,binarySha256:createHash('sha256').update(fs.readFileSync(path.join(root,exe))).digest('hex'),segments:[]};receipt.runs.push(run);save();
 for(const capture of [false,true]){
  if(capture)await b.request('hddump',{path:path.join(out,label+'.rgb').replaceAll('\\','/')});
  const start=await b.request('ping'),tick=await symbols.read(b,'tick');await wait(8000);const end=await b.request('ping');
  assert.ok(await symbols.read(b,'tick')>tick);run.segments.push({capture,start:start.real_ms,end:end.real_ms});save();
  if(capture){await b.request('hddump',{});await wait(1000);}
 }
 await b.request('quit',{code:0});if(game.exited===null)await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('Shutdown timeout')),30000);game.ps.once('exit',()=>{clearTimeout(timer);resolve();});});
 run.stop=await games.stop(game.id);assert.equal(run.stop.exit,0);fs.copyFileSync(game.log,path.join(out,label+'-game.log'));save();
 const rows=fs.readFileSync(path.join(out,label+'-frames.csv'),'utf8').trim().split(/\r?\n/).slice(1).map(l=>l.split(',').map(Number));
 for(const segment of run.segments){const ms=rows.filter(r=>r[0]>segment.start&&r[0]<segment.end).map(r=>r[1]).filter(Number.isFinite).sort((a,b)=>a-b);assert.ok(ms.length>0);segment.frames=ms.length;segment.median=ms[Math.floor(ms.length*.5)];segment.p99=ms[Math.min(ms.length-1,Math.floor(ms.length*.99))];segment.max=ms.at(-1);}
 save();console.log(label,JSON.stringify(run.segments));
}receipt.result='PASS paired capture observations, all native exits0';save();}catch(e){receipt.error=String(e);save();throw e;}finally{await games.stopAll();}

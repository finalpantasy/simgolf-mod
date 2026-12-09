// Actual wide/close course and SDL fallback flashes. Hidden, muted, no injected weather clock.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
const root=process.cwd(),out=path.join(root,'build/weather-course-flash');fs.mkdirSync(out,{recursive:true});
const hash=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const wait=ms=>new Promise(r=>setTimeout(r,ms)),games=new Instances(root);
const receipt={binarySha256:hash('build/native/golf.exe'),captures:[],limits:'Actual native zoom1/4 and SDL fallback; natural sheet-lightning schedule. No physical sound or human art verdict. All automated output muted.'};
const save=()=>fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2));let game;
try {
  game=await games.launch({waitMs:90000,gameDir:path.join(root,'build/runtime-game'),
    mods:'[environment]\nenabled=1\nweather=storm\nrain_strength=1\ncloud_strength=1\nblack_background=1\ncast_shadows=0\nreduced_flashes=1\ngameplay=0\n[art]\nlook=original\ntrees=upscaled\nbuildings=upscaled\npeople=upscaled\n[audio]\nmusic=0\n',
    env:{SIMGOLF_DIALOGS:'original',SIMGOLF_FRONTEND:'original',SIMGOLF_SEED:'2',SIMGOLF_ART_DIR:'F:/dev/simgolf/art_local/upscaled',
      SIMGOLF_WEATHER_AUDIO_DIR:path.join(root,'art_local/weather-fisher-local'),SIMGOLF_DISPLAY:'render=1920x1080;canvas=auto;window=1280x720;vsync=0;fps=30'}});
  receipt.instance=game.dir;save();const b=game.bridge,symbols=new Symbols(path.join(root,'data/symbols.json'));
  await games.waitTitle(game);await new UI(game,symbols).newGame('sandbox');await b.request('move',{x:600,y:400});await wait(3000);
  receipt.startTick=await symbols.read(b,'tick');
  const readZoom=async()=>(await b.request('peek',{addr:0x4c2844,type:'u32'})).value;
  const zoom=async want=>{for(let attempt=0;attempt<4&&await readZoom()!==want;++attempt){const z=await readZoom();await b.request('text',{text:z>want?'x':'z'});await wait(500);}assert.equal(await readZoom(),want);};
  for(const [name,want,shader]of [['wide',1,1],['close',4,1],['fallback',1,0]]) {
    await zoom(want);await b.request('mods_set',{key:'environment.shader',value:String(shader)});await wait(1000);
    assert.equal(await readZoom(),want);
    await games.screenshot(game,path.join(out,`${name}.png`),2,true);
    const closuresBefore=[...fs.readFileSync(game.log,'utf8').matchAll(/hd: dump closed, (\d+) frames/g)].length;
    const raw=path.join(out,`${name}.rgb`);await b.request('hddump',{path:raw.replaceAll('\\','/')});
    const stage={name,zoom:want,shader,startHostMs:(await b.request('ping')).real_ms};receipt.captures.push(stage);save();
    const end=Date.now()+24000;while(Date.now()<end){await b.request('ping');await wait(100);}
    await b.request('hddump',{});const closedDeadline=Date.now()+5000;
    let csv,lines,dims,closed;
    while(Date.now()<closedDeadline){
      const closures=[...fs.readFileSync(game.log,'utf8').matchAll(/hd: dump closed, (\d+) frames/g)];
      closed=closures.length>closuresBefore?Number(closures.at(-1)[1]):null;
      if(fs.existsSync(raw+'.csv')){csv=fs.readFileSync(raw+'.csv','utf8');lines=csv.trim().split(/\r?\n/);dims=/w=(\d+),h=(\d+)/.exec(lines[0]);if(dims&&csv.endsWith('\n')&&closed===lines.length-2&&fs.statSync(raw).size===(lines.length-2)*Number(dims[1])*Number(dims[2])*3)break;}await wait(100);
    }
    assert.ok(dims&&csv.endsWith('\n'));stage.frames=lines.length-2;
    assert.equal(closed,stage.frames,'Render thread closed complete capture');
    assert.equal(fs.statSync(raw).size,stage.frames*Number(dims[1])*Number(dims[2])*3);
    const times=lines.slice(2).map(x=>Number(x.split(',')[1]));stage.maxGapMs=Math.max(...times.slice(1).map((t,i)=>t-times[i]));assert.ok(stage.maxGapMs<250);
    stage.endHostMs=(await b.request('ping')).real_ms;save();
  }
  receipt.finalTick=await symbols.read(b,'tick');assert.ok(receipt.finalTick>receipt.startTick);
  await b.request('quit',{code:0});if(game.exited===null)await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Quit timeout')),30000);game.ps.once('exit',()=>{clearTimeout(timer);resolve();});});
  assert.equal((await games.stop(game.id)).exit,0);fs.copyFileSync(game.log,path.join(out,'game.log'));
  const log=fs.readFileSync(game.log,'utf8');assert.doesNotMatch(log,/crash:|fatal:/);assert.match(log,/recorded thunder variants 4\/4/);
  receipt.lightning=[...log.matchAll(/weather: lightning event (\d+) seconds ([\d.]+) host_ms ([\d.]+)/g)].map(m=>({id:+m[1],seconds:+m[2],hostMs:+m[3]}));
  assert.equal(hash('build/native/golf.exe'),receipt.binarySha256);
  receipt.result='PASS actual wide/close/fallback storm captures, natural flashes, simulation advances, exit0';save();console.log(receipt.result);
}catch(e){receipt.error=String(e);save();if(game&&fs.existsSync(game.log))fs.copyFileSync(game.log,path.join(out,'failed-game.log'));throw e;}
finally{await games.stopAll();}

// Close inspection of the reported tree-shadow collapse, using real zoom input.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import { Instances } from '../../tools/mcp/simgolf/lib/instances.js';
import { UI } from '../../tools/mcp/simgolf/lib/ui.js';
import { Symbols } from '../../tools/mcp/simgolf/lib/symbols.js';
const root = process.cwd();
const out = path.join(root, process.env.SIMGOLF_CLOSE_OUT || 'build/environment-close');
fs.mkdirSync(out, {recursive:true});
const games = new Instances(root);
const wait = ms => new Promise(resolve => setTimeout(resolve,ms));
const receipt = {zoom:[], captures:[], limitations:'Actual game zoom 4. Still captures require visual review. No human visual approval or largest-map performance claim.'};
try {
  const game = await games.launch({exe:process.env.SIMGOLF_CLOSE_EXE,gameDir:path.join(root,'build/runtime-game'),
    mods:'[environment]\nenabled=1\nhour=14\nday_night=0\nweather=clear\ncloud_strength=0\n[art]\nlook=original\ntrees=upscaled\nbuildings=upscaled\npeople=upscaled\n',
    env:{SIMGOLF_DIALOGS:'original',SIMGOLF_FRONTEND:'original',SIMGOLF_SEED:'2',SIMGOLF_ART_DEFAULT:'upscaled',SIMGOLF_ART_DIR:'F:/dev/simgolf/art_local/upscaled',SIMGOLF_DISPLAY:`render=1920x1080;canvas=auto;window=1280x720;vsync=0;fps=60;fpslog=${path.join(out,'frame-times.csv').replaceAll('\\','/')}`}});
  receipt.instance=game.dir;
  receipt.binarySha256=createHash('sha256').update(fs.readFileSync(path.resolve(root,process.env.SIMGOLF_CLOSE_EXE || 'build/native/golf.exe'))).digest('hex');
  const b=game.bridge;
  await games.waitTitle(game);
  const ui=new UI(game,new Symbols(path.join(root,'data/symbols.json')));
  await ui.newGame('sandbox');
  await wait(4000);
  await b.request('move',{x:600,y:400});
  await b.request('wclick',{x:1250,y:23});
  await wait(500);
  assert.ok((await b.request('peek',{addr:0x59e7b8,type:'u32'})).value&4,'Actual pause input');
  const readZoom=async()=> (await b.request('peek',{addr:0x4c2844,type:'u32'})).value;
  // Original letter controls consume SDL text events, as physical typing does.
  for(let i=0;i<2;i++){await b.request('text',{text:'x'});await wait(450);}
  assert.equal(await readZoom(),1,'Zoom out reaches 1');
  receipt.zoom.push(1);
  for(const [key,want] of [['z',2],['z',4],['x',2],['x',1],['z',2],['z',4]]) {
    await b.request('text',{text:key});await wait(450);
    const actual=await readZoom();
    assert.equal(actual,want,`Actual ${key} input reaches zoom ${want}`);
    receipt.zoom.push(actual);
  }
  for(const hour of (process.env.SIMGOLF_CLOSE_HOURS || '14,14.22447,9.77553,9').split(',')) {
    await b.request('mods_set',{key:'environment.hour',value:hour});
    const turns=new Set();
    for(let i=0;i<4;i++) {
      await wait(700);
      const rotation=(await b.request('peek',{addr:0x5685f4,type:'u32'})).value;
      turns.add(rotation);
      assert.equal(await readZoom(),4,'Close capture stays at zoom 4');
      const file=`hour-${hour}-rotation-${rotation}.png`;
      await games.screenshot(game,path.join(out,file),2,true);
      receipt.captures.push({hour,rotation,zoom:4,file});
      await b.request('key',{name:'PageUp'});
    }
    assert.equal(turns.size,4,'All four actual rotations');
  }
  await b.request('mods_set',{key:'environment.enabled',value:'0'});
  await wait(700);
  await games.screenshot(game,path.join(out,'original-zoom4.png'),2,true);
  // Full art-cache teardown can exceed the shared helper's five-second
  // timeout. Wait for the real launcher exit before asking it to clean up.
  await b.request('quit',{code:0});
  if(game.exited===null) await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error('Native shutdown exceeded 30 seconds')),30000);
    game.ps.once('exit',()=>{clearTimeout(timer);resolve();});
  });
  receipt.stop=await games.stop(game.id);
  assert.equal(receipt.stop.exit,0);
  fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2));
  console.log(`PASS close shadow runtime: zoom ${receipt.zoom.join(' -> ')}, ${receipt.captures.length} close captures, exit 0`);
} finally {await games.stopAll();}

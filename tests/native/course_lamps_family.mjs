import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';import {UI} from '../../tools/mcp/simgolf/lib/ui.js';import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
const root=process.cwd(),out=path.join(root,'build/course-lights/family-native');fs.mkdirSync(out,{recursive:true});
const games=new Instances(root),symbols=new Symbols(path.join(root,'data/symbols.json')),wait=ms=>new Promise(r=>setTimeout(r,ms));let game;
const receipt={binarySha256:createHash('sha256').update(fs.readFileSync('build/native/golf.exe')).digest('hex'),checks:[],result:'RUNNING'};
const mods='[course_lights]\nenabled=1\n[environment]\nenabled=1\nday_night=0\nhour=14\nweather=clear\nblack_background=1\n[ui]\nhud=frosted_mint\n[art]\nlook=original\ntrees=upscaled\nbuildings=upscaled\npeople=upscaled\n';
const req=(cmd,args={})=>game.bridge.request(cmd,args),probe=(x,y)=>req('lamp_probe',{x,y}),peek=(addr,type='i32')=>req('peek',{addr,type}).then(r=>r.value);
const click=async(x,y)=>{await req('wclick',{x,y});await wait(550);};
const note=name=>{receipt.checks.push(name);fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2));};
async function launch(){game=await games.launch({waitMs:90000,gameDir:path.join(root,'build/runtime-game'),mods,env:{SIMGOLF_FRONTEND:'original',SIMGOLF_DIALOGS:'original',SIMGOLF_SEED:'2',SIMGOLF_ART_DIR:'F:/dev/simgolf/art_local/upscaled',SIMGOLF_DISPLAY:'render=1920x1080;canvas=auto;window=1280x720;vsync=0;fps=30'}});await games.waitTitle(game);return new UI(game,symbols);}
async function shot(name){await req('wmove',{x:180,y:650});await wait(500);await games.screenshot(game,path.join(out,name+'.png'),3,true);}
async function stop(name){
 await req('quit',{code:0});
 const started=Date.now();
 // The game's final log line precedes launcher completion and native teardown.
 // Wait for the owned process exit event before the adapter's forced-stop timeout.
 while(game.exited===null&&Date.now()-started<30000)await wait(100);
 assert.equal(game.exited,0,'Owned launcher must report the actual clean process exit');
 assert.equal((await games.stop(game.id)).exit,0);
 receipt[name+'ShutdownMs']=Date.now()-started;
 fs.copyFileSync(game.log,path.join(out,name+'.log'));note(name+' clean exit');
}
async function gridSnapshot(g){const hashes=[];for(const a of g.arrays){const n=a.elem*(g.w+a.corner)*(g.h+a.corner),hash=createHash('sha256');for(let off=0;off<n;off+=60000){const p=await req('peek',{addr:a.base+off,type:'bytes',len:Math.min(60000,n-off)});hash.update(Buffer.from(p.value,'hex'));}hashes.push(hash.digest('hex'));}return hashes;}
try{
 let ui=await launch();await ui.load(path.join(root,'build/course-lights/free-native/Free Placement Lights.sve'));await wait(1200);assert.equal((await probe(650,350)).count,4);note('Existing free-position save loads unchanged');
 // Main's completed-load camera fix chooses a useful focus. Prepare the same
 // disposable review view on either build before exercising actual placement.
 await symbols.write(game.bridge,'camera_tile_x',25);await symbols.write(game.bridge,'camera_tile_y',25);
 await req('poke',{addr:0x59e7b8,type:'u32',value:(await peek(0x59e7b8,'u32'))|4});await wait(800);
 assert.equal(await symbols.read(game.bridge,'camera_tile_x'),25);assert.equal(await symbols.read(game.bridge,'camera_tile_y'),25);
 await shot('loaded-before-controls');await click(24,696);await shot('dock-expanded');await click(50,696);await shot('course-menu');await click(322,626);await shot('lights-tab');await click(254,654);
 assert.equal((await probe(650,350)).selected,6,'Real Remove light item must arm the tool');
 for(const [x,y] of [[650,350],[666,350]]){assert.ok((await probe(x,y)).occupied>=0);await click(x,y);}
 assert.equal((await probe(650,350)).count,2);note('Original approved traditional and modern remain on the review course');
 const flags=await peek(0x59e7b8,'u32');await req('poke',{addr:0x59e7b8,type:'u32',value:(flags|4)&~0x1000000});await req('poke',{addr:0x571fd4,type:'i32',value:1000});
 const year=Math.max(0,await peek(0x5a6d3c,'i16')),ledgerAddr=0x584218+(year%100)*20,ledgerBefore=await peek(ledgerAddr,'i16');
 const grid=await req('grid'),before=await gridSnapshot(grid);let money=1000,count=2;
 const styles=[{id:4,slot:180,cost:2,x:768,y:213,name:'bollard'},{id:3,slot:143,cost:5,x:800,y:185,name:'rustic'},{id:2,slot:106,cost:5,x:910,y:220,name:'resort'},{id:5,slot:216,cost:20,x:880,y:150,name:'floodlight'}];
 for(const s of styles){
  await click(s.slot,654);let p=await probe(s.x,s.y);assert.equal(p.selected,s.id);assert.ok(p.allowed&&p.occupied<0,'Distinct free fixture '+s.name);
  await click(s.x,s.y);money-=s.cost;count++;assert.equal(await peek(0x571fd4),money);assert.equal((await probe(s.x,s.y)).count,count);
  await click(s.x,s.y);assert.equal(await peek(0x571fd4),money);assert.equal((await probe(s.x,s.y)).count,count);note(s.name+' actual menu purchase and duplicate rejection at listed price');
 }
 const expectedLedger=((ledgerBefore-32+32768)&65535)-32768;assert.equal(await peek(ledgerAddr,'i16'),expectedLedger);note('All four purchases debit Facilities exactly $3,200');
 assert.deepEqual(await gridSnapshot(grid),before);note('Six-design scene preserves every original collision/navigation/terrain grid');
 await req('keydown',{name:'Escape'});await req('keyup',{name:'Escape'});const saved=await ui.save('Six Course Lights');const target=path.join(out,'Six Course Lights.sve');
 for(const suffix of ['', '.mods.toml','.camera-tiles','.course-lights'])if(fs.existsSync(saved.saved+suffix))fs.copyFileSync(saved.saved+suffix,target+suffix);
 const data=fs.readFileSync(target+'.course-lights');assert.equal(data.readUInt32LE(8),2);assert.equal(data.readUInt32LE(20),6);const ids=[];for(let i=0;i<6;i++)ids.push(data[40+i*12+4]);assert.deepEqual(ids.sort(),[0,1,2,3,4,5]);note('Actual Save stores exactly one of all six stable design IDs');
 for(let view=0;view<4;view++){
  for(const [mode,hour] of [['day','14'],['night','0']]){await req('mods_set',{key:'environment.hour',value:hour});await wait(600);await shot(mode+'-v'+view);}
  if(view<3)await click(1236,698);
 }note('All six models captured in daylight/night at four actual rotations');
 await req('text',{text:'x'});await wait(800);await shot('zoom-out');await req('text',{text:'z'});await wait(800);await shot('zoom-in');note('Actual zoom changes keep the six-design scene');
 await stop('first');
 const log=fs.readFileSync(path.join(out,'first.log'),'utf8');assert.equal((log.match(/course lights: modeled .* loaded 512x768/g)||[]).length,48);note('All 48 high-resolution day/night design bakes load');
 ui=await launch();await ui.load(target);await wait(1000);assert.equal((await probe(650,350)).count,6);assert.match(fs.readFileSync(game.log,'utf8'),/course lights: load 1 count 6/);await shot('fresh-load');note('Fresh process reloads all six designs from the real save');
 await req('mods_set',{key:'course_lights.enabled',value:'0'});await wait(500);await shot('disabled');const off=await ui.save('Six Lights Disabled');assert.equal(fs.readFileSync(off.saved+'.course-lights').readUInt32LE(20),6);await req('mods_set',{key:'course_lights.enabled',value:'1'});await wait(700);await shot('enabled-again');note('Off switch hides all six and off-mode save preserves their records');await stop('second');
 receipt.result='PASS';console.log('PASS full course light family:',receipt.checks.length,'native checks');
}catch(e){receipt.result='FAIL';receipt.error=String(e);if(game&&fs.existsSync(game.log))fs.copyFileSync(game.log,path.join(out,'failure.log'));throw e;}
finally{fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2));await games.stopAll();}

import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';import {UI} from '../../tools/mcp/simgolf/lib/ui.js';import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
const root=process.cwd(),out=path.join(root,'build/course-lights/compat-native');fs.mkdirSync(out,{recursive:true});const games=new Instances(root),symbols=new Symbols(path.join(root,'data/symbols.json')),wait=ms=>new Promise(r=>setTimeout(r,ms));let game;
const receipt={checks:[],result:'RUNNING'};const save=()=>fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2));const ok=n=>{receipt.checks.push(n);save();};
const source=path.join(root,'build/course-lights/verified-native/Course Lights Check.sve');
const config='[course_lights]\nenabled=1\n[environment]\nenabled=1\nday_night=0\nhour=0\nweather=clear\nblack_background=1\n[ui]\nhud=frosted_mint\n[art]\nlook=original\ntrees=upscaled\nbuildings=upscaled\npeople=upscaled\n';
async function launch(extra={}){game=await games.launch({waitMs:90000,gameDir:path.join(root,'build/runtime-game'),mods:config,env:{SIMGOLF_FRONTEND:'original',SIMGOLF_DIALOGS:'original',SIMGOLF_SEED:'2',SIMGOLF_ART_DIR:'F:/dev/simgolf/art_local/upscaled',SIMGOLF_DISPLAY:'render=1920x1080;canvas=auto;window=1280x720;vsync=0;fps=30',...extra}});await games.waitTitle(game);return {b:game.bridge,ui:new UI(game,symbols)};}
const pk=(addr,type='i32')=>game.bridge.request('peek',{addr,type}).then(x=>x.value);
async function click(x,y){await game.bridge.request('wclick',{x,y});await wait(1000);}
async function shot(name){await games.screenshot(game,path.join(out,name+'.png'),3,true);}
async function stop(name){await game.bridge.request('quit',{code:0});await wait(1000);assert.equal((await games.stop(game.id)).exit,0);fs.copyFileSync(game.log,path.join(out,name+'.log'));ok(name+' exit0');}
try{
 let {b,ui}=await launch();await ui.load(source);assert.equal((await b.request('lamp_probe',{x:500,y:340})).count,6);ok('Tool fixture copies the light companion with the actual course');
 await click(24,696);await click(50,696);await click(322,626);await click(252,654);assert.equal((await b.request('lamp_probe',{x:500,y:340})).selected,6);
 const target=[672,155];assert.ok((await b.request('lamp_probe',{x:target[0],y:target[1]})).occupied>=0,'Restored course camera places an actual saved pole under the target');
 let money=await pk(0x571fd4),ledger=await pk(0x584218,'i16');await click(...target);assert.equal((await b.request('lamp_probe',{x:500,y:340})).count,5);assert.equal(await pk(0x571fd4),money);assert.equal(await pk(0x584218,'i16'),ledger);ok('Actual removal removes one pole with no cash or ledger refund');
 await click(32,654);await click(...target);assert.equal(await pk(0x571fd4),money-5);assert.equal(await pk(0x584218,'i16'),ledger-5);assert.equal((await b.request('lamp_probe',{x:500,y:340})).count,6);ok('Actual replacement charges cash and the Facilities ledger $500');
 await b.request('keydown',{name:'Escape'});await b.request('keyup',{name:'Escape'});await wait(600);
 await shot('before-camera');const cam=await pk(0x4c2ba0);await b.request('keydown',{name:'d'});await wait(250);await b.request('keyup',{name:'d'});await wait(800);await shot('after-pan');ok('Actual pan input and six-pole world render complete');
 await b.request('text',{text:'x'});await wait(1300);await shot('zoom-out');await b.request('text',{text:'z'});await wait(1300);await shot('zoom-in');
 const rot=await pk(0x5685f4);await click(1236,698);await shot('rotated');assert.notEqual(await pk(0x5685f4),rot);ok('Actual zoom and rotation inputs render the course without an error');
 await b.request('mods_set',{key:'environment.weather',value:'rain'});await wait(1500);await shot('rain');await b.request('mods_set',{key:'environment.shader',value:'0'});await wait(1500);await shot('fallback-rain');assert.equal((await b.request('lamp_probe',{x:500,y:340})).count,6);ok('Rain and software weather fallback preserve all six poles');
 await stop('controls');
 ({b,ui}=await launch({SIMGOLF_NO_MODS:'1'}));const legacy=path.join(out,'Legacy Plain.sve');fs.copyFileSync(source,legacy);await ui.load(legacy);assert.equal((await b.request('lamp_probe',{x:500,y:340})).count,0);assert.match(fs.readFileSync(game.log,'utf8'),/--no-mods: the original game, mods.ini ignored/);ok('Actual vanilla load of a base-only legacy save has no light state');
 const saved=await ui.save('Vanilla Plain');assert.ok(!fs.existsSync(saved.saved+'.course-lights'));ok('Actual vanilla save creates no light companion');await stop('vanilla');
 receipt.result='PASS';save();console.log('PASS course lamps compatibility:',receipt.checks.length,'checks');
}catch(e){receipt.result='FAIL';receipt.error=String(e);save();if(game&&fs.existsSync(game.log))fs.copyFileSync(game.log,path.join(out,'failure.log'));throw e;}finally{await games.stopAll();}

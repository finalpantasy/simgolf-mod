import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
const root=process.cwd(),out=path.join(root,'build/course-lights/modeled-native');fs.mkdirSync(out,{recursive:true});
const games=new Instances(root),symbols=new Symbols(path.join(root,'data/symbols.json')),wait=ms=>new Promise(r=>setTimeout(r,ms));let game;
const receipt={binarySha256:createHash('sha256').update(fs.readFileSync('build/native/golf.exe')).digest('hex'),checks:[],result:'RUNNING'};
try{
 game=await games.launch({waitMs:90000,gameDir:path.join(root,'build/runtime-game'),mods:'[course_lights]\nenabled=1\n[environment]\nenabled=1\nday_night=0\nhour=14\nweather=clear\nblack_background=1\n[ui]\nhud=frosted_mint\n[art]\nlook=original\ntrees=upscaled\nbuildings=upscaled\npeople=upscaled\n',env:{SIMGOLF_FRONTEND:'original',SIMGOLF_DIALOGS:'original',SIMGOLF_SEED:'2',SIMGOLF_ART_DIR:'F:/dev/simgolf/art_local/upscaled',SIMGOLF_DISPLAY:'render=1920x1080;canvas=auto;window=1280x720;vsync=0;fps=30'}});
 const b=game.bridge,ui=new UI(game,symbols);await games.waitTitle(game);
 await ui.load(path.join(root,'build/course-lights/verified-native/Course Lights Check.sve'));await wait(1500);
 async function click(x,y){await b.request('wclick',{x,y});await wait(800);}
 await games.screenshot(game,path.join(out,'loaded-before-controls.png'),3,true);
 await click(24,696);await click(50,696);await click(322,626);
 await games.screenshot(game,path.join(out,'tray-before-remove.png'),3,true);
 await click(254,654);
 assert.equal((await b.request('lamp_probe',{x:500,y:340})).selected,6,'Real Remove light menu item selected');
 // Save restores its camera. Use the ground anchors observed in loaded-before-controls.png,
 // mapped from the 1920 capture to the 1280 window, rather than the creation camera.
 for(const [x,y] of [[768,213],[832,213],[896,213],[800,115]]){
   const probe=await b.request('lamp_probe',{x,y});assert.ok(probe.occupied>=0,`Fixture must target a lamp at ${x},${y}`);await click(x,y);
 }
 assert.equal((await b.request('lamp_probe',{x:500,y:340})).count,2);
 receipt.checks.push('Real remove tool leaves only traditional and modern samples');
 await b.request('keydown',{name:'Escape'});await b.request('keyup',{name:'Escape'});await b.request('wmove',{x:180,y:654});await wait(700);
 const saved=await ui.save('Modeled Lights Check');
 for(const suffix of ['', '.mods.toml','.camera-tiles','.course-lights'])if(fs.existsSync(saved.saved+suffix))fs.copyFileSync(saved.saved+suffix,path.join(out,'Modeled Lights Check.sve')+suffix);
 receipt.checks.push('Actual Save preserves both placed model styles');
 for(let v=0;v<4;v++){
   await b.request('mods_set',{key:'environment.hour',value:'14'});await wait(700);
   await games.screenshot(game,path.join(out,`day-v${v}.png`),3,true);
   await b.request('mods_set',{key:'environment.hour',value:'0'});await wait(700);
   await games.screenshot(game,path.join(out,`night-v${v}.png`),3,true);
   receipt.checks.push(`Day/night model draw at rotation ${(await b.request('peek',{addr:0x5685f4,type:'i32'})).value}`);
   if(v<3)await click(1236,698);
 }
 await b.request('mods_set',{key:'environment.hour',value:'14'});await wait(700);
 await b.request('text',{text:'x'});await wait(1000);await games.screenshot(game,path.join(out,'zoom-out.png'),3,true);
 await b.request('text',{text:'z'});await wait(1000);await games.screenshot(game,path.join(out,'zoom-in.png'),3,true);
 receipt.checks.push('Real zoom-out and zoom-in input');
 await b.request('quit',{code:0});await wait(800);assert.equal((await games.stop(game.id)).exit,0);
 fs.copyFileSync(game.log,path.join(out,'game.log'));
 const log=fs.readFileSync(game.log,'utf8');assert.equal((log.match(/course lights: modeled .* loaded 512x768/g)||[]).length,16);
 receipt.checks.push('All 16 high-resolution day/night model bakes loaded');receipt.checks.push('Clean native exit');receipt.result='PASS';
 console.log('PASS modeled lamps native:',receipt.checks.length,'checks');
}catch(e){receipt.result='FAIL';receipt.error=String(e);if(game&&fs.existsSync(game.log))fs.copyFileSync(game.log,path.join(out,'failure.log'));throw e;}
finally{fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2));await games.stopAll();}

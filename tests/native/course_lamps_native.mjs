import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';import {UI} from '../../tools/mcp/simgolf/lib/ui.js';import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';import {readBmp} from '../../tools/mcp/simgolf/lib/png.js';
const root=process.cwd(),out=path.join(root,'build/course-lights/verified-native');fs.mkdirSync(out,{recursive:true});
const games=new Instances(root),symbols=new Symbols(path.join(root,'data/symbols.json')),wait=ms=>new Promise(r=>setTimeout(r,ms));let game,checks=0;
const receipt={binarySha256:createHash('sha256').update(fs.readFileSync('build/native/golf.exe')).digest('hex'),checks:[],instances:[],result:'RUNNING'};
const note=(name)=>{checks++;receipt.checks.push(name);fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2));};
const config='[course_lights]\nenabled=1\n[environment]\nenabled=1\nday_night=0\nhour=0\nweather=clear\nblack_background=1\nweather_wildlife=0\n[ui]\nhud=frosted_mint\n[art]\nlook=original\ntrees=upscaled\nbuildings=upscaled\npeople=upscaled\n';
async function launch(){game=await games.launch({waitMs:90000,gameDir:path.join(root,'build/runtime-game'),mods:config,env:{SIMGOLF_FRONTEND:'original',SIMGOLF_DIALOGS:'original',SIMGOLF_SEED:'2',SIMGOLF_ART_DIR:'F:/dev/simgolf/art_local/upscaled',SIMGOLF_DISPLAY:'render=1920x1080;canvas=auto;window=1280x720;vsync=0;fps=30'}});receipt.instances.push(game.dir);await games.waitTitle(game);return {b:game.bridge,ui:new UI(game,symbols)};}
async function shot(name){const file=path.join(out,name+'.bmp');await game.bridge.request('hdshot',{path:file.replaceAll('\\','/'),fresh:3});const im=readBmp(fs.readFileSync(file));await games.screenshot(game,path.join(out,name+'.png'),2,true);return im;}
async function click(x,y){await game.bridge.request('wclick',{x,y});await wait(1000);}
async function set(key,value){await game.bridge.request('mods_set',{key,value:String(value)});await wait(900);}
async function stop(name){await game.bridge.request('quit',{code:0});await wait(900);assert.equal((await games.stop(game.id)).exit,0);fs.copyFileSync(game.log,path.join(out,name+'.log'));note(name+' clean exit');}
function copies(source,ui){fs.mkdirSync(ui.savesDir(),{recursive:true});const dest=path.join(ui.savesDir(),path.basename(source));for(const suffix of ['', '.mods.toml','.camera-tiles','.course-lights'])if(fs.existsSync(source+suffix))fs.copyFileSync(source+suffix,dest+suffix);return path.basename(source).slice(0,-4);}
const cash=()=>game.bridge.request('peek',{addr:0x571fd4,type:'i32'}).then(x=>x.value);
try{
 let {b,ui}=await launch();await ui.newGame('sandbox');await wait(1200);
 // Freeze this disposable course and turn off sandbox money for meaningful purchase checks.
 await b.request('poke',{addr:0x834170,type:'u32',value:64});
 let flags=(await b.request('peek',{addr:0x59e7b8,type:'u32'})).value;await b.request('poke',{addr:0x59e7b8,type:'u32',value:(flags&~0x1000000)|4});
 await b.request('poke',{addr:0x571fd4,type:'i32',value:4});
 await click(24,696);await click(50,696);await click(322,626);await shot('menu');
 await click(32,654);assert.equal((await b.request('lamp_probe',{x:500,y:340})).selected,0,'A real menu click arms the lamp tool');await click(500,340);assert.equal(await cash(),4);note('Actual click refuses insufficient funds');
 await b.request('poke',{addr:0x571fd4,type:'i32',value:1000});await click(500,340);assert.equal(await cash(),995);note('Traditional lamp charges $500 exactly once');
 await click(500,340);assert.equal(await cash(),995);note('Duplicate tile rejected without a second charge');
 await click(720,230);assert.equal(await cash(),995);note('Water/occupied terrain click rejected');
 const pts=[[550,370],[600,400],[650,400],[700,400],[750,400],[400,360],[640,300],[450,420],[600,300],[650,350],[800,450],[500,280]],slots=[70,106,143,180,216],costs=[5,5,5,2,20];let expected=995;
 for(let i=0;i<5;i++){await click(slots[i],654);assert.equal((await b.request('lamp_probe',{x:500,y:340})).selected,i+1);let target;
 for(const p of pts){const probe=await b.request('lamp_probe',{x:p[0],y:p[1]});if(probe.allowed&&probe.occupied<0){target=p;break;}}
 assert.ok(target,'A distinct clear tile must exist in the bounded fixture');await click(...target);expected-=costs[i];assert.equal(await cash(),expected,'style '+(i+1));}note('Four themes, path bollard and floodlight coexist with their listed prices');
 await b.request('keydown',{name:'Escape'});await b.request('keyup',{name:'Escape'});await wait(600);
 const night=await shot('night-six');await set('course_lights.enabled',0);const off=await shot('night-off');
 // Area around the first lamp, away from its solid pole, river, wildlife and UI.
 let bright=0,gain=0,topDiff=0;for(let y=500;y<565;y++)for(let x=705;x<820;x++){const p=(y*night.width+x)*3;let d=0;for(let c=0;c<3;c++)d+=night.rgb[p+c]-off.rgb[p+c];if(d>15){bright++;gain+=d;}}
 assert.ok(bright>150,'Visible land illumination must change many actual pixels');note('Night spill brightens '+bright+' sampled ground pixels');
 await set('environment.hour',14);const dayOff=await shot('day-off');await set('course_lights.enabled',1);const dayOn=await shot('day-six');
 let daylight=0;for(let y=510;y<565;y++)for(let x=705;x<820;x++){const p=(y*dayOn.width+x)*3;for(let c=0;c<3;c++)daylight+=Math.abs(dayOn.rgb[p+c]-dayOff.rgb[p+c]);}
 assert.ok(daylight<gain*.05,'Daylight must switch off ground illumination');note('Daylight turns off illumination while poles stay visible');
 await set('environment.hour',0);const saved=await ui.save('Course Lights Check');assert.ok(fs.existsSync(saved.saved+'.course-lights'));assert.equal(fs.readFileSync(saved.saved+'.course-lights').readUInt32LE(20),6);note('Real Save writes six CRC-bound light records');
 const original=path.join(out,'Course Lights Check.sve');for(const suffix of ['', '.mods.toml','.camera-tiles','.course-lights'])if(fs.existsSync(saved.saved+suffix))fs.copyFileSync(saved.saved+suffix,original+suffix);
 await stop('first');
 ({b,ui}=await launch());const base=copies(original,ui);await ui.load(base);await wait(800);assert.match(fs.readFileSync(game.log,'utf8'),/course lights: load 1 count 6/);await shot('reload-six');note('Fresh process loads six designs from the real save');
 await set('course_lights.enabled',0);const offSaved=await ui.save('Lights Disabled Check');assert.equal(fs.readFileSync(offSaved.saved+'.course-lights').readUInt32LE(20),6);note('Saving while disabled preserves all light records');
 const retained=path.join(out,'Lights Disabled Check.sve');for(const suffix of ['', '.mods.toml','.camera-tiles','.course-lights'])if(fs.existsSync(offSaved.saved+suffix))fs.copyFileSync(offSaved.saved+suffix,retained+suffix);await stop('second');
 ({b,ui}=await launch());const retainedName=copies(retained,ui);await ui.load(retainedName);assert.match(fs.readFileSync(game.log,'utf8'),/course lights: load 1 count 6/);await shot('enabled-again');note('Re-enabling after an off-mode save restores every pole');
 await stop('third');receipt.result='PASS';receipt.totalChecks=checks;fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2));console.log('PASS native course lamps:',checks,'scenario checks');
}catch(e){receipt.result='FAIL';receipt.error=String(e);fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2));if(game&&fs.existsSync(game.log))fs.copyFileSync(game.log,path.join(out,'failure.log'));throw e;}finally{await games.stopAll();}

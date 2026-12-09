import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';import {UI} from '../../tools/mcp/simgolf/lib/ui.js';import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
const root=process.cwd(),out=path.join(root,'build/course-lights',process.env.SIMGOLF_LAMP_REVIEW_DIR||'short-native');fs.mkdirSync(out,{recursive:true});
const games=new Instances(root),symbols=new Symbols(path.join(root,'data/symbols.json')),wait=ms=>new Promise(r=>setTimeout(r,ms));let game;
const receipt={binarySha256:createHash('sha256').update(fs.readFileSync('build/native/golf.exe')).digest('hex'),checks:[],result:'RUNNING'};
try{
 game=await games.launch({waitMs:90000,gameDir:path.join(root,'build/runtime-game'),mods:'[course_lights]\nenabled=1\n[environment]\nenabled=1\nday_night=0\nhour=14\nweather=clear\nblack_background=1\n[ui]\nhud=frosted_mint\n[art]\nlook=original\ntrees=upscaled\nbuildings=upscaled\npeople=upscaled\n',env:{SIMGOLF_FRONTEND:'original',SIMGOLF_DIALOGS:'original',SIMGOLF_SEED:'2',SIMGOLF_ART_DIR:'F:/dev/simgolf/art_local/upscaled',SIMGOLF_DISPLAY:'render=1920x1080;canvas=auto;window=1280x720;vsync=0;fps=30'}});
 const b=game.bridge;await games.waitTitle(game);await new UI(game,symbols).load(path.join(root,'build/course-lights/free-native/Free Placement Lights.sve'));await wait(1400);
 assert.equal((await b.request('lamp_probe',{x:650,y:350})).count,4);receipt.checks.push('Existing four-light free-position save loads unchanged');
 for(let v=0;v<4;v++){
  for(const [mode,hour] of [['day','14'],['night','0']]){
   await b.request('mods_set',{key:'environment.hour',value:hour});await b.request('wmove',{x:180,y:650});await wait(650);
   await games.screenshot(game,path.join(out,mode+'-v'+v+'.png'),3,true);
  }
  receipt.checks.push('Shortened day/night models at rotation '+(await b.request('peek',{addr:0x5685f4,type:'i32'})).value);
  if(v<3){await b.request('wclick',{x:1236,y:698});await wait(700);}
 }
 await b.request('quit',{code:0});await wait(700);assert.equal((await games.stop(game.id)).exit,0);fs.copyFileSync(game.log,path.join(out,'game.log'));
 const designCount=fs.readFileSync('data/course-lights.csv','utf8').split(/\r?\n/).filter(l=>l&&!l.startsWith('#')).length;
 assert.equal((fs.readFileSync(game.log,'utf8').match(/course lights: modeled .* loaded 512x768/g)||[]).length,designCount*8);
 receipt.checks.push('All '+designCount*8+' replacement bakes load; clean native exit');receipt.result='PASS';console.log('PASS shortened lamps native:',receipt.checks.length,'checks');
}catch(e){receipt.result='FAIL';receipt.error=String(e);if(game&&fs.existsSync(game.log))fs.copyFileSync(game.log,path.join(out,'failure.log'));throw e;}
finally{fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2));await games.stopAll();}

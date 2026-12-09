// Device-loss recovery through a real native game, menus, scrolling and saves.
import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import crypto from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
const root=process.cwd(),size=process.argv[2]||'1080',four=size==='4k';
const exe=process.env.SIMGOLF_QA_EXE||path.join(root,'build/native/golf.exe');
const gameDir=process.env.SIMGOLF_QA_GAME||path.join(root,'build/native_run/game');
const out=path.join(root,'build/graphics-reset',size);fs.mkdirSync(out,{recursive:true});
if(!process.env.GAMELOCK_SLOT)throw Error('Shared game lease required');
const hash=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const I=new Instances(root),S=new Symbols(path.join(root,'data/symbols.json'));
const result={exe:hash(exe),checks:[],size};
const wait=ms=>new Promise(r=>setTimeout(r,ms));let inst,B,ui;
const check=(ok,msg)=>{result.checks.push({ok,msg});console.log((ok?'ok ':'FAIL ')+msg);assert.ok(ok,msg);};
const watchdog=setTimeout(async()=>{await I.stopAll();process.exit(1)},480000);
const logs=()=>fs.readFileSync(inst.log,'utf8');
const resetPath=path.join(out,'reset-request');
const reset=async()=>{
 const before=(logs().match(/graphics resources recovered/g)||[]).length;
 fs.writeFileSync(resetPath,'reset');
 for(let n=0;n<100;n++){if((logs().match(/graphics resources recovered/g)||[]).length>before)return;await wait(100);}
 throw Error('Graphics recovery did not complete');
};
const click=async(x,y)=>{await B.request('wclick',{x,y});await wait(700)};
const key=async name=>{await B.request('key',{name});await wait(250)};
try {
 inst=await I.launch({exe,gameDir,mods:`[ui]\nfrontend=original\nhud=frosted_mint\ndialogs=original\n[art]\nlook=upscaled\n[display]\nwater=hd\n[map]\nscale=${four?10:4}\n`,env:{
  SIMGOLF_DIALOGS:'',SIMGOLF_FRONTEND:'original',SIMGOLF_PRO_SETUP:'original',SIMGOLF_SEED:'2',SIMGOLF_ART_DEFAULT:'upscaled',
  SIMGOLF_TEST_GRAPHICS_RESET_FILE:resetPath,SIMGOLF_UI_COVERAGE:'1',SIMGOLF_DIALOGS_LOG:'1',
  SIMGOLF_DISPLAY:`display=windowed;window=1920x1080;${four?'render=3840x2160;':''}fps=60;fpslog=${out}/frames.csv;art=upscaled;art_cache_mb=256;art_dir=F:/dev/simgolf/art_local/upscaled`
 }});
 B=inst.bridge;ui=new UI(inst,S);await I.waitTitle(inst);
 await reset();check((await B.request('ping')).pid===inst.pid,'title survives graphics reset in the same process');
 await ui.newGame('standard','easy');await wait(1500);
 // A live game clock can precede the first completed HD frame during cold
 // texture loading. Real window controls need its published hit regions.
 await I.screenshot(inst,path.join(out,'initial-course.png'),3,true);
 check(Number(await S.read(B,'money'))>0,'new career starts through actual title, difficulty and property clicks');
 if(!Number(await S.read(B,'paused_in_game')))await click(1808,34);
 check(Number(await S.read(B,'paused_in_game'))===1,'pause control freezes the running career');
 const money=Number(await S.read(B,'money'));
 await B.request('mods_set',{key:'ui.dialogs',value:'frosted_mint'});
 await click(36,1044);await wait(2000);await click(277,1044);
 for(let n=0;n<20 && !(await B.request('ping')).modal;n++)await wait(250);
 await wait(1200);
 check((await B.request('ping')).modal,'native in-course menu opens');
 await I.screenshot(inst,path.join(out,'menu-before.png'),2,true);
 for(let n=0;n<3;n++){
  await reset();await wait(1200);
  check((await B.request('ping')).modal,`menu stays open after reset ${n+1}`);
  check(Number(await S.read(B,'money'))===money,`career money survives reset ${n+1}`);
 }
 await I.screenshot(inst,path.join(out,'menu-after.png'),2,true);
 await key('Escape');check(!(await B.request('ping')).modal,'menu still responds to Escape after recovery');
 // Actual input, including low-memory art-cache eviction and all zoom levels.
 for(let round=0;round<3;round++) {
  for(const name of ['Left','Up','Right','Down'])for(let n=0;n<6;n++)await B.request('key',{name});
  for(const n of [-3,3,-2,2]){await B.request('wwheel',{x:960,y:540,n});await wait(350);}
  await reset();await wait(600);
  check((await B.request('ping')).pid===inst.pid,`scroll and zoom stress ${round+1} retains the running process`);
 }
 // Match the presented camera, not only the game-thread zoom request.
 const expectedZoom=(await B.request('peek',{addr:0x4c2844,type:'i32'})).value;
 let settled=false;
 for(let attempt=0;attempt<100;attempt++){
  const rows=fs.readFileSync(path.join(out,'frames.csv'),'utf8').split('\n').slice(0,-1)
   .map(row=>row.split(',')).filter(row=>row.length>=16&&row.every(v=>Number.isFinite(+v)));
  const frame=rows.at(-1);
  if(frame && +frame[14]===expectedZoom && +frame[9]===0 &&
     +frame[5]===await S.read(B,'camera_tile_x') && +frame[6]===await S.read(B,'camera_tile_y')){
   result.presentedCamera={zoom:+frame[14],x:+frame[5],y:+frame[6],glide:+frame[9]};settled=true;break;
  }
  await wait(100);
 }
 assert.ok(settled,'presenter must reach the requested camera before scene comparison');
 await I.screenshot(inst,path.join(out,'course-after.png'),2,true);
 check(!/fatal:|crash: exception/.test(logs()),'no fatal error or access violation during reset and scrolling stress');
 check((logs().match(/water: Direct3D 11 water pass ready/g)||[]).length>=2,'raw Direct3D water resources initialize again after loss');
 await click(277,1044);await wait(1000);
 const menu=[...logs().matchAll(/dialogs: item 0 at (\d+),(\d+) size (\d+)x(\d+) target (\d+)x(\d+) \[Save the Current Game\]/g)].at(-1);
 check(!!menu,'actual native Save menu item is available after recovery');
 const ratio=Number(menu[5])/1920;
 await click((Number(menu[1])+Number(menu[3])/2)/ratio,(Number(menu[2])+Number(menu[4])/2)/ratio);
 check(await ui.waitTextEntry(10000),'Save opens the actual name editor');
 const name='Graphics Recovery '+size;
 await ui.typeLine(name);await key('Return');
 result.saved=path.join(inst.dir,'user','Saved Games',name+'.sve');
 for(let n=0;n<150;n++) {
  if(fs.existsSync(result.saved+'.camera-tiles') && fs.existsSync(result.saved+'.mods.toml'))break;
  await wait(200);
 }
 check(fs.existsSync(result.saved) && fs.statSync(result.saved).size>0 && fs.existsSync(result.saved+'.camera-tiles') && fs.existsSync(result.saved+'.mods.toml'),'recovered career saves complete game, camera and mod metadata through native controls');
 result.log=path.join(out,'runtime.log');result.resets=(logs().match(/graphics resources recovered/g)||[]).length;
 fs.copyFileSync(inst.log,result.log);
 const archived=path.join(out,name+'.sve');
 for(const suffix of ['', '.camera-tiles','.mods.toml'])fs.copyFileSync(result.saved+suffix,archived+suffix);
 await I.stop(inst.id);inst=null;
 inst=await I.launch({exe,gameDir,env:{SIMGOLF_DISPLAY:'display=windowed;window=1920x1080;fps=60',SIMGOLF_FRONTEND:'original',SIMGOLF_DIALOGS:'original'},mods:'[ui]\nfrontend=original\n'});
 B=inst.bridge;ui=new UI(inst,S);await I.waitTitle(inst);await ui.load(result.saved);
 check(Number(await S.read(B,'money'))===money,'fresh process reloads the recovered career with preserved money');
 fs.copyFileSync(inst.log,path.join(out,'reload.log'));result.saved=archived;
} finally {
 clearTimeout(watchdog);await I.stopAll();fs.writeFileSync(path.join(out,'result.json'),JSON.stringify(result,null,2));
}

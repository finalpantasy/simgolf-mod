import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
import {readBmp} from '../../tools/mcp/simgolf/lib/png.js';
const root=process.cwd(),out=path.resolve(process.env.SIMGOLF_LIGHTING_OUT||'build/visual-refinement/pause-before');
fs.mkdirSync(out,{recursive:true});
const games=new Instances(root),symbols=new Symbols(path.join(root,'data/symbols.json'));
const wait=ms=>new Promise(r=>setTimeout(r,ms)),hash=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const receipt={binarySha256:hash('build/native/golf.exe'),harnessSha256:hash('tests/native/lighting_pause.mjs'),stages:[]};
let game;
try {
 game=await games.launch({gameDir:path.join(root,'build/runtime-game'),mods:'[environment]\nenabled=1\nday_night=0\nhour=0\nweather=clear\ncloud_strength=0\nglowbugs=0\nmist=0\nhaze=0\ngusts=0\nblack_background=1\nrainbows=0\n[ui]\ndialogs=frosted_mint\n[display]\nwater=original\n[art]\nlook=original\ntrees=upscaled\nbuildings=upscaled\npeople=upscaled\n',env:{SIMGOLF_FRONTEND:'original',SIMGOLF_DIALOGS:'frosted_mint',SIMGOLF_SEED:'2',SIMGOLF_ATMOSPHERE_LOG:'1',SIMGOLF_HUD_LOG:'1',SIMGOLF_FRAMELOG:path.join(out,'frames.csv'),SIMGOLF_TEXTURE_TRACE:'1',SIMGOLF_DISPLAY:'render=1280x720;canvas=auto;window=1280x720;vsync=0;fps=60'}});
 const b=game.bridge;await games.waitTitle(game);
 const fixture=path.join(root,"build/runtime-game/Saved Games/Ocean's Edge 12 June 2001.sve");
 receipt.fixtureSha256=hash(fixture);await new UI(game,symbols).load(fixture);await wait(3000);
 const paused=async()=>Boolean((await b.request('peek',{addr:0x59e7b8,type:'u32'})).value&4);
 const shot=async name=>{await wait(1000);const p=path.join(out,name+'.bmp');await b.request('hdshot',{path:p.replaceAll('\\','/'),fresh:2});await games.screenshot(game,path.join(out,name+'.png'),1,true);receipt.stages.push(name);return readBmp(fs.readFileSync(p));};
 // Left course area stays outside the actual center menu, including its blur.
 const luma=img=>{let sum=0,n=0;for(let y=80;y<400;y++)for(let x=60;x<400;x++){let p=(y*img.width+x)*3;sum+=img.rgb[p]*.2126+img.rgb[p+1]*.7152+img.rgb[p+2]*.0722;n++;}return sum/n;};
 if(await paused()){await b.request('wclick',{x:1175,y:23});await wait(1200);}assert.ok(!await paused());
 const night=await shot('night-running');
 await b.request('wclick',{x:1205,y:23});await wait(1200);assert.ok(await paused());
 const pause=await shot('night-paused');const tick=await symbols.read(b,'tick');await wait(1200);assert.equal(await symbols.read(b,'tick'),tick);
 for(let i=0;i<6;i++) {await b.request('key',{name:'Escape'});await wait(550);if(/hud: esc menu/.test(fs.readFileSync(game.log,'utf8')))break;}
 assert.match(fs.readFileSync(game.log,'utf8'),/hud: esc menu/,'Escape reaches actual menu');
 const menu=await shot('night-escape');
 await b.request('key',{name:'Escape'});await wait(1200);const returned=await shot('night-return');
 await b.request('wclick',{x:1175,y:23});await wait(1000);assert.ok(!await paused());
 await b.request('keydown',{name:'Left Shift'});await b.request('text',{text:'P'});await b.request('keyup',{name:'Left Shift'});await wait(1200);
 assert.ok(await paused(),'Original Shift+P pauses');const keyboard=await shot('night-keyboard-paused');
 await b.request('mods_set',{key:'environment.shader',value:'0'});const fallback=await shot('night-fallback-paused');
 await b.request('mods_set',{key:'environment.shader',value:'1'});
 receipt.luma={running:luma(night),paused:luma(pause),escape:luma(menu),returned:luma(returned),keyboard:luma(keyboard),fallback:luma(fallback)};
 await b.request('wclick',{x:1175,y:23});await wait(1200);assert.ok(!await paused());
 await b.request('mods_set',{key:'environment.hour',value:'14'});await wait(4000);await shot('day-running');
 await b.request('wclick',{x:1205,y:23});await wait(1000);assert.ok(await paused());
 await b.request('mods_set',{key:'environment.cast_shadows',value:'0'});await shot('shadows-off');
 await b.request('mods_set',{key:'environment.cast_shadows',value:'1'});await wait(4000);await shot('shadows-on');
 await b.request('wclick',{x:1175,y:23});await wait(1000);assert.ok(!await paused());
 const raw=path.join(out,'shadows.rgb');
 await b.request('hddump',{path:raw.replaceAll('\\','/')});await wait(3500);await b.request('hddump',{});await wait(1200);
 const csv=fs.readFileSync(raw+'.csv','utf8').trim().split(/\r?\n/),dim=/w=(\d+),h=(\d+)/.exec(csv[0]||'');
 assert.ok(dim,'Motion dimensions flushed before exit');receipt.motionFrames=csv.length-2;
 assert.ok(receipt.motionFrames>60,'Nonempty motion recording');
 assert.equal(fs.statSync(raw).size,receipt.motionFrames*+dim[1]*+dim[2]*3,'Motion frames match timestamps');
 await b.request('quit',{code:0});await wait(1000);receipt.exit=(await games.stop(game.id)).exit;assert.equal(receipt.exit,0);
 fs.copyFileSync(game.log,path.join(out,'game.log'));
 if(!process.env.SIMGOLF_REPRO_ONLY){for(const name of ['paused','escape','returned','keyboard','fallback'])assert.ok(receipt.luma[name]<receipt.luma.running*1.3+3,`${name} retains night, luma ${receipt.luma[name]} vs ${receipt.luma.running}`);}
 receipt.result=process.env.SIMGOLF_REPRO_ONLY?'CAPTURED reproduction':'PASS night retained through pause, Escape and return; real pause/resume; daylight shadow motion recorded';
 console.log(JSON.stringify(receipt));
} catch(e) {receipt.error=String(e);if(game&&fs.existsSync(game.log))fs.copyFileSync(game.log,path.join(out,'failed-game.log'));throw e;}
finally {fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2));await games.stopAll();}

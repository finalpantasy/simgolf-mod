import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';import {UI} from '../../tools/mcp/simgolf/lib/ui.js';import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';import {readBmp} from '../../tools/mcp/simgolf/lib/png.js';
const root=process.cwd(),out=path.join(root,process.env.SIMGOLF_VISUAL_OUT||'build/visual-refinement/native');fs.mkdirSync(out,{recursive:true});
const games=new Instances(root),symbols=new Symbols(path.join(root,'data/symbols.json')),wait=ms=>new Promise(r=>setTimeout(r,ms));let game;
const receipt={binarySha256:createHash('sha256').update(fs.readFileSync('build/native/golf.exe')).digest('hex'),stages:[],limits:'Controlled appearance comparisons on a copied original save. Rainbow preview explicitly forces visibility; natural timing/chance has separate production tests. Human judgment remains open.'};
const save=()=>fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2));
try{
 game=await games.launch({waitMs:90000,gameDir:path.join(root,'build/runtime-game'),mods:'[environment]\nenabled=1\nday_night=0\nhour=12\nweather=clear\ncloud_strength=0\nglowbugs=0\nmist=0\nhaze=0\nblack_background=1\nreflections=0\nreadability=0\nrainbows=0\n[display]\nwater=hd\n[art]\nlook=original\ntrees=upscaled\nbuildings=upscaled\npeople=upscaled\n',env:{SIMGOLF_FRONTEND:'original',SIMGOLF_DIALOGS:'original',SIMGOLF_SEED:'2',SIMGOLF_ART_DIR:'F:/dev/simgolf/art_local/upscaled',SIMGOLF_REFLECTION_LOG:'1',SIMGOLF_DISPLAY:process.env.SIMGOLF_VISUAL_DISPLAY||'render=1920x1080;canvas=auto;window=1280x720;vsync=0;fps=60'}});
 receipt.instance=game.dir;save();const b=game.bridge,ui=new UI(game,symbols);await games.waitTitle(game);
 const fixture=path.join(root,'build/runtime-game/Saved Games/Ocean\'s Edge 12 June 2001.sve');
 receipt.fixtureSha256=createHash('sha256').update(fs.readFileSync(fixture)).digest('hex');await ui.load(fixture);await wait(1800);
 for(let i=0;i<4;i++){const z=(await b.request('peek',{addr:0x4c2844,type:'u32'})).value;if(z===4)break;await b.request('text',{text:z>4?'x':'z'});await wait(600);}assert.equal((await b.request('peek',{addr:0x4c2844,type:'u32'})).value,4);
 const paused=async()=>Boolean((await b.request('peek',{addr:0x59e7b8,type:'u32'})).value&4);
 await games.screenshot(game,path.join(out,'preflight.png'),2,true);
 for(let i=0;i<3&&!await paused();i++){await b.request('wclick',{x:1205,y:23});await wait(1200);}
 await games.screenshot(game,path.join(out,'pause-check.png'),2,true);assert.ok(await paused());
 const fixed=await symbols.read(b,'tick');const set=async vals=>{for(const[k,v]of Object.entries(vals))await b.request('mods_set',{key:'environment.'+k,value:String(v)});};
 const shot=async name=>{await wait(1100);await games.screenshot(game,path.join(out,name+'.png'),2,true);receipt.stages.push(name);save();};
 const bitmap=async name=>{const p=path.join(out,name+'.bmp');await b.request('hdshot',{path:p.replaceAll('\\','/'),fresh:2});return readBmp(fs.readFileSync(p));};
 for(const[name,hour]of [['morning',8],['noon',12],['golden',17.2],['night',0]]){
  await set({hour,readability:0,reflections:0,rainbows:0});await shot(name+'-before');
  await set({readability:.8,reflections:.44});await shot(name+'-after');
 }
 // Freeze the underlying water to separate reflected scenery from animated
 // wave pixels. Realistic water is restored for the playable appearance.
 await b.request('mods_set',{key:'display.water',value:'original'});
 await set({hour:12,reflections:0});await shot('reflections-off');const off=await bitmap('reflections-off-measure');
 await set({reflections:.44});await shot('reflections-on');const on=await bitmap('reflections-on-measure');
 let changed=0;for(let y=60;y<on.height-65;y++)for(let x=0;x<on.width;x++){let p=(y*on.width+x)*3;if([0,1,2].some(c=>Math.abs(on.rgb[p+c]-off.rgb[p+c])>5))changed++;}receipt.reflectionChangedPixels=changed;assert.ok(changed>100);
 await b.request('mods_set',{key:'display.water',value:'hd'});
 await set({rainbows:1,rainbow_preview:1});await shot('rainbow-preview');await set({rainbows:0,rainbow_preview:0});await shot('rainbow-natural-clear');
 await set({weather:'rain'});await shot('rain');await set({weather:'clear'});
 for(let i=0;i<4;i++){await b.request('key',{name:'PageUp'});await wait(1000);await shot('rotation-'+i);}
 assert.equal(await symbols.read(b,'tick'),fixed,'Comparisons stay paused');
 await set({shader:0});await shot('fallback');await set({shader:1,enabled:0});await shot('original');await set({enabled:1});
 await wait(1500);await shot('restored-before-motion');
 for(let i=0;i<3&&await paused();i++){await b.request('wclick',{x:1175,y:23});await wait(1000);}
 await shot('resume-check');assert.ok(!await paused());
 const raw=path.join(out,'motion.rgb');await b.request('hddump',{path:raw.replaceAll('\\','/')});
 for(const name of ['d','a','w','s']){await b.request('keydown',{name});await wait(300);await b.request('keyup',{name});await wait(650);}
 for(const text of ['x','z']){await b.request('text',{text});await wait(900);}await b.request('hddump',{});await wait(700);
 const csv=fs.readFileSync(raw+'.csv','utf8').trim().split(/\r?\n/),dim=/w=(\d+),h=(\d+)/.exec(csv[0]);assert.ok(dim);assert.equal(fs.statSync(raw).size,(csv.length-2)*+dim[1]*+dim[2]*3);receipt.motionFrames=csv.length-2;assert.ok(receipt.motionFrames>100);
 assert.ok(await symbols.read(b,'tick')>fixed);const log=fs.readFileSync(game.log,'utf8');assert.doesNotMatch(log,/fatal:|crash:/);assert.match(log,/reflections: casters [1-9]/);
 await b.request('quit',{code:0});if(game.exited===null)await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('Clean exit timeout')),30000);game.ps.once('exit',()=>{clearTimeout(timer);resolve();});});assert.equal((await games.stop(game.id)).exit,0);
 fs.copyFileSync(game.log,path.join(out,'game.log'));receipt.result='PASS actual native visual controls, four rotations, pause, pan/zoom, fallback, original and clean exit';save();console.log(receipt.result);
}catch(e){receipt.error=String(e);save();if(game&&fs.existsSync(game.log))fs.copyFileSync(game.log,path.join(out,'failed-game.log'));throw e;}finally{await games.stopAll();}

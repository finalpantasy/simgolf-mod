// Actual isolated course, renderer switches and live camera. Never player saves.
import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';import {UI} from '../../tools/mcp/simgolf/lib/ui.js';import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';import {readBmp,bmpToPng} from '../../tools/mcp/simgolf/lib/png.js';
const root=process.cwd(),out=path.resolve(process.env.SIMGOLF_DEPTH_OUT||'build/lighting-depth/native');fs.mkdirSync(out,{recursive:true});
const games=new Instances(root),symbols=new Symbols(path.join(root,'data/symbols.json')),wait=ms=>new Promise(r=>setTimeout(r,ms)),sha=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const fixture=process.env.SIMGOLF_DEPTH_SAVE;
const receipt={binarySha256:sha('build/native/golf.exe'),harnessSha256:sha('tests/native/environment_course_depth.mjs'),stages:[],limits:'Seed2 or explicitly named isolated saved rolling course. Actual renderer and pause/input, frame pixels diagnostic because original water animates during pause. Pure/software/D3D fixtures prove individual material, height and fog rules. No human art/feel approval.'};
const save=()=>fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2));let game;
try{
 game=await games.launch({waitMs:90000,gameDir:path.join(root,'build/runtime-game'),mods:'[environment]\nenabled=1\nday_night=0\nhour=17.2\nweather=clear\ncloud_strength=0\nglowbugs=0\nweather_shadows=0\nenclosure_shade=0\nmaterial_wetness=0\nvalley_mist=0\nrelief_shadows=0\n[art]\nlook=original\ntrees=upscaled\nbuildings=upscaled\npeople=upscaled\n',env:{SIMGOLF_DIALOGS:'original',SIMGOLF_FRONTEND:'original',SIMGOLF_SEED:'2',SIMGOLF_MAP_SCALE:'1',SIMGOLF_ART_DIR:'F:/dev/simgolf/art_local/upscaled',SIMGOLF_DEPTH_LOG:'1',SIMGOLF_SHADOW_CACHE_VERIFY:'1',SIMGOLF_SHADOW_CACHE_LOG:'1',SIMGOLF_ATMOSPHERE_LOG:'1',SIMGOLF_WEATHER_SURFACE_LOG:'1',SIMGOLF_DISPLAY:'render=1920x1080;canvas=auto;window=1280x720;vsync=0;fps=30'}});
 receipt.instance=game.dir;save();const b=game.bridge,ui=new UI(game,symbols);await games.waitTitle(game);
 if(fixture){receipt.fixture={path:fixture,sha256:sha(fixture)};await ui.load(fixture);}else await ui.newGame('sandbox');
 for(let i=0;i<5;i++){const zoom=(await b.request('peek',{addr:0x4c2844,type:'u32'})).value;if(zoom===4)break;await b.request('text',{text:'z'});await wait(600);}
 assert.equal((await b.request('peek',{addr:0x4c2844,type:'u32'})).value,4);
 const set=async values=>{for(const[k,v]of Object.entries(values))await b.request('mods_set',{key:'environment.'+k,value:String(v)});};
 const pause=async want=>{for(let i=0;i<5;i++){if(Boolean((await b.request('peek',{addr:0x59e7b8,type:'u32'})).value&4)===want)return;await b.request('wclick',{x:want?1250:1220,y:23});await wait(700);}assert.fail('HUD pause state');};
 const shot=async name=>{for(let i=0;i<5;i++){await wait(700);const p=path.join(out,name+'.bmp');await b.request('hdshot',{path:p.replaceAll('\\','/')});const bytes=fs.readFileSync(p),im=readBmp(bytes);let glyphs=0;
   for(let y=14;y<55;y++)for(let x=1270;x<1906;x++){const n=(y*im.width+x)*3;if(im.rgb[n]===11&&im.rgb[n+1]===42&&im.rgb[n+2]===28)glyphs++;}
   if(glyphs>400){fs.writeFileSync(path.join(out,name+'.png'),bmpToPng(bytes));return im;}await b.request('wmove',{x:1200,y:23});}assert.fail(name+': complete HUD');};
 const delta=(a,z)=>{let changed=0,hud=0,black=0;for(let y=0;y<a.height;y++)for(let x=0;x<a.width;x++){
  const n=(y*a.width+x)*3;if([0,1,2].every(c=>a.rgb[n+c]===z.rgb[n+c]))continue;
  if(y>55)changed++;if(y>=14&&y<55&&x>=1270&&a.rgb[n]===11&&a.rgb[n+1]===42&&a.rgb[n+2]===28)hud++;
  if(y>58&&a.rgb[n]+a.rgb[n+1]+a.rgb[n+2]===0){let area=true;for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){const xx=x+dx,yy=y+dy,j=(yy*a.width+xx)*3;if(xx<0||yy<0||xx>=a.width||yy>=a.height||a.rgb[j]+a.rgb[j+1]+a.rgb[j+2]>0)area=false;}if(area)black++;}
 }return {changed,hud,black};};
 await wait(10000);await shot('preflight');await pause(true);const tick=await symbols.read(b,'tick');
 for(const[name,setting,on]of [['slope-shadows','relief_shadows',1],['woodland-shade','enclosure_shade',.55],['cloud-softness','weather_shadows',1]]){
  await set({[setting]:0});const before=await shot(name+'-before');
  if(name==='cloud-softness'){await set({weather:'cloudy',cloud_strength:1});await shot('clouds-control-warm');}
  const control=name==='cloud-softness'?await shot(name+'-before-clouds'):before;
  await set({[setting]:on});const after=await shot(name+'-after'),d=delta(control,after);assert.equal(d.hud,0);assert.equal(d.black,0);receipt.stages.push({name,...d});save();
 }
 await set({weather:'storm',rain_strength:0,cloud_strength:1,lightning:0});await shot('overcast');await wait(1300);
 assert.match(fs.readFileSync(game.log,'utf8'),/depth: .*shadow_softness [\d.]+ transmission 0.0000/);
 await set({weather:'rain',rain_strength:1,cloud_strength:.7,hour:14});await pause(false);await wait(18000);await pause(true);
 const wetLog=[...fs.readFileSync(game.log,'utf8').matchAll(/surface host_ms [\d.]+ seconds [\d.]+ rain ([\d.]+) wet ([\d.]+)/g)].at(-1);assert.ok(wetLog&&+wetLog[2]>.6);
 await set({material_wetness:0});const wetBefore=await shot('wet-materials-before');await set({material_wetness:1});const wetAfter=await shot('wet-materials-after'),wetDelta=delta(wetBefore,wetAfter);assert.equal(wetDelta.hud,0);assert.equal(wetDelta.black,0);receipt.stages.push({name:'wet-materials',...wetDelta});save();
 let scotland=-1;for(let i=0;i<17;i++)if(/scotland/i.test((await b.request('peek',{addr:0x571fd8+i*46,type:'str',len:24})).value))scotland=i;
 assert.ok(scotland>=0);await b.request('poke',{addr:0x59bf90,type:'i32',value:scotland});receipt.presentationRegionOverride=scotland;
 await set({hour:7,weather:'clear',cloud_strength:.15,mist:1,haze:0});await wait(1600);
 await set({valley_mist:0});const fogBefore=await shot('valley-mist-before');await set({valley_mist:1});const fogAfter=await shot('valley-mist-after'),fogDelta=delta(fogBefore,fogAfter);assert.equal(fogDelta.hud,0);assert.equal(fogDelta.black,0);receipt.stages.push({name:'valley-mist',...fogDelta});save();
 const mist=[...fs.readFileSync(game.log,'utf8').matchAll(/atmosphere seconds [\d.]+ hour [\d.]+ mist ([\d.]+)/g)].at(-1);assert.ok(mist&&+mist[1]>.01);receipt.actualMist=+mist[1];
 await set({shader:0});await shot('combined-sdl');await set({shader:1});await shot('combined-d3d');
 await set({hour:17.2,weather:'clear',cloud_strength:0,relief_shadows:1,enclosure_shade:.55,material_wetness:1,valley_mist:1,weather_shadows:1});await pause(false);
 const raw=path.join(out,'depth-pan.rgb'),mark=fs.readFileSync(game.log,'utf8').length;await b.request('hddump',{path:raw.replaceAll('\\','/')});
 for(const name of ['d','a','w','s']){await b.request('keydown',{name});await wait(180);await b.request('keyup',{name});await wait(650);}for(const text of ['x','z']){await b.request('text',{text});await wait(1000);}await b.request('hddump',{});
 let closed;for(let i=0;i<150;i++){closed=/hd: dump closed, (\d+) frames/.exec(fs.readFileSync(game.log,'utf8').slice(mark));if(closed)break;await wait(100);}assert.ok(closed);
 const csv=fs.readFileSync(raw+'.csv','utf8').trim().split(/\r?\n/),dim=/w=(\d+),h=(\d+)/.exec(csv[0]);assert.ok(dim);assert.equal(fs.statSync(raw).size,(csv.length-2)*+dim[1]*+dim[2]*3);receipt.motionFrames=csv.length-2;
 assert.ok(await symbols.read(b,'tick')>tick);
 const log=fs.readFileSync(game.log,'utf8');assert.doesNotMatch(log,/shadow verify: FAILED|fatal:|crash:|lighting: windows /);
 const relief=[...log.matchAll(/depth: scene (\d+) pixels_per_y ([\d.]+) relief ([\d.]+)/g)];assert.ok(relief.some(m=>+m[2]>0&&+m[3]>.05),'Actual scene supplies nonflat terrain receivers');
 receipt.maxRelief=Math.max(...relief.map(m=>+m[3]));receipt.exactMaskChecks=(log.match(/shadow verify: PASS/g)||[]).length;assert.ok(receipt.exactMaskChecks>10);
 await set({enabled:0});await shot('original');await set({enabled:1});await shot('combined-final');
 await b.request('quit',{code:0});if(game.exited===null)await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('Clean exit timeout')),30000);game.ps.once('exit',()=>{clearTimeout(timer);resolve();});});assert.equal((await games.stop(game.id)).exit,0);fs.copyFileSync(game.log,path.join(out,'game.log'));
 receipt.result=`PASS native course depth:5feature controls, ${fixture?'saved rolling':'seeded nonflat'} receivers, wet/rain and valley mist, fallback, actual pan/zoom, original mode and exit0`;save();console.log(receipt.result);
}catch(e){receipt.error=String(e);save();if(game&&fs.existsSync(game.log))fs.copyFileSync(game.log,path.join(out,'failed-game.log'));throw e;}finally{await games.stopAll();}

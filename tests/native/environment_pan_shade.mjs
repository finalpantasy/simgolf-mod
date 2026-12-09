import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';import {UI} from '../../tools/mcp/simgolf/lib/ui.js';import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
const root=process.cwd(),out=path.join(root,'build/weather-pan',process.env.SIMGOLF_PAN_STAGE||'before');fs.mkdirSync(out,{recursive:true});
const exe=process.env.SIMGOLF_PAN_EXE||'build/native/golf.exe';const panMs=Number(process.env.SIMGOLF_PAN_MS||100),wantZoom=Number(process.env.SIMGOLF_PAN_ZOOM||4),shader=Number(process.env.SIMGOLF_PAN_SHADER??1);const games=new Instances(root),wait=ms=>new Promise(r=>setTimeout(r,ms));
const receipt={binarySha256:createHash('sha256').update(fs.readFileSync(exe)).digest('hex'),stages:[]};const save=()=>fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2));let game;
try{
 game=await games.launch({exe,waitMs:90000,gameDir:path.join(root,'build/runtime-game'),mods:'[environment]\nenabled=1\nhour=14\nweather=cloudy\ncloud_strength=1\nrain_strength=0\ncast_shadows=0\nlighting=0\nterrain_shadows=0\nocclusion=0\ngameplay=0\nsound=0\nblack_background=1\n[art]\nlook=original\ntrees=upscaled\nbuildings=upscaled\npeople=upscaled\n',env:{SIMGOLF_FRONTEND:'original',SIMGOLF_DIALOGS:'original',SIMGOLF_SEED:'2',SIMGOLF_ART_DIR:'F:/dev/simgolf/art_local/upscaled',SIMGOLF_DISPLAY:`render=1920x1080;canvas=auto;window=1280x720;vsync=0;fps=30;fpslog=${path.join(out,'frames.csv').replaceAll('\\','/')}`}});
 receipt.instance=game.dir;save();const b=game.bridge,symbols=new Symbols(path.join(root,'data/symbols.json'));
 await games.waitTitle(game);await new UI(game,symbols).newGame('sandbox');await b.request('move',{x:600,y:400});await wait(3000);
 await b.request('mods_set',{key:'environment.shader',value:String(shader)});
 for(let i=0;i<4;++i){let z=(await b.request('peek',{addr:0x4c2844,type:'u32'})).value;if(z===wantZoom)break;await b.request('text',{text:z>wantZoom?'x':'z'});await wait(550);}
 assert.equal((await b.request('peek',{addr:0x4c2844,type:'u32'})).value,wantZoom);receipt.zoom=wantZoom;receipt.shader=shader;
 await b.request('wclick',{x:1250,y:23});await wait(1500);assert.ok((await b.request('peek',{addr:0x59e7b8,type:'u32'})).value&4,'Actual player pause freezes weather time');
 const tick=await symbols.read(b,'tick');
 for(const [name,key]of [['start',null],['east','d'],['north','w']]){
  if(key){await b.request('keydown',{name:key});await wait(panMs);await b.request('keyup',{name:key});await wait(700);}
  const entry={name,x:await symbols.read(b,'camera_tile_x'),y:await symbols.read(b,'camera_tile_y')};receipt.stages.push(entry);
  for(const cloud of [1,0]){await b.request('mods_set',{key:'environment.cloud_strength',value:String(cloud)});await wait(450);await games.screenshot(game,path.join(out,`${name}-${cloud}.png`),2,true);}
  save();
 }
 assert.equal(await symbols.read(b,'tick'),tick,'Simulation remains paused during comparison');
 await b.request('mods_set',{key:'environment.cloud_strength',value:'1'});await wait(400);
 const raw=path.join(out,'pan.rgb');await b.request('hddump',{path:raw.replaceAll('\\','/')});
 for(const key of ['d','a','s','w']){await b.request('keydown',{name:key});await wait(panMs+50);await b.request('keyup',{name:key});await wait(650);}
 await b.request('hddump',{});await wait(1000);
 const csv=fs.readFileSync(raw+'.csv','utf8'),rows=csv.trim().split(/\r?\n/),dims=/w=(\d+),h=(\d+)/.exec(rows[0]);assert.ok(dims&&csv.endsWith('\n'));
 const closed=[...fs.readFileSync(game.log,'utf8').matchAll(/hd: dump closed, (\d+) frames/g)].at(-1);assert.equal(+closed[1],rows.length-2);assert.equal(fs.statSync(raw).size,(rows.length-2)*+dims[1]*+dims[2]*3);
 receipt.frames=rows.length-2;
 if(process.env.SIMGOLF_PAN_STORM==='1'){
  for(const [key,value]of Object.entries({weather:'storm',rain_strength:'1',lighting:'1',terrain_shadows:'1',occlusion:'1',shader:'1'}))await b.request('mods_set',{key:'environment.'+key,value});
  await b.request('wclick',{x:1220,y:23});await wait(1000);assert.equal((await b.request('peek',{addr:0x59e7b8,type:'u32'})).value&4,0);
  const start=await symbols.read(b,'tick');const storm=path.join(out,'storm-pan.rgb');await b.request('hddump',{path:storm.replaceAll('\\','/')});
  for(const key of ['d','a','w','s']){await b.request('keydown',{name:key});await wait(panMs+50);await b.request('keyup',{name:key});await wait(1500);}
  await wait(4500);await b.request('hddump',{});await wait(1000);
  const s=fs.readFileSync(storm+'.csv','utf8'),sr=s.trim().split(/\r?\n/),sd=/w=(\d+),h=(\d+)/.exec(sr[0]);assert.ok(sd&&s.endsWith('\n'));
  const sc=[...fs.readFileSync(game.log,'utf8').matchAll(/hd: dump closed, (\d+) frames/g)].at(-1);assert.equal(+sc[1],sr.length-2);assert.equal(fs.statSync(storm).size,(sr.length-2)*+sd[1]*+sd[2]*3);
  receipt.storm={frames:sr.length-2,tickBefore:start,tickAfter:await symbols.read(b,'tick')};assert.ok(receipt.storm.tickAfter>start);
  receipt.storm.flashes=[...fs.readFileSync(game.log,'utf8').matchAll(/weather: lightning event (\d+)/g)].map(m=>+m[1]);assert.ok(receipt.storm.flashes.length>0);
 }
 receipt.result='PASS frozen-time actual pan capture, paused comparison, exit0';
 await b.request('quit',{code:0});await wait(1800);assert.equal((await games.stop(game.id)).exit,0);fs.copyFileSync(game.log,path.join(out,'game.log'));save();console.log(receipt.result);
}catch(e){receipt.error=String(e);save();throw e;}finally{await games.stopAll();}

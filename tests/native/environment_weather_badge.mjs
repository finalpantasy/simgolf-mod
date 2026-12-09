// Actual current-weather badge, hover input and normal-speed cloud movement.
import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';import {UI} from '../../tools/mcp/simgolf/lib/ui.js';import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
const root=process.cwd(),out=path.join(root,process.env.SIMGOLF_CLOUD_OUT||path.join('build/weather-cloud-shapes',process.env.SIMGOLF_CLOUD_STAGE||'native'));fs.mkdirSync(out,{recursive:true});
const games=new Instances(root),wait=ms=>new Promise(r=>setTimeout(r,ms));let game;
const receipt={binarySha256:createHash('sha256').update(fs.readFileSync('build/native/golf.exe')).digest('hex'),conditions:[],limits:'Actual hidden muted1920x1080 native rendering, isolated seeded course; current-condition icon only. Human cloud realism/feel verdict remains open.'};
const save=()=>fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2));
try {
 game=await games.launch({waitMs:90000,gameDir:path.join(root,'build/runtime-game'),mods:'[environment]\nenabled=1\nweather=clear\nhour=14\ncloud_strength=.65\ncast_shadows=0\nreport_icon=1\nreduced_flashes=0\n[ui]\nhud_density=jwe\n[art]\nlook=original\ntrees=upscaled\nbuildings=upscaled\npeople=upscaled\n',env:{SIMGOLF_DIALOGS:'original',SIMGOLF_FRONTEND:'original',SIMGOLF_SEED:'2',SIMGOLF_ART_DIR:'F:/dev/simgolf/art_local/upscaled',SIMGOLF_WEATHER_HUD_LOG:'1',SIMGOLF_WEATHER_AUDIO_DIR:path.join(root,'art_local/weather-fisher-local'),SIMGOLF_DISPLAY:'render=1920x1080;canvas=auto;window=1280x720;vsync=0;fps=30'}});
 receipt.instance=game.dir;save();const b=game.bridge,symbols=new Symbols(path.join(root,'data/symbols.json'));
 await games.waitTitle(game);await new UI(game,symbols).newGame('sandbox');await wait(2500);
 const start=await symbols.read(b,'tick');
 for(const [name,kind,night,settings] of [
  ['sunny',0,0,{weather:'clear',cloud_strength:'.65',hour:'14'}],
  ['partly-cloudy',1,0,{weather:'cloudy',cloud_strength:'.5'}],
  ['overcast',2,0,{weather:'cloudy',cloud_strength:'1'}],
  ['light-rain',3,0,{weather:'rain',rain_strength:'.25'}],
  ['rain',4,0,{weather:'rain',rain_strength:'.9'}],
  ['storm',5,0,{weather:'storm'}],
  ['clear-night',0,1,{weather:'clear',cloud_strength:'.65',hour:'0'}],
 ]) {
  await b.request('wmove',{x:600,y:400});
  for(const [key,value] of Object.entries(settings))await b.request('mods_set',{key:'environment.'+key,value});
  await wait(900);
  const rows=[...fs.readFileSync(game.log,'utf8').matchAll(/weather: badge kind (\d+) night (\d+) rect ([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+) screen ([\d.]+) ([\d.]+) label ([^\r\n]+)/g)];
  const m=rows.at(-1);assert.ok(m,`Badge receipt for${name}`);assert.equal(+m[1],kind);assert.equal(+m[2],night);
  const air=[...fs.readFileSync(game.log,'utf8').matchAll(/weather: badge air c ([-\d.]+) rh ([\d.]+) unit ([FC])/g)].at(-1);
  assert.ok(air,'Authored current air model is loaded');assert.ok(+air[1]>=-45&&+air[1]<=55&&+air[2]>=5&&+air[2]<=100);assert.equal(air[3],'F');
  const x=+m[3],y=+m[4],w=+m[5],h=+m[6],sw=+m[7],sh=+m[8];assert.ok(x>=0&&y>=0&&x+w<=sw&&y+h<=sh,'Badge stays on screen');
  await b.request('wmove',{x:Math.round((x+w/2)*1280/sw),y:Math.round((y+h/2)*720/sh)});await wait(1500);
  assert.ok(fs.readFileSync(game.log,'utf8').includes('weather: badge hover '+m[9]),'Actual window pointer reaches badge');
  await games.screenshot(game,path.join(out,name+'.png'),2,true);
  receipt.conditions.push({name,kind,night,label:m[9],rect:[x,y,w,h],screen:[sw,sh],c:+air[1],rh:+air[2],units:air[3]});save();
 }
 await b.request('mods_set',{key:'environment.temperature_units',value:'celsius'});await wait(900);
 assert.equal([...fs.readFileSync(game.log,'utf8').matchAll(/weather: badge air c ([-\d.]+) rh ([\d.]+) unit ([FC])/g)].at(-1)[3],'C');
 await games.screenshot(game,path.join(out,'celsius.png'),2,true);
 await b.request('mods_set',{key:'environment.report_icon',value:'0'});await b.request('wmove',{x:600,y:400});await wait(800);await games.screenshot(game,path.join(out,'report-off.png'),2,true);
 await b.request('mods_set',{key:'environment.report_icon',value:'1'});
 for(const [key,value]of Object.entries({weather:'cloudy',cloud_strength:'1',rain_strength:'0',hour:'14'}))await b.request('mods_set',{key:'environment.'+key,value});
 await b.request('wmove',{x:600,y:400});await wait(2500);
 const raw=path.join(out,'cloud-motion.rgb');await b.request('hddump',{path:raw.replaceAll('\\','/')});await wait(30000);await b.request('hddump',{});await wait(900);
 const csv=fs.readFileSync(raw+'.csv','utf8'),rows=csv.trim().split(/\r?\n/),dims=/w=(\d+),h=(\d+)/.exec(rows[0]);assert.ok(dims&&csv.endsWith('\n'));
 const closed=[...fs.readFileSync(game.log,'utf8').matchAll(/hd: dump closed, (\d+) frames/g)].at(-1);assert.equal(+closed[1],rows.length-2);assert.ok(rows.length>800);assert.equal(fs.statSync(raw).size,(rows.length-2)*+dims[1]*+dims[2]*3);
 await games.screenshot(game,path.join(out,'clouds.png'),2,true);receipt.cloudFrames=rows.length-2;
 assert.ok((await symbols.read(b,'tick'))>start);assert.doesNotMatch(fs.readFileSync(game.log,'utf8'),/fatal:|crash:/);
 await b.request('quit',{code:0});await wait(1600);assert.equal((await games.stop(game.id)).exit,0);fs.copyFileSync(game.log,path.join(out,'game.log'));
 receipt.result='PASS seven current-weather/temperature/humidity states and real hover, F/C units, optional-off capture,30s natural cloud motion, advancing simulation, exit0';save();console.log(receipt.result);
}catch(e){receipt.error=String(e);save();if(game&&fs.existsSync(game.log))fs.copyFileSync(game.log,path.join(out,'failed-game.log'));throw e;}finally{await games.stopAll();}

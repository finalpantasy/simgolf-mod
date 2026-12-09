import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';import {UI} from '../../tools/mcp/simgolf/lib/ui.js';import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
const root=process.cwd(),out=path.join(root,process.env.SIMGOLF_ATMOSPHERE_CONTROLS_OUT||'build/weather-atmosphere/controls');fs.mkdirSync(out,{recursive:true});
const games=new Instances(root),wait=ms=>new Promise(r=>setTimeout(r,ms)),symbols=new Symbols(path.join(root,'data/symbols.json'));
const receipt={binarySha256:createHash('sha256').update(fs.readFileSync('build/native/golf.exe')).digest('hex'),checks:[]};
const save=()=>fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2));let game,b;
const source=fs.readFileSync('port/src/port/options_frosted.c','utf8').split('static const Row k_weather[] = {')[1].split('\n};')[0];
const starts=[...source.matchAll(/\{\.type\s*=\s*OT_\w+/g)];const rows={};
let slot=0;
for(let i=0;i<starts.length;i++){
 const definition=source.slice(starts[i].index,starts[i+1]?.index??source.length);
 if(/OT_HEAD/.test(definition.split(',')[0]))continue;
 const key=/\.key\s*=\s*"environment\.([^"]+)"/.exec(definition);if(key)rows[key[1]]=slot;
 slot++;
}
async function clickControl(key,value){
 const label=`row${rows[key]}s0`;assert.ok(rows[key]!==undefined);let point;
 for(let attempt=0;attempt<12;attempt++){
  await wait(1100);const lines=fs.readFileSync(game.log,'utf8').split(/\r?\n/);const line=lines.filter(x=>/options: layout tab 4 .* end$/.test(x)).at(-1);assert.ok(line);
  const m=new RegExp(' '+label+' (-?\\d+),(-?\\d+)').exec(line);
  if(m){point=[Math.round(+m[1]*2/3),Math.round(+m[2]*2/3)];if(point[1]>160&&point[1]<599)break;}
  await b.request('key',{name:point&&point[1]<160?'PageUp':'PageDown'});
 }
 assert.ok(point&&point[1]>160&&point[1]<599,`${key} visible`);
 await b.request('wclick',{x:point[0],y:point[1]});await wait(450);
 assert.equal(String((await b.request('mods_get',{key:'environment.'+key})).value),String(value));
 receipt.checks.push(`${key}=${value} by actual mouse`);save();
}
try{
 game=await games.launch({waitMs:90000,gameDir:path.join(root,'build/runtime-game'),mods:'[environment]\nenabled=1\nweather=clear\ncast_shadows=1\n[ui]\nhud_density=jwe\n[art]\nlook=original\ntrees=upscaled\nbuildings=upscaled\npeople=upscaled\n',env:{SIMGOLF_FRONTEND:'original',SIMGOLF_DIALOGS:'original',SIMGOLF_SEED:'2',SIMGOLF_ART_DIR:'F:/dev/simgolf/art_local/upscaled',SIMGOLF_OPTIONS_LOG:'1',SIMGOLF_ATMOSPHERE_LOG:'1',SIMGOLF_DISPLAY:'render=1920x1080;canvas=auto;window=1280x720;vsync=0;fps=30'}});
 receipt.instance=game.dir;save();b=game.bridge;await games.waitTitle(game);const ui=new UI(game,symbols);await ui.load(path.join(root,'build/runtime-game/Saved Games/Showcase Resort.sve'));await wait(2000);
 await b.request('key',{name:'F12'});await wait(1200);
 const nav=fs.readFileSync(game.log,'utf8').split(/\r?\n/).filter(x=>/options: layout tab \d+ .* end$/.test(x)).at(-1);
 const tab=/ tab4 (-?\d+),(-?\d+)/.exec(nav||'');assert.ok(tab,'Actual Weather tab bounds');
 await b.request('wclick',{x:Math.round(+tab[1]*2/3),y:Math.round(+tab[2]*2/3)});await wait(1200);
 await clickControl('day_night',1);await clickControl('day_night',0);
 for(const key of ['mist','haze','gusts','golden_hour','distant_thunder']){await clickControl(key,0);await clickControl(key,1);}
 await games.screenshot(game,path.join(out,'atmosphere-options.png'),2,true);await b.request('key',{name:'Escape'});await wait(1000);
 const saved=fs.readFileSync(path.join(game.dir,'options.ini'),'utf8');for(const key of ['mist','haze','gusts','golden_hour','distant_thunder'])assert.match(saved,new RegExp('^'+key+'=1$','m'));
 const course=path.join(root,'build/runtime-game/Saved Games/Showcase Resort.sve');assert.ok(fs.existsSync(course),'Existing playable hole course fixture');
 receipt.courseSha256=createHash('sha256').update(fs.readFileSync(course)).digest('hex');await wait(500);
 for(const [key,value]of Object.entries({enabled:1,weather:'storm',rain_strength:1,cast_shadows:1,gusts:1,hour:14,gameplay:0}))await b.request('mods_set',{key:'environment.'+key,value:String(value)});
 const width=await symbols.read(b,'map_width'),tiles=await symbols.read(b,'map_tiles'),spots=[];
 for(let x=4;x<width-4;x++)for(let y=4;y<width-4;y++)if(tiles[x*width+y]===1&&!spots.some(([a,c])=>Math.abs(a-x)+Math.abs(c-y)<8))spots.push([x,y]);
 for(const [x,y]of spots.slice(0,10)){
  await symbols.write(b,'camera_tile_x',x-3);await symbols.write(b,'camera_tile_y',y);await wait(1400);
  if(/weather: flag cloth/.test(fs.readFileSync(game.log,'utf8')))break;
 }
 assert.match(fs.readFileSync(game.log,'utf8'),/weather: flag cloth/,'Real flagged hole uses wind cloth');
 await games.screenshot(game,path.join(out,'flag-wind.png'),2,true);
 const raw=path.join(out,'flag-wind.rgb');await b.request('hddump',{path:raw.replaceAll('\\','/')});await wait(9000);await b.request('hddump',{});await wait(500);
 receipt.flags=[...fs.readFileSync(game.log,'utf8').matchAll(/weather: flag cloth seconds ([\d.]+) wind ([\d.]+) asset ([^\r\n]+)/g)].map(m=>({seconds:+m[1],wind:+m[2],asset:m[3]}));assert.ok(receipt.flags.length>3);
 await b.request('mods_set',{key:'environment.enabled',value:'0'});await wait(1000);await games.screenshot(game,path.join(out,'original-restored.png'),2,true);
 await b.request('quit',{code:0});await wait(1600);assert.equal((await games.stop(game.id)).exit,0);fs.copyFileSync(game.log,path.join(out,'game.log'));
 receipt.result='PASS twelve actual weather toggle clicks, saved settings, real hole flag wind, master off and exit0';save();console.log(receipt.result);
}catch(e){receipt.error=String(e);save();if(game&&fs.existsSync(game.log))fs.copyFileSync(game.log,path.join(out,'failed-game.log'));throw e;}finally{await games.stopAll();}

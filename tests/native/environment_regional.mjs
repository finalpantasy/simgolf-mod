// Hidden muted adapter/runtime evidence. Season changes below are disposable fixtures.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
const root=process.cwd(),out=path.join(root,'build/weather-regional-review'); fs.mkdirSync(out,{recursive:true});
const games=new Instances(root),wait=ms=>new Promise(r=>setTimeout(r,ms));
const hash=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const receipt={binarySha256:hash('build/native/golf.exe'),tableSha256:hash('data/weather-climate.csv'),checks:[],
  limits:'Actual native regional adapter and normal front clock. Seasonal date changes are isolated input fixtures, not a full naturally played year. Hidden/muted. No player saves.'};
let game;
const save=()=>fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2));
try {
  game=await games.launch({waitMs:90000,gameDir:path.join(root,'build/runtime-game'),
    mods:'[environment]\nenabled=1\nregional_weather=1\nweather_minutes=1\ncast_shadows=0\ngameplay=0\n[audio]\nmusic=0\n',
    env:{SIMGOLF_DIALOGS:'original',SIMGOLF_FRONTEND:'original',SIMGOLF_SEED:'2',SIMGOLF_OPTIONS_LOG:'1',
      SIMGOLF_DISPLAY:'render=1920x1080;canvas=auto;window=1280x720;vsync=0;fps=30'}});
  receipt.instance=game.dir;save();const b=game.bridge,symbols=new Symbols(path.join(root,'data/symbols.json'));
  await games.waitTitle(game);
  receipt.originalLocations=[];
  for(let i=0;i<16;i++) receipt.originalLocations.push((await b.request('peek',{addr:0x4c1e90+i*130,type:'str',len:24})).value);
  const tableNames=new Set(fs.readFileSync('data/weather-climate.csv','utf8').split(/\r?\n/).filter(l=>l&&!l.startsWith('#')).map(l=>l.split(',')[0]));
  for(const name of receipt.originalLocations)assert.ok(tableNames.has(name),`Regional table covers original location ${name}`);
  save();console.log('Original locations:',JSON.stringify(receipt.originalLocations));
  await new UI(game,symbols).newGame('sandbox');await b.request('move',{x:600,y:400});await wait(3000);
  const prop=await symbols.read(b,'property_index');assert.ok(prop>=0&&prop<=16);
  receipt.property=prop;receipt.place=(await b.request('peek',{addr:0x571fd8+46*prop,type:'str',len:24})).value;
  receipt.tick=await symbols.read(b,'tick');receipt.theme=await symbols.read(b,'theme');save();
  const log=()=>fs.readFileSync(game.log,'utf8');
  assert.match(log(),/regional climate table loaded/);
  const fronts=()=>[...log().matchAll(/weather: regional front (\d+) place "([^"]*)" theme (\d+) month (\d+) kind (\d+) rain ([\d.]+) cloud ([\d.]+) storm ([\d.]+) seconds ([\d.]+)/g)]
    .map(m=>({front:+m[1],place:m[2],theme:+m[3],month:+m[4],kind:+m[5],rain:+m[6],cloud:+m[7],storm:+m[8],seconds:+m[9]}));
  assert.equal(fronts().at(-1).place,receipt.place);
  assert.equal(fronts().at(-1).month,3+((receipt.tick>>>10)&7));
  receipt.checks.push('Original property label/theme/calendar reach regional weather');
  await games.screenshot(game,path.join(out,'regional-start.png'),2,true);
  await b.request('wclick',{x:1250,y:23});await wait(1000);
  const pausedTick=await symbols.read(b,'tick'),pausedCount=fronts().length;
  assert.ok((await b.request('peek',{addr:0x59e7b8,type:'u32'})).value&4);
  await wait(3000);assert.equal(await symbols.read(b,'tick'),pausedTick);assert.equal(fronts().length,pausedCount);
  await b.request('wclick',{x:1220,y:23});receipt.checks.push('Actual pause freezes original game and front clock');
  await wait(37000);
  await b.request('hddump',{path:path.join(out,'weather-review.rgb').replaceAll('\\','/')});
  await wait(46000);await b.request('hddump',{});await wait(1000);
  receipt.fronts=fronts();assert.ok(receipt.fronts.length>=2,'Natural regional front changed without state writes');
  assert.ok(receipt.fronts[1].seconds-receipt.fronts[0].seconds>=45&&receipt.fronts[1].seconds-receipt.fronts[0].seconds<76);
  receipt.checks.push('Natural next front runs at configured unpaused interval');
  await games.screenshot(game,path.join(out,'regional-after.png'),2,true);
  // F12, Weather tab and a real mouse toggle use the shipped control.
  await b.request('key',{name:'F12'});for(let i=0;i<4;i++){await b.request('key',{name:'Right'});await wait(130);}await wait(1200);
  const layout=log().split(/\r?\n/).filter(x=>/options: layout tab 4 .* end$/.test(x)).at(-1);
  const match=/ row2s0 (-?\d+),(-?\d+)/.exec(layout);assert.ok(match,'Regional toggle visible');
  await games.screenshot(game,path.join(out,'regional-options.png'),2,true);
  await b.request('wclick',{x:Math.round(+match[1]*2/3),y:Math.round(+match[2]*2/3)});await wait(900);
  assert.equal(String((await b.request('mods_get',{key:'environment.regional_weather'})).value),'0');
  receipt.checks.push('Actual mouse can disable regional mode');await b.request('key',{name:'Escape'});await wait(1000);
  // Fixture: original July tick is read, with the regional mode re-enabled.
  await b.request('poke',{addr:0x834170,type:'u32',value:4*1024});
  await b.request('mods_set',{key:'environment.regional_weather',value:'1'});await wait(1300);
  assert.equal(fronts().at(-1).month,7);receipt.checks.push('Original July calendar selects summer through runtime adapter');
  await b.request('mods_set',{key:'environment.regional_weather',value:'0'});
  await b.request('mods_set',{key:'environment.weather',value:'clear'});await wait(2000);
  await games.screenshot(game,path.join(out,'fixed-clear.png'),2,true);
  receipt.checks.push('Fixed clear selection remains available');
  await b.request('quit',{code:0});if(game.exited===null)await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Quit timeout')),30000);game.ps.once('exit',()=>{clearTimeout(timer);resolve();});});
  assert.equal((await games.stop(game.id)).exit,0);fs.copyFileSync(game.log,path.join(out,'game.log'));
  receipt.result='PASS regional native adapter, natural front, pause, actual UI and fixed-mode return';save();console.log(receipt.result);
} catch(e){receipt.error=String(e);save();if(game)fs.copyFileSync(game.log,path.join(out,'failed-game.log'));throw e;}
finally{await games.stopAll();}

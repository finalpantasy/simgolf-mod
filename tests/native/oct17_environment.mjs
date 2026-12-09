// Native input, analysis and lamp persistence over a private copy of a real course.
import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import crypto from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';import {UI} from '../../tools/mcp/simgolf/lib/ui.js';import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
const root=process.cwd(),out=root+'/build/oct17-environment';fs.mkdirSync(out,{recursive:true});
if(!process.env.GAMELOCK_SLOT)throw Error('Shared native lease required');
const source='build/native_run/game/Saved Games/Showcase Resort.sve';
const hash=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const result={checks:[],captures:[],sourceHash:hash(source),exe:hash('build/native/golf.exe')},games=new Instances(root),wait=ms=>new Promise(r=>setTimeout(r,ms));let game,b,ui;
const check=(ok,name)=>{result.checks.push({ok,name});assert.ok(ok,name);console.log('ok',name);};
const watchdog=setTimeout(async()=>{await games.stopAll();process.exit(1);},540000);
const pk=async(addr,type='i32')=>(await b.request('peek',{addr,type})).value;
const put=(addr,type,value)=>b.request('poke',{addr,type,value});
const mod=(key,value)=>b.request('mods_set',{key,value:String(value)});
const key=async name=>{await b.request('keydown',{name});await b.request('keyup',{name});await wait(600);};
const click=async(x,y)=>{await b.request('wclick',{x,y});await wait(650);};
const shot=async name=>{await games.screenshot(game,out+'/'+name+'.png',0,true);result.captures.push(name);};
const until=async(fn,label)=>{for(let n=0;n<200;n++){if(fn())return;await wait(100);}throw Error('Timeout '+label);};
async function launch(){
 game=await games.launch({gameDir:root+'/build/native_run/game',mods:'[ui]\nfrontend=original\nhud=frosted_mint\nreports=frosted_mint\ndialogs=original\n[art]\nlook=original\ntrees=upscaled\nterrain=upscaled\n[course_lights]\nenabled=1\n[environment]\nenabled=0\nday_night=0\nhour=17\nweather=clear\nclouds=0\nshader=0\n',env:{SIMGOLF_FRONTEND:'original',SIMGOLF_DIALOGS:'frosted_mint',SIMGOLF_REPORTS:'frosted_mint',SIMGOLF_REPORTS_LOG:'1',SIMGOLF_HUD_LOG:'1',SIMGOLF_ART_DIR:'F:/dev/simgolf/art_local/upscaled',SIMGOLF_SEED:'2',SIMGOLF_DISPLAY:'render=1280x720;window=1280x720;fps=30;vsync=0;ui_scale=fit'}});
 b=game.bridge;ui=new UI(game,new Symbols(root+'/data/symbols.json'));await games.waitTitle(game);
}
async function stop(name){fs.copyFileSync(game.log,out+'/'+name+'.log');await games.stop(game.id);}
try {
 await launch();await ui.load(source);await wait(1000);await b.request('pause');
 result.loadedLandmarkMask=await pk(0x543cfc);check(result.loadedLandmarkMask!==0,'Original saved landmark progress survives loading');
 await put(0x571fd4,'i32',1000);
 await put(0x59e7b8,'u32',(await pk(0x59e7b8,'u32'))|4);await b.request('resume');
 // Actual Course > Lights controls at 720p, independent of weather.
 await click(24,696);await click(50,696);
 const trayPoint=field=>{
  const line=fs.readFileSync(game.log,'utf8').split(/\r?\n/).filter(l=>l.startsWith('hud: tray Course target ')).pop();
  const hit=new RegExp(' '+field+' (-?\\d+),(-?\\d+)').exec(line||'');
  if(!hit)throw Error('Course tray control missing: '+field+' in '+line);
  return [+hit[1],+hit[2]];
 };
 await click(...trayPoint('t3'));await click(...trayPoint('i0'));
 let probe=await b.request('lamp_probe',{x:650,y:350});check(probe.selected===0,'Course > Lights exposes the traditional lantern with weather disabled');
 let target;
 for(const[x,y]of [[650,350],[700,320],[800,400],[500,300]]){const p=await b.request('lamp_probe',{x,y});if(p.allowed&&p.occupied<0){target={x,y,p};break;}}
 check(!!target,'Lantern has a valid visible course placement');const before=probe.count;
 const canvas=await b.request('ping');result.canvas={w:canvas.canvas_w,h:canvas.canvas_h};
 await click(Math.round(target.x*1280/canvas.canvas_w),Math.round(target.y*720/canvas.canvas_h));
 probe=await b.request('lamp_probe',target);check(probe.count===before+1,'Actual click places one lantern at Closer framing');
 check(await pk(0x571fd4)===995,'Lantern placement charges its displayed $500 cost');await key('Escape');await shot('lantern-weather-off');
 await mod('environment.enabled',1);await mod('environment.hour',0);await wait(1200);await shot('lantern-night');
 await mod('environment.hour',17);await mod('ui.dialogs','frosted_mint');await wait(700);await shot('analysis-before');
 // Original shortcut '.' runs analysis from the current course cursor.
 await b.request('wmove',{x:650,y:350});await b.request('text',{text:'.'});
 await until(()=>fs.readFileSync(game.log,'utf8').includes('reports: analysis lighting 1'),'shot analyzer lighting');await shot('analysis-during');
 await key('Escape');await until(()=>fs.readFileSync(game.log,'utf8').includes('reports: closed 39'),'analysis close');await shot('analysis-after');
 check((await b.request('mods_get',{key:'environment.hour'})).value==='17','Analyzer preserves the selected lighting hour');
 check(fs.readFileSync(game.log,'utf8').includes('reports: analysis lighting 1 course 1'),'Actual analysis keeps course lighting enabled');
 await mod('ui.dialogs','original');await mod('environment.enabled',0);await put(0x543cfc,'i32',0x2a55);
 const saved=await ui.save('October Lantern Check');result.saved=out+'/October Lantern Check.sve';check(fs.existsSync(saved.saved+'.course-lights'),'Actual Save writes the lantern companion');
 for(const suffix of ['', '.mods.toml','.camera-tiles','.course-lights'])if(fs.existsSync(saved.saved+suffix))fs.copyFileSync(saved.saved+suffix,result.saved+suffix);
 await stop('first');await launch();await ui.load(result.saved);await wait(700);
 check((await b.request('lamp_probe',{x:650,y:350})).count===before+1,'Fresh process reloads the placed lantern');
 check(await pk(0x543cfc)===0x2a55,'Saved career unlocks survive the new-career reset before loading');
 await mod('course_lights.enabled',0);const retained=await ui.save('October Lights Disabled');check(fs.existsSync(retained.saved+'.course-lights'),'Saving with lights disabled preserves the placed lantern');
 for(const suffix of ['', '.mods.toml','.camera-tiles','.course-lights'])if(fs.existsSync(retained.saved+suffix))fs.copyFileSync(retained.saved+suffix,out+'/October Lights Disabled.sve'+suffix);
 check(hash(source)===result.sourceHash,'Reference course remains unchanged');result.result='PASS';await stop('reload');
}catch(e){result.result='FAIL';result.error=String(e);throw e;}
finally{clearTimeout(watchdog);if(game&&fs.existsSync(game.log))fs.copyFileSync(game.log,out+'/last.log');fs.writeFileSync(out+'/result.json',JSON.stringify(result,null,2));await games.stopAll();}

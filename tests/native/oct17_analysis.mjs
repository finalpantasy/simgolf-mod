// Frozen real course: A/B the production analyzer art-layer switch.
import fs from 'node:fs';import crypto from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';import {UI} from '../../tools/mcp/simgolf/lib/ui.js';import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
const root=process.cwd(),out=root+'/build/oct17-analysis';fs.mkdirSync(out,{recursive:true});
if(!process.env.GAMELOCK_SLOT)throw Error('Shared lease required');
const games=new Instances(root),wait=ms=>new Promise(r=>setTimeout(r,ms));let game;
const receipt={exe:crypto.createHash('sha256').update(fs.readFileSync('build/native/golf.exe')).digest('hex'),checks:[]};
const watchdog=setTimeout(async()=>{await games.stopAll();process.exit(1);},180000);
try {
 // Speech overlays intentionally disappear in analysis. Hide them throughout
 // this fixture so its tree regions measure only course art and lighting.
 game=await games.launch({gameDir:root+'/build/native_run/game',mods:'[ui]\nfrontend=original\nhud=frosted_mint\nreports=frosted_mint\ndialogs=original\ntags=off\nbubbles=off\n[art]\nlook=original\ntrees=upscaled\nterrain=upscaled\n[environment]\nenabled=1\nday_night=0\nhour=17\nweather=clear\ncloud_strength=0\nblack_background=1\nglowbugs=0\ngusts=0\nshader=0\n',env:{SIMGOLF_FRONTEND:'original',SIMGOLF_DIALOGS:'frosted_mint',SIMGOLF_REPORTS:'frosted_mint',SIMGOLF_REPORTS_LOG:'1',SIMGOLF_ART_DIR:'F:/dev/simgolf/art_local/upscaled',SIMGOLF_SEED:'2',SIMGOLF_DISPLAY:'render=1280x720;window=1280x720;fps=30;vsync=0;ui_scale=fit'}});
 const b=game.bridge,ui=new UI(game,new Symbols(root+'/data/symbols.json'));
 const mod=(key,value)=>b.request('mods_set',{key,value:String(value)});
 const shot=async name=>{await wait(800);await games.screenshot(game,out+'/'+name+'.png',0,true);};
 const until=async(text)=>{for(let i=0;i<200;i++){if(fs.readFileSync(game.log,'utf8').includes(text))return;await wait(100);}throw Error('Timeout '+text);};
 await games.waitTitle(game);await ui.load('build/native_run/game/Saved Games/Showcase Resort.sve');
 const flags=(await b.request('peek',{addr:0x59e7b8,type:'u32'})).value;await b.request('poke',{addr:0x59e7b8,type:'u32',value:flags|4});
 await mod('ui.dialogs','frosted_mint');await b.request('wmove',{x:650,y:350});await shot('before');
 await b.request('text',{text:'.'});await until('reports: analysis lighting 1');await shot('on');
 await mod('fixes.analysis_lighting',0);await b.request('call',{addr:0x480c80,args:[0x519a60]});await shot('off');
 await mod('fixes.analysis_lighting',1);await b.request('call',{addr:0x480c80,args:[0x519a60]});await shot('restored');
 await b.request('keydown',{name:'Escape'});await b.request('keyup',{name:'Escape'});await until('reports: closed 39');await shot('after');
 receipt.checks.push('Actual shortcut opens/closes the original analyzer; live original/off switch captured');receipt.result='PASS';console.log('PASS analyzer art-layer native scenario');
}catch(e){receipt.result='FAIL';receipt.error=String(e);throw e;}
finally{clearTimeout(watchdog);if(game)fs.copyFileSync(game.log,out+'/game.log');fs.writeFileSync(out+'/result.json',JSON.stringify(receipt,null,2));await games.stopAll();}

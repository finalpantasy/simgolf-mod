// Hidden native input and capture checks for issue 75. Fixtures never touch player saves.
import fs from 'node:fs';
import path from 'node:path';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
if(!process.env.GAMELOCK_SLOT)throw Error('Game lease required');
const root=path.resolve(import.meta.dirname,'../..');
const fourK=process.env.ISSUE75_4K==='1';
const out=path.join(root,'evidence/issue75',fourK?'native-4k':'native');fs.mkdirSync(out,{recursive:true});
Instances.prototype.sweep=function(){};
const instances=new Instances(root), lines=[];
let inst;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const check=(ok,message)=>{lines.push(`${ok?'PASS':'FAIL'} ${message}`);console.log(lines.at(-1));if(!ok)throw Error(message);};
const watchdog=setTimeout(async()=>{await instances.stopAll();process.exit(1);},540000);
try{
 inst=await instances.launch({env:{SIMGOLF_FRONTEND:'frosted_mint',SIMGOLF_FRONTEND_LOG:'1',
  SIMGOLF_DIALOGS:'frosted_mint',SIMGOLF_REPORTS:'frosted_mint',SIMGOLF_REPORTS_LOG:'1',
  SIMGOLF_OPTIONS_LOG:'1',SIMGOLF_PORTRAITS_LOG:'1',SIMGOLF_DIALOGS_LOG:'1',
  SIMGOLF_PORTRAITS_DIR:'F:/dev/simgolf/dist/SimGolf/ui/portraits',
  SIMGOLF_DISPLAY:'display=windowed;window=1920x1080'+(fourK?';render=3840x2160':'')}});
 const B=inst.bridge,S=new Symbols(path.join(root,'data/symbols.json')),ui=new UI(inst,S);
 const log=()=>fs.readFileSync(inst.log,'utf8');
 const wait=async(fn,ms=20000)=>{const end=Date.now()+ms;while(Date.now()<end){const v=await fn();if(v)return v;await sleep(200);}return null;};
 const layout=(re,mark=0)=>{const l=log().slice(mark).split(/\r?\n/).filter(x=>re.test(x)).at(-1);if(!l)return null;
  const t=/target (\d+)x(\d+)/.exec(l);if(!t)return null;
  const result={};for(const m of l.matchAll(/ ([a-z][a-z0-9_.]*) (-?\d+),(-?\d+)/g))
   result[m[1]]=[Math.round(+m[2]*1920/+t[1]),Math.round(+m[3]*1080/+t[2])];return result;};
 const click=async(p)=>{check(!!p,'control exists');await B.request('wmove',{x:p[0],y:p[1]});await sleep(250);await B.request('wclick',{x:p[0],y:p[1]});await sleep(800);};
 const shot=async(name)=>{await sleep(500);await instances.screenshot(inst,path.join(out,name+'.png'),3,true);};
 const title=await wait(()=>layout(/frontend: layout screen 1 /));check(!!title?.btn6,'title Options control');
 await click(title.btn6);
 const options=await wait(()=>layout(/options: layout /));check(!!options?.tab2,'Controls tab');
 await click(options.tab2);await shot('controls-1080');
 await B.request('key',{name:'Escape'});await sleep(500);
 await ui.load(path.join(instances.gameDir(),'Saved Games/Showcase Resort.sve'));
 await S.write(B,'paused_in_game',1);
 await B.request('mods_set',{key:'environment.enabled',value:'0'});
 await B.request('poke',{addr:0x541cd8,type:'i32',value:-1});
 await shot('hud-counters-weather-off');
 // Enter the actual original land selector with the loaded course, then drive
 // its modern controls. Selection must not forward a purchase click.
 const money=await S.read(B,'money');
 let mark=log().length;
 await B.request('call',{addr:0x4587a0,args:[],async:1});await B.request('resume');
 const tracts=await wait(()=>layout(/reports: layout kind /,mark));
 check(!!tracts?.buy&&!!tracts?.decline,'tract review and decline controls');
 await shot('tracts-before-selection');
 let chosen=false;
 for(let i=0;i<9;i++){
  const p=tracts['tr.tract'+i];if(!p)continue;
  await click(p);
  check(await S.read(B,'money')===money,'selecting tract '+(i+1)+' does not spend money');
  chosen=true;break;
 }
 check(chosen,'tract selection input exercised');
 await shot('tracts-selected');
 await B.request('key',{name:'Escape'});await sleep(1200);
 check(await S.read(B,'money')===money,'Escape leaves money unchanged');
 await shot('tracts-cancelled');
 mark=log().length;
 await B.request('call',{addr:0x4587a0,args:[],async:1});await B.request('resume');
 check(!!await wait(()=>log().slice(mark).includes('reports: open 32 native 1')),'tract selector reopened');
 const review=await wait(()=>layout(/reports: layout kind 32 /));
 await click(review['tr.tract0']);
 check(await S.read(B,'money')===money,'reopened selection still requires Buy');
 const priceLine=await wait(()=>log().slice(mark).split(/\r?\n/).filter(x=>/reports: tract review 1 price/.test(x)).at(-1));
 const price=Number(priceLine?.match(/price \[([^\]]+)\]/)?.[1].replace(/[^\d]/g,''));
 check(price>0,'selected tract publishes its actual displayed price');
 const purchaseBefore=await S.read(B,'money');
 await click(review.buy);
 const purchased=await wait(async()=>await S.read(B,'money')===purchaseBefore-price,3000);
 console.log('PURCHASE',purchaseBefore,await S.read(B,'money'),'displayed',price);
 check(!!purchased,'Buy deducts the displayed price through the original purchase handler');
 await shot('tracts-purchased');
 // Change the selected profile face with its actual control, then exercise
 // the original paired skill-card renderer with that same profile.
 mark=log().length;
 await B.request('call',{addr:0x4385d0,args:[0,0x98],async:1});await B.request('resume');
 const profile=await wait(()=>layout(/reports: layout kind 30 /,mark));
 check(!!profile?.look0,'profile face control');
 await click(profile.look0);
 const faces=await wait(()=>layout(/faces: layout /));
 await click(faces.filter1);
 const tile=await wait(()=>{
  const l=log().split(/\r?\n/).find(x=>/faces: tile code 1\d{3} /.test(x));
  const m=l&&/code (\d+) at (\d+),(\d+) ready 1 target (\d+)x(\d+)/.exec(l);
  return m?{point:[Math.round(+m[2]*1920/+m[4]),Math.round(+m[3]*1080/+m[5])],character:+m[1]-1000}:null;
 });
 check(!!tile,'first new painted face is available');
 await click(tile.point);await click(faces.apply);
 check(!!await wait(()=>log().includes('faces: applied profile 0 character '+tile.character)),'selected new face applies through input');
 await shot('selected-profile-face');
 await click(profile.done);await sleep(600);
 for(let i=0;i<10;i++)await B.request('poke',{addr:0x5a5a04+i,type:'u8',value:1});
 await B.request('poke',{addr:0x4c2c9c,type:'u16',value:0x3ff});
 const flags=(await B.request('peek',{addr:0x59e7b8,type:'u32'})).value;
 await B.request('poke',{addr:0x59e7b8,type:'u32',value:(flags|0x2000)>>>0});
 await B.request('poke',{addr:0x4c2e14,type:'i32',value:0});
 // Invoke the original match-start handler for a controlled challenge fixture.
 // The selected face was chosen through real input above; the simulation owns
 // pair creation, arrival at the tee and opening the comparison.
 mark=log().length;
 await B.request('call',{addr:0x40f190,args:[1]});await S.write(B,'paused_in_game',0);
 await B.request('mods_set',{key:'gameplay.speed',value:'5'});
 check(!!await wait(()=>new RegExp('portrait: skill card slot \\d+ profile 0 head 8 expression \\d character '+tile.character).test(log().slice(mark)),60000),'match card uses the selected new face');
 await shot('match-skill-selected-face');
 await B.request('key',{name:'Return'});await sleep(500);
 check(!/Unhandled exception|Fatal exception/.test(log()),'no fatal exception during controls and land review');
}catch(e){lines.push('FAIL '+e.stack);console.error(e);if(inst)try{await instances.screenshot(inst,path.join(out,'failure.png'),3,true);}catch{}process.exitCode=1;}
finally{
 if(inst&&fs.existsSync(inst.log))fs.copyFileSync(inst.log,path.join(out,'runtime.txt'));
 fs.writeFileSync(path.join(out,'result.txt'),lines.join('\n')+'\n');
 await instances.stopAll();clearTimeout(watchdog);
}

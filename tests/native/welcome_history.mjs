// Issue 71: real new-course route, with the released executable as a negative control.
import fs from 'node:fs';
import path from 'node:path';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
const root=path.resolve(import.meta.dirname,'../..');
const out=path.join(root,'build/issue71',process.env.ISSUE71_LABEL||'candidate');
fs.mkdirSync(out,{recursive:true});
if(!process.env.GAMELOCK_SLOT)throw Error('Native game lease required');
const instances=new Instances(root),sleep=ms=>new Promise(r=>setTimeout(r,ms));
let inst;
const watchdog=setTimeout(async()=>{await instances.stopAll();process.exit(1)},150000);
try {
 inst=await instances.launch({exe:process.env.ISSUE71_EXE,gameDir:path.join(root,'build/native_run/game'),env:{SIMGOLF_MODS_DIR:path.join(root,'mods'),SIMGOLF_DATA_DIR:path.join(root,'data'),SIMGOLF_SEED:'2',SIMGOLF_DISPLAY:'display=windowed;window=1920x1080;fps=60',SIMGOLF_FRONTEND_LOG:'1'}});
 const B=inst.bridge,S=new Symbols(path.join(root,'data/symbols.json')),ui=new UI(inst,S);
 const log=()=>fs.readFileSync(inst.log,'utf8');
 const layout=screen=>{const line=log().split(/\r?\n/).filter(x=>x.startsWith(`frontend: layout screen ${screen} `)).pop();if(!line)return null;return Object.fromEntries([...line.matchAll(/ ([a-z]+\d*) (-?\d+),(-?\d+)/g)].map(m=>[m[1],[+m[2],+m[3]]]));};
 const wait=async fn=>{for(let i=0;i<120;i++){const r=fn();if(r)return r;await sleep(250);}throw Error('Timed out waiting for UI');};
 const click=async p=>{if(!p)throw Error('Missing UI target');await B.request('wmove',{x:p[0],y:p[1]});await B.request('wclick',{x:p[0],y:p[1]});};
 await instances.waitTitle(inst);
 await click((await wait(()=>layout(1))).btn1);
 await click((await wait(()=>layout(2)))[process.env.ISSUE71_DIFFICULTY==='easy'?'btn0':'btn2']);
 const W=await wait(()=>layout(3));
 await click(W[process.env.ISSUE71_ROW||'row0']);
 await click(await wait(()=>layout(3)?.ok));
 await ui.waitCourse();
 await sleep(12000);
 await B.request('pause');await S.write(B,'paused_in_game',1);
 const messages=log().split(/\r?\n/).filter(l=>/^hud: message \d+ \(/.test(l));
 fs.writeFileSync(path.join(out,'messages.json'),JSON.stringify(messages,null,2));
 console.log(messages.join('\n'));
 console.log('STATE '+JSON.stringify(await B.request('peek',{addr:0x834170,type:'i32'})));
 if(messages.filter(l=>l.includes('Welcome to')).length!==1)throw Error('Expected exactly one welcome history entry');
 await B.request('resume');await sleep(1000);
 await B.request('wmove',{x:1342,y:34});await sleep(250);await B.request('wclick',{x:1342,y:34});await sleep(1000);
 if(!/hud: history open/.test(log()))throw Error('Actual bell click must open history');
 await instances.screenshot(inst,path.join(out,'history.png'),2,true);
 if(log().split(/\r?\n/).filter(l=>/^hud: message \d+ \(.*Welcome to/.test(l)).length!==1)throw Error('Opening history duplicated the welcome');
 console.log('PASS: actual new course has one welcome entry');
} catch(e){if(inst)await instances.screenshot(inst,path.join(out,'failure.png'),2,true);console.error(e.stack);process.exitCode=1;}
finally{clearTimeout(watchdog);if(inst)fs.copyFileSync(inst.log,path.join(out,'runtime.log'));await instances.stopAll();}

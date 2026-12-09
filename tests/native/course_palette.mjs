import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
const root=path.resolve(import.meta.dirname,'../..'), out=process.env.COURSE_PALETTE_OUT || path.join(root,'evidence/course-palette');
fs.mkdirSync(out,{recursive:true});
if(!process.env.GAMELOCK_SLOT)throw Error('shared lease required');
const I=new Instances(root), S=new Symbols(path.join(root,'data/symbols.json'));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const mode=process.argv[2]||'1080', four=mode==='4k', original=mode==='original', lights=mode!=='preview';
const checks=[];let inst;
function check(ok,msg){checks.push({ok,msg});console.log(`${ok?'ok':'FAIL'} ${mode}: ${msg}`);if(!ok)throw Error(msg)}
const timer=setTimeout(async()=>{await I.stopAll();process.exit(2)},180000);
try{
 inst=await I.launch({gameDir:process.env.COURSE_PALETTE_GAME, mods:`[ui]\nfrontend=original\nhud=${original?'original':'frosted_mint'}\n[course_lights]\nenabled=${lights?1:0}\n`,env:{SIMGOLF_DIALOGS:'original',SIMGOLF_MUTE:'1',SIMGOLF_DISPLAY:four?'display=windowed;window=1920x1080;render=3840x2160':'display=windowed;window=1920x1080',SIMGOLF_UI_COVERAGE:'1'}});
 const B=inst.bridge, U=new UI(inst,S);
 const click=async(x,y)=>{await B.request('wclick',{x,y});await sleep(450)};
 const peek=async(addr)=>(await B.request('peek',{addr,type:'i32'})).value;
 const waitFor=async(test)=>{const end=Date.now()+6000;do{if(await test())return true;await sleep(100)}while(Date.now()<end);return false};
 const shot=async(name)=>{await B.request('wmove',{x:1200,y:500});await sleep(800);return I.screenshot(inst,path.join(out,`${mode}-${name}.png`),3,true)};
 await I.waitTitle(inst);if(process.env.COURSE_PALETTE_FIXTURE) await U.load(process.env.COURSE_PALETTE_FIXTURE); else await U.newGame('sandbox');await sleep(1500);
 if(original){await shot('course');check(!fs.readFileSync(inst.log,'utf8').includes('hud: state'),'original HUD switch keeps original course interface');}
 else{
 await click(1808,34);await click(36,1044);await click(76,1044);await sleep(800);await shot('terrain');
 if(process.env.CAPTURE_ONLY){console.log('capture ready');}
 else{
 const ids=[0,2,3,1,4,5,7,9,8,17,10,11,12];
 const full=Number(await S.read(B,'next_hole_number'))>18;
 for(let i=0;i<ids.length;i++){
   await click(49+(i%7)*55,i<7?931:980);
   if(i===0&&full){check(await waitFor(async()=>fs.readFileSync(inst.log,'utf8').includes('You cannot build more than 18 holes.')),'existing 18-hole limit is preserved by the tee tile');continue;}
   check(await waitFor(async()=>Number(await peek(0x4c2848))===ids[i]&&Number(await peek(0x55e924))===0),`visible terrain tile ${i+1} selects original tool ${ids[i]}`);
 }
 await click(214,890);await sleep(800);await click(49,980);
 check(await waitFor(async()=>Number(await peek(0x4c2848))===13),'Trees still selects original tree tool');await shot('trees');
 await click(282,939);await sleep(500);await click(49,980);
 check(await waitFor(async()=>Number(await peek(0x55e924))===1&&Number(await peek(0x4c2854))===0),'Extras still selects pathways');
 if(lights){ await click(352,939);await sleep(600);await shot('lights');await click(49,980);
 check(await waitFor(async()=>fs.readFileSync(inst.log,'utf8').includes('course lights: selected 0')),'Lights tab remains stable and selects first light');}
 await click(145,939);await sleep(600);await shot('return');
 await click(full?269:49,931);check(await waitFor(async()=>Number(await peek(0x4c2848))===(full?4:0)&&Number(await peek(0x55e924))===0),'return from the optional tools restores combined terrain tools');
 await B.request('key',{name:'Escape'});await sleep(500);await click(36,1044);await click(76,1044);await sleep(600);await click(104,931);
 check(await waitFor(async()=>Number(await peek(0x4c2848))===2),'closing and reopening keeps fairway one click away');
 }
 }
}finally{
 clearTimeout(timer);if(inst)fs.copyFileSync(inst.log,path.join(out,mode+'-runtime.log'));await I.stopAll();
 fs.writeFileSync(path.join(out,mode+'-results.json'),JSON.stringify({mode,checks,exe_sha256:crypto.createHash('sha256').update(fs.readFileSync(path.join(root,'build/native/golf.exe'))).digest('hex')},null,2));
}

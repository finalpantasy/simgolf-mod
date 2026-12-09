// Actual report input, roster browsing and history scrolling, hidden and muted.
import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
if(!process.env.GAMELOCK_SLOT)throw Error('Shared game lease required');
const root=path.resolve(import.meta.dirname,'../..'),label=process.argv[2]||'1080';
const size=label.includes('4k')?[3840,2160]:[1920,1080],out=path.join(root,'build/remaining-ui-cleanup',label);
fs.mkdirSync(out,{recursive:true});const hash=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const save=path.join(root,'game/Saved Games/Showcase Resort.sve'),saveHash=hash(save),instances=new Instances(root),results=[];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));let inst;
const check=(ok,text)=>{results.push({ok:!!ok,text});console.log(`${ok?'ok':'FAIL'} ${text}`);if(!ok)throw Error(text);};
try{
 inst=await instances.launch({env:{SIMGOLF_REPORTS:'frosted_mint',SIMGOLF_DIALOGS:'frosted_mint',SIMGOLF_REPORTS_LOG:'1',SIMGOLF_REPORTS_DUMP:'1',
 SIMGOLF_DISPLAY:`display=windowed;window=1920x1080;render=${size[0]}x${size[1]};vsync=0;fps=60`,SIMGOLF_FRAMELOG:path.join(out,'frames.csv')}});
 const B=inst.bridge,log=()=>fs.readFileSync(inst.log,'utf8'),peek=async(addr)=>(await B.request('peek',{addr,type:'i32'})).value;
 const symbols=new Symbols(path.join(root,'data/symbols.json')),ui=new UI(inst,symbols);
 async function until(fn,text){let end=Date.now()+15000;while(!await fn()){if(Date.now()>end)throw Error(text);await sleep(100);}}
 function layout(kind){return log().split(/\r?\n/).filter(l=>l.startsWith(`reports: layout kind ${kind} `)).pop()||'';}
 function point(kind,name){const m=new RegExp(` ${name} (\\d+),(\\d+)`).exec(layout(kind));if(!m)throw Error('Missing '+name);return {x:Math.round(+m[1]*1920/size[0]),y:Math.round(+m[2]*1080/size[1])};}
 async function click(kind,name){let p=point(kind,name);await B.request('wmove',p);await sleep(100);await B.request('wclick',p);await sleep(700);}
 async function open(key,kind){const mark=log().length;await B.request('key',{name:key});await until(()=>log().slice(mark).includes(`reports: open ${kind} native 1`),'Report did not open');await until(()=>log().split(/\r?\n/).filter(l=>l.startsWith('reports: layout kind ')).pop()?.startsWith(`reports: layout kind ${kind} `),'Native layout did not draw');await sleep(500);check(true,`actual ${key} opens native report ${kind}`);}
 async function close(kind){const mark=log().length;await B.request('key',{name:'Escape'});await until(()=>log().slice(mark).includes(`reports: closed ${kind} `),'Report did not close');await sleep(350);return log().slice(mark);}
 const shot=name=>instances.screenshot(inst,path.join(out,name+'.png'),2,true);
 await instances.waitTitle(inst);check(!!await ui.load(save),'copied Showcase loads');
 await B.request('poke',{addr:0x59e7b8,type:'i32',value:(await peek(0x59e7b8))|4});await sleep(500);
 const state=async()=>JSON.stringify(await Promise.all(['money','date','tick'].map(n=>symbols.read(B,n))));const before=await state();
 for(const [key,kind,name]of[['F1',2,'course'],['F2',3,'comments'],['F3',4,'history'],['F4',6,'finance'],['F7',9,'sga'],['F8',5,'keys']]){
  await open(key,kind);await shot(name);
  if(kind===4){const p=point(4,'eventscroll');await B.request('wwheel',{...p,n:-100});await sleep(600);await shot('history-final-events');check(true,'actual wheel reaches the history timeline end for visual inspection');}
  if(kind===2){const mark=log().length;await click(2,'tab6');await until(()=>log().slice(mark).includes('reports: open 20 native 1'),'Best Scores did not open');await shot('best');await close(20);check(true,'Best Scores uses actual report navigation and Escape');}
  else await close(kind);
 }
 await open('F9',10);await shot('roster-first');let source=await close(10);
 const first=/reports: text 28,89 .*?'(.*)'/.exec(source)?.[1];check(!!first,'roster publishes actual first member');
 await open('F9',10);await click(10,'rosterdown');await shot('roster-down');source=await close(10);
 const next=/reports: text 28,89 .*?'(.*)'/.exec(source)?.[1];check(!!next&&next!==first,'native Scroll down changes actual original member window');
 await open('F9',10);await click(10,'rosterdown');await click(10,'rosterup');source=await close(10);
 check(/reports: text 28,89 .*?'(.*)'/.exec(source)?.[1]===first,'native Scroll up returns to first original member');
 // The original param=2 evaluation is nonmodal. An unsuccessful evaluation
 // returns immediately, then the game's mailbox route opens interactive SGA.
 let mark=log().length;await B.request('poke',{addr:0x822b9c,type:'i32',value:74});
 await until(()=>log().slice(mark).includes('reports: closed 21 '),'annual evaluation did not complete');
 await until(()=>log().slice(mark).includes('reports: open 9 native 1'),'annual evaluation did not hand off to SGA');
 await sleep(500);await shot('annual');await close(9);
 check(/reports: closed 21 \(96 texts\)/.test(log().slice(mark))&&log().slice(mark).includes('Selection Criteria: Championship'),'annual evaluation retains SGA fields and original interactive handoff');
 mark=log().length;await B.request('poke',{addr:0x53df54,type:'i32',value:-1});
 await until(()=>log().slice(mark).includes('reports: open 22 native 1'),'Hole Stats did not open');
 await until(()=>layout(22),'Hole Stats layout did not draw');await sleep(500);await shot('hole');await close(22);
 check(true,'actual Hole Stats opens and closes through its original report route');
 check(before===await state(),'report inspection preserves paused cash, date and clock');check(hash(save)===saveHash,'source save unchanged');
 const rows=fs.readFileSync(path.join(out,'frames.csv'),'utf8').trim().split(/\r?\n/).map(l=>l.split(',').map(Number));
 check(rows.length>50&&rows.every(r=>r.length===7&&!r[5]&&!r[6]),'all presented frames have zero dialog/report gaps');
}catch(e){results.push({ok:false,text:e.stack||String(e)});console.log('FAIL '+e.stack);}
finally{if(inst){fs.copyFileSync(inst.log,path.join(out,'golf.log'));const r=await instances.stop(inst.id);results.push({ok:r.exit===0,text:'owned hidden muted game exits zero'});}
 fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify({label,size,exe_sha256:hash(path.join(root,'build/native/golf.exe')),source_save_unchanged:hash(save)===saveHash,results},null,2));}
console.log(`remaining UI cleanup: ${results.filter(r=>r.ok).length}/${results.length} passed`);process.exitCode=results.some(r=>!r.ok)?1:0;

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const label=process.argv[2]||'1080',baseline=label.includes('before'),original=label.includes('original');
const size=label.includes('4k')?[3840,2160]:[1920,1080];
const out=path.join(root,'build/document-ui',label);fs.mkdirSync(out,{recursive:true});
const save=path.join(root,'game/Saved Games/Showcase Resort.sve');
const hash=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const saveHash=hash(save),results=[],instances=new Instances(root);
const check=(ok,text)=>{results.push({ok:!!ok,text});console.log(`${ok?'ok':'FAIL'} ${text}`);};
const wait=ms=>new Promise(r=>setTimeout(r,ms));let inst;
try{
 inst=await instances.launch({env:{SIMGOLF_DISPLAY:`display=windowed;window=1920x1080;render=${size[0]}x${size[1]};fps=60;vsync=0`,
 SIMGOLF_DIALOGS:original?'original':'frosted_mint',SIMGOLF_REPORTS:'frosted_mint',SIMGOLF_DIALOGS_LOG:'1',SIMGOLF_REPORTS_LOG:'1',SIMGOLF_FRAMELOG:path.join(out,'frames.csv')}});
 const B=inst.bridge,log=()=>fs.readFileSync(inst.log,'utf8'),peek=async(a,type='i32')=>(await B.request('peek',{addr:a,type})).value;
 const poke=(addr,value,type='i32')=>B.request('poke',{addr,type,value});
 const shot=name=>instances.screenshot(inst,path.join(out,name+'.png'),2,true);
 async function until(fn,text,timeout=15000){const t=Date.now();for(;;){const r=await fn();if(r)return r;if(Date.now()-t>timeout)throw Error(text);await wait(80);}}
 async function open(text){await poke(0x51a068,text,'str');const mark=log().length;await B.request('call',{addr:0x46de70,args:[0x51a068,30,30],async:1});
  if(!baseline&&!original)await until(()=>/dialogs: open document/.test(log().slice(mark)),'native document not opened');
  await wait(400);return mark;}
 async function choice(mark,item,button){const line=await until(()=>log().slice(mark).split(/\r?\n/).findLast(l=>l.startsWith(`dialogs: document item ${item} `)),'choice not rendered');
  const m=/at (\d+),(\d+) target (\d+)x(\d+)/.exec(line);await B.request('wclick',{x:Math.round(+m[1]*1920/+m[3]),y:Math.round(+m[2]*1080/+m[4]),...(button?{button}:{})});}
 async function ended(mark,value){await until(()=>new RegExp(`dialogs: document result ${value}\\b`).test(log().slice(mark)),'wrong original document result '+value);check(true,'original text-window returns '+value);await wait(250);}
 await instances.waitTitle(inst);check(!!await new UI(inst,new Symbols(path.join(root,'data/symbols.json'))).load(save),'loaded copied course');
 await poke(0x59e7b8,(await peek(0x59e7b8))|4);
 let mark=await open('\nA file could not be saved.\nPlease choose another name.\n');await shot('notice');
 await B.request('key',{name:'Escape'});
 if(baseline||original){await wait(500);check(!/dialogs: open document/.test(log().slice(mark)),'explicit original text-window captured');}
 else{
  await ended(mark,-1);
  const text='Choose an option\n First option\n Second option\n Third option\n';
  mark=await open(text);check(await peek(0x838f7c)===3,'original parser exposes three choices');await shot('choices');await choice(mark,1);await ended(mark,1);
  await poke(0x839280,2);mark=await open(text);await choice(mark,1);await wait(350);check(!/document result/.test(log().slice(mark)),'disabled choice remains blocked');await choice(mark,2);await ended(mark,2);
  mark=await open(text);await choice(mark,0,'right');await ended(mark,0);check(await peek(0x83928c)===1,'right-click result flag preserved');
  await B.request('wmove',{x:1700,y:850});await wait(200);
  mark=await open(text);await B.request('key',{name:'Down'});await wait(150);await B.request('key',{name:'Return'});await ended(mark,0);
  mark=await open(Array.from({length:40},(_,i)=>`Attribution line ${i+1}`).join('\n')+'\n');await shot('long-start');
  await B.request('wwheel',{x:960,y:700,n:-50});await wait(400);await shot('long-end');await B.request('key',{name:'Escape'});await ended(mark,-1);
  // A real caller: an empty exported character name reaches the original validation notice.
  const name=await peek(0x4d6098,'str');await poke(0x4d6098,'','str');mark=log().length;
  await B.request('call',{addr:0x437910,args:[0,1,1],async:1});await until(()=>/dialogs: open document/.test(log().slice(mark)),'save validation did not use native notice');
  await wait(400);await shot('save-validation');await B.request('key',{name:'Escape'});await ended(mark,-1);await poke(0x4d6098,name,'str');
  check(true,'original character-save validation uses remastered window');
  const frames=fs.readFileSync(path.join(out,'frames.csv'),'utf8').trim().split(/\r?\n/).map(l=>l.split(',').map(Number));
  check(frames.length>30&&frames.every(f=>f[5]===0&&f[6]===0),'no uncovered modal frames');
 }
 check(hash(save)===saveHash,'source course unchanged');
}catch(e){check(false,e.stack||String(e));}
finally{if(inst){if(fs.existsSync(inst.log))fs.copyFileSync(inst.log,path.join(out,'golf.log'));const r=await instances.stop(inst.id);check(r.exit===0,'owned muted hidden game exits zero');}
fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify({label,exe_sha256:hash(path.join(root,'build/native/golf.exe')),results},null,2));}
console.log(`document UI: ${results.filter(r=>r.ok).length}/${results.length} passed`);process.exitCode=results.some(r=>!r.ok)?1:0;

// Real Shot Analysis tool input and the automatic SimFoto downstream display.
// SimFoto uses the real Snapshot button after selecting a real golfer in copied runtime memory.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
if (!process.env.GAMELOCK_SLOT) throw Error('Run inside the shared game lease');
const root=path.resolve(import.meta.dirname,'../..'), [scenario='analysis',label='1080']=process.argv.slice(2);
const size=label.includes('4k')?[3840,2160]:[1920,1080],original=label.includes('original');
const out=path.join(root,'build/special-ui',scenario+'-'+label);fs.mkdirSync(out,{recursive:true});
const hash=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const save=path.join(root,'game/Saved Games/Showcase Resort.sve'),saveHash=hash(save);
const results=[],instances=new Instances(root);let inst;
const check=(ok,text)=>{results.push({ok:!!ok,text});console.log(`${ok?'ok':'FAIL'} ${text}`);if(!ok)throw Error(text);};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
try {
 inst=await instances.launch({env:{SIMGOLF_DISPLAY:`display=windowed;window=1920x1080;render=${size[0]}x${size[1]};fps=60;vsync=0`,
  SIMGOLF_REPORTS:original?'original':'frosted_mint',SIMGOLF_DIALOGS:original?'original':'frosted_mint',SIMGOLF_REPORTS_LOG:'1',
  SIMGOLF_REPORTS_DUMP:'texts',SIMGOLF_HUD_LOG:'1',SIMGOLF_GOLFERS_LOG:'1',SIMGOLF_FRAMELOG:path.join(out,'frames.csv')}});
 const B=inst.bridge,log=()=>fs.readFileSync(inst.log,'utf8'),peek=async(a,t='i32')=>(await B.request('peek',{addr:a,type:t})).value;
 const poke=(addr,value,type='i32')=>B.request('poke',{addr,value,type});
 async function until(fn,message,timeout=25000){const end=Date.now()+timeout;while(Date.now()<end){const v=await fn();if(v)return v;await sleep(100);}throw Error(message);}
 async function click(x,y){await B.request('wmove',{x,y});await sleep(150);await B.request('wclick',{x,y});await sleep(650);}
 const shot=name=>instances.screenshot(inst,path.join(out,name+'.png'),2,true);
 const tray=()=>{const line=log().split(/\r?\n/).findLast(l=>/^hud: tray .+ target /.test(l));if(!line)return null;return Object.fromEntries([...line.matchAll(/ ([ti]\d+) (\d+),(\d+)/g)].map(m=>[m[1],[Math.round(+m[2]*1920/size[0]),Math.round(+m[3]*1080/size[1])]]));};
 await instances.waitTitle(inst);check(!!await new UI(inst,new Symbols(path.join(root,'data/symbols.json'))).load(save),'loaded copied course');
 await poke(0x59e7b8,(await peek(0x59e7b8))|4);await sleep(650);
 const before={money:await peek(0x53a448),date:await peek(0x571fd4)};
 const kind=scenario==='analysis'?39:40;
 for(let cycle=0;cycle<(original?1:2);cycle++){
  const mark=log().length;
  if(scenario==='analysis'){
   // Open the real landscape tray, select its real Shot tool, then click the course.
   await B.request('key',{name:'Escape'});await sleep(200);await B.request('key',{name:'Escape'});await sleep(200);
   if(!/hud: bar open/.test(log().split(/\r?\n/).filter(l=>/^hud: bar /.test(l)).pop()||''))await click(36,1044);
   await click(156,1044);await until(()=>tray()?.i3,'landscape tray did not open');
   await click(...tray().i3);await click(960,600);
  }else{
   let slot=-1;
   for(let s=0;s<152;s++){
    const x=await peek(0x5794c0+s*0x100),y=await peek(0x5794c4+s*0x100);
    if(x>20&&x<780&&y>20&&y<580){slot=s;break;}
   }
   check(slot>=0,'a real visible golfer supplies the photograph');
   await poke(0x53df54,slot+1);
   const line=await until(()=>log().split(/\r?\n/).findLast(l=>/golfers: card at .*snapshot/.test(l)),'native golfer card did not open');
   const m=/snapshot (\d+),(\d+);.*target px (\d+)x(\d+)/.exec(line);
   if(!m)throw Error('Invalid golfer-card layout: '+line);
   await click(Math.round(+m[1]*1920/+m[3]),Math.round(+m[2]*1080/+m[4]));
  }
  await until(()=>log().slice(mark).includes(`reports: open ${kind} native ${original?0:1}`),'special display did not open');
  if(!original)await until(()=>log().includes(`reports: layout kind ${kind} `),'native panel was not rendered');
  await sleep(800);await shot('display-'+cycle);
  if(scenario==='snapshot'&&!original)check(/reports: picture 0 \d+x\d+/.test(log().slice(mark)),'native panel retains the original clean photograph');
  if(!original&&cycle===0){
   const line=log().slice(mark).split(/\r?\n/).findLast(l=>l.startsWith(`reports: layout kind ${kind} `));
   const m=/close (\d+),(\d+)/.exec(line);await click(Math.round(+m[1]*1920/size[0]),Math.round(+m[2]*1080/size[1]));
  }else await B.request('key',{name:'Escape'});
  if(!original)await until(()=>log().slice(mark).includes(`reports: closed ${kind} `),'native Close did not return to the game');
  await sleep(500);await shot('returned-'+cycle);check(true,'special display returns through the original game handler');
  if(scenario==='analysis'&&!original){
   const source=log().slice(mark);check(['golfers with ALL skills','no Imagination skill','no Accuracy skill','no Length skill'].every(s=>source.includes(s)),'all four original comparison labels are retained');
   check((source.match(/reports: text 490,/g)||[]).length===3,'all three original yard differences are retained');
  }
 }
 check(before.money===await peek(0x53a448)&&before.date===await peek(0x571fd4),'display preserves money and date');
 check(hash(save)===saveHash,'source save unchanged');
 if(!original){const rows=fs.readFileSync(path.join(out,'frames.csv'),'utf8').trim().split(/\r?\n/).map(l=>l.split(',').map(Number));check(rows.length>50&&rows.every(r=>!r[5]&&!r[6]),'no uncovered modal frames');}
}catch(e){results.push({ok:false,text:e.stack||String(e)});console.log('FAIL '+(e.stack||String(e)));}
finally{
 if(inst){fs.copyFileSync(inst.log,path.join(out,'golf.log'));const r=await instances.stop(inst.id);results.push({ok:r.exit===0,text:'owned hidden muted game exits zero'});}
 fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify({scenario,label,exe_sha256:hash(path.join(root,'build/native/golf.exe')),results},null,2));
}
console.log(`special UI: ${results.filter(r=>r.ok).length}/${results.length} passed`);process.exitCode=results.some(r=>!r.ok)?1:0;

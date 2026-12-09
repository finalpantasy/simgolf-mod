// Source-bound baseline for the portrait prototype. One owned hidden, muted game.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Instances } from '../../tools/mcp/simgolf/lib/instances.js';
import { Symbols } from '../../tools/mcp/simgolf/lib/symbols.js';
import { UI } from '../../tools/mcp/simgolf/lib/ui.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const out=path.join(root,process.env.PORTRAIT_OUT||'build/portrait-baseline-v2');
const exe=process.env.PORTRAIT_EXE||'build/native/golf-baseline.exe';
fs.mkdirSync(out,{recursive:true});
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const instances=new Instances(root);
const result={checks:[],states:[],screens:[],limitations:['Uses original assets; no new art approval.']};
const check=(ok,label)=>{result.checks.push({ok,label});console.log((ok?'PASS ':'FAIL ')+label);if(!ok)throw new Error(label);};
let inst;
try {
  inst=await instances.launch({gameDir:path.join(root,'build/native_run/game'),exe,
    mods:'[ui]\nfrontend=original\n',
    env:{SIMGOLF_DIALOGS:'frosted_mint',SIMGOLF_REPORTS_LOG:'1',SIMGOLF_GOLFERS_LOG:'1',SIMGOLF_PRO_SETUP:'original',
      SIMGOLF_PORTRAITS_LOG:'1',SIMGOLF_ART_DEFAULT:process.env.PORTRAIT_HD?'hd':'original',
      SIMGOLF_SEED:'12345',SIMGOLF_DISPLAY:process.env.PORTRAIT_DISPLAY||'display=windowed;window=1920x1080;fps=60'}});
  result.pid=inst.pid;
  result.exe_sha256=crypto.createHash('sha256').update(fs.readFileSync(path.resolve(root,exe))).digest('hex');
  const B=inst.bridge;
  const pk=async(addr,type='u32',extra={})=>(await B.request('peek',{addr,type,...extra})).value;
  const symbols=new Symbols(path.join(root,'data/symbols.json'));
  const ui=new UI(inst,symbols);
  await instances.waitTitle(inst);
  const save='F:/dev/simgolf/game/Saved Games/Showcase Resort.sve';
  result.master_sha256=crypto.createHash('sha256').update(fs.readFileSync(save)).digest('hex');
  result.load=await ui.load(save);
  const snap=async(label)=>{
    const raw=Buffer.from(await pk(0x4d6088,'bytes',{len:48}),'hex');
    const state={label,profile:raw.toString('hex'),head:raw.readInt8(34),body:(raw[35]>>4)&3,
      gender:raw[33]>>7,shirt:raw[36],pants:raw[37],skin:raw[39],hair:raw[40],
      flags:raw.readUInt32LE(44),editorProfile:await pk(0x582e6e,'u16'),
      editorType:await pk(0x582dd0,'u8')};
    const pal=await pk(0x81ca14);
    if(pal){const vt=await pk(pal);const fn=await pk(vt+24);const rr=await B.request('call',{addr:fn,args:[pal]});if(rr.result)state.palette=await pk(rr.result,'bytes',{len:512});}
    result.states.push(state);
    const img=await instances.screenshot(inst,path.join(out,label+'.png'),2,true);
    result.screens.push(img.path);
    console.log(label+' '+JSON.stringify({shirt:state.shirt,pants:state.pants,body:state.body,flags:state.flags}));
    return state;
  };
  await snap('00-course-before');
  await B.request('call',{addr:0x4385d0,args:[0,0x98],async:1});
  let line;
  for(let i=0;i<30;i++){line=instances.tail(inst,2000).split('\n').filter(s=>s.includes('reports: layout kind 30 ')).pop();if(line)break;await pause(200);}
  check(!!line,'real profile/editor opened');
  result.layout=line;
  const ctl={};for(const m of line.matchAll(/ ([A-Za-z0-9+.=\-]+) (\d+),(\d+)/g))ctl[m[1]]=[+m[2],+m[3]];
  result.controls=ctl;
  const target=/target (\d+)x(\d+)/.exec(line);
  const click=async(pt)=>B.request('wclick',{x:Math.round(pt[0]*1920/Number(target[1])),y:Math.round(pt[1]*1080/Number(target[2]))});
  let prev=await snap('01-editor-original');
  for(const [key,field] of [['look6','shirt'],['look7','pants'],['look4','skin'],['look1','body'],['look2','flags']]){
    check(!!ctl[key],key+' native control exists');
    await click(ctl[key]);
    await pause(650);
    const s=await snap('02-'+field+'-changed');
    check(s[field]!==prev[field],field+' actual control changes source state');
    prev=s;
  }
  const done=ctl.done||ctl.ok;
  if(done){await click(done);await pause(850);}
  else await B.request('key',{name:'Escape'});
  await snap('03-course-after');
  check(crypto.createHash('sha256').update(fs.readFileSync(save)).digest('hex')===result.master_sha256,'source save unchanged');
  result.status='PASS';
} catch(e){result.status='FAIL';result.error=String(e);console.log('FAIL '+e.stack);}
finally{
  if(inst){fs.writeFileSync(path.join(out,'game.log'),instances.tail(inst,100000));result.stop=await instances.stop(inst.id);}
  fs.writeFileSync(path.join(out,'result.json'),JSON.stringify(result,null,2));
}
process.exitCode=result.status==='PASS'&&result.stop?.exit===0?0:1;


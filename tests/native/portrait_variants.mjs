// Real input coverage for portrait colors, body variants and fallbacks.
// All games/saves are owned hidden, muted instances. Run under gamelock.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Instances } from '../../tools/mcp/simgolf/lib/instances.js';
import { Symbols } from '../../tools/mcp/simgolf/lib/symbols.js';
import { UI } from '../../tools/mcp/simgolf/lib/ui.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const out=path.join(root,process.env.PORTRAIT_OUT||'build/portrait-variants-1080');
fs.mkdirSync(out,{recursive:true});
const instances=new Instances(root), pause=ms=>new Promise(r=>setTimeout(r,ms));
const result={checks:[],screens:[],cases:[]};let inst,B;
const check=(ok,label)=>{result.checks.push({ok,label});if(!ok)throw Error(label);};
const wait=async(fn,ms=4000)=>{const end=Date.now()+ms;while(Date.now()<end){if(await fn())return true;await pause(70);}return false;};
const logs=()=>instances.tail(inst,10000);
const layout=(kind=30)=>{const line=logs().split('\n').filter(s=>s.includes('reports: layout kind '+kind+' ')).pop();if(!line)return null;const a={};for(const m of line.matchAll(/ ([A-Za-z0-9+.=\-]+) (\d+),(\d+)/g))a[m[1]]=[+m[2],+m[3]];const t=/target (\d+)x(\d+)/.exec(line);a.target=[+t[1],+t[2]];return a;};
const click=async(name,kind=30)=>{const l=layout(kind);check(!!l?.[name],'native control '+kind+'/'+name);await B.request('wclick',{x:Math.round(l[name][0]*1920/l.target[0]),y:Math.round(l[name][1]*1080/l.target[1])});};
const pk=async(addr,type='u32',extra={})=>(await B.request('peek',{addr,type,...extra})).value;
const raw=async()=>Buffer.from(await pk(0x4d6088,'bytes',{len:48}),'hex');
const shot=async(name)=>{const r=await instances.screenshot(inst,path.join(out,name+'.png'),2,true);result.screens.push(r.path);return r;};
const palette=async(backend)=>{const vt=await pk(backend);const fn=await pk(vt+24);const r=await B.request('call',{addr:fn,args:[backend]});return Buffer.from(await pk(r.result,'bytes',{len:512}),'hex');};
try{
 inst=await instances.launch({gameDir:path.join(root,'build/native_run/game'),env:{
  SIMGOLF_DIALOGS:'frosted_mint',SIMGOLF_REPORTS_LOG:'1',SIMGOLF_PORTRAITS_LOG:'1',SIMGOLF_GOLFERS_LOG:'1',
  SIMGOLF_ART_DEFAULT:'hd',SIMGOLF_PRO_SETUP:'original',SIMGOLF_SEED:'12345',
  ...(process.env.PORTRAIT_PACK?{SIMGOLF_PORTRAITS_DIR:path.resolve(root,process.env.PORTRAIT_PACK)}:{}),
  SIMGOLF_DISPLAY:process.env.PORTRAIT_DISPLAY||'display=windowed;window=1920x1080;fps=60'},
  mods:'[ui]\nfrontend=original\n'});
 B=inst.bridge;result.pid=inst.pid;
 result.exe_sha256=crypto.createHash('sha256').update(fs.readFileSync(path.join(root,'build/native/golf.exe'))).digest('hex');
 const save='F:/dev/simgolf/game/Saved Games/Showcase Resort.sve';
 const sha=()=>crypto.createHash('sha256').update(fs.readFileSync(save)).digest('hex');
 result.master_before=sha();
 await instances.waitTitle(inst);
 await new UI(inst,new Symbols(path.join(root,'data/symbols.json'))).load(save);
 await B.request('call',{addr:0x4385d0,args:[0,0x98],async:1});
 check(await wait(()=>!!layout(),10000),'profile opens');
 check(await wait(()=>/portrait: profile 0 .*direct 304x736/.test(logs())),'direct native-sized portrait published');
 await shot('00-male-start');
 for(let gender=0;gender<2;gender++){
  const before=await raw(),female=!!(before[33]&128);
  check(female===!!gender,'gender source matches scenario '+gender);
  if(process.env.PORTRAIT_ROSTER){
   const initialHead=(await raw())[34],initialMood=await pk(0x579540+0x99*256,'u16');
   for(let head=0;head<19;head++){
    const headMark=logs().length;
    await B.request('poke',{addr:0x4d60aa,type:'u8',value:head});
    for(let expr=0;expr<3;expr++){
     const mark=expr===0?headMark:logs().length;
     await B.request('poke',{addr:0x579540+0x99*256,type:'u16',value:(initialMood&~0xc000)|[0x4000,0,0x8000][expr]});
     const re=new RegExp('portrait: profile 0 head '+head+' male '+(female?0:1)+' expression '+expr+' .*replacement 1');
     check(await wait(()=>re.test(logs().slice(mark))),'roster '+gender+'/'+head+'/'+expr+' resolves replacement');
     if([0,4,8,14,18].includes(head)&&expr===0)await shot('roster-'+gender+'-'+head);
    }
   }
   await B.request('poke',{addr:0x4d60aa,type:'u8',value:initialHead});
   await B.request('poke',{addr:0x579540+0x99*256,type:'u16',value:initialMood});
   await pause(300);
   check(/portrait: preview profile 0 source .*direct 192x192 transparent 1/.test(logs()),'direct transparent preview available '+gender);
   check(/portrait: preview profile 0 source .*painted 2 clear [1-9]\d+ solid [1-9]\d+/.test(logs()),'both painted preview views have alpha and visible figures '+gender);
  }
  for(const [ctl,off,first] of [['look6',36,0],['look7',37,20]]){
   const seen=new Set();
   for(let i=0;i<10;i++){
    const r=await raw(),old=r[off];seen.add(old);
    const bank=female?139:0,source=await palette(await pk(0x81ca6c+(bank+old)*88));
    let work;
    check(await wait(async()=>{work=await palette(await pk(0x81ca14));return work.subarray(first*2,(first+20)*2).equals(source.subarray(first*2,(first+20)*2));}),
      'working palette settles after input '+gender+'/'+ctl+'/'+old);
    check(work.subarray(first*2,(first+20)*2).equals(source.subarray(first*2,(first+20)*2)),
      (female?'female ':'male ')+ctl+' palette '+old+' agrees with source bank');
    result.cases.push({female,control:ctl,value:old,palette:work.subarray(first*2,(first+20)*2).toString('hex')});
    await click(ctl);
    check(await wait(async()=>((await raw())[off])===(old+1)%10),'color increments via real input');
    await pause(130);
   }
   check(seen.size===10,'all ten '+ctl+' choices '+gender);
  }
  const bodies=new Set();
  for(let i=0;i<4;i++){
   const r=await raw(),body=(r[35]>>4)&3;bodies.add(body);
   await shot('body-'+gender+'-'+body);
   await click('look1');
   check(await wait(async()=>(((await raw())[35]>>4)&3)===(body+1)%4),'body cycles '+gender+'/'+body);
  }
  check(bodies.size===4,'four body types '+gender);
  for(let i=0;i<2;i++){
   const old=!!((await raw())[44]&8);await click('look2');
   check(await wait(async()=>!!((await raw())[44]&8)!==old),'adult/child control '+gender+'/'+i);
   await pause(150);await shot('size-'+gender+'-'+i);
  }
  const skin=new Set();
  for(let i=0;i<4;i++){
   const old=(await raw())[39];skin.add(old);await click('look4');
   check(await wait(async()=>(await raw())[39]===(old+1)%4),'skin cycle '+gender+'/'+i);
  }
  check(skin.size===4,'four skin choices '+gender);
  if(female){
   const hair=new Set();
   for(let i=0;i<5;i++){const old=(await raw())[40];hair.add(old);await click('look5');check(await wait(async()=>(await raw())[40]===(old+1)%5),'female hair cycle '+i);}
   check(hair.size===5,'five female hair choices');
  } else {
   const mark=logs().length;await B.request('mods_set',{key:'ui.portraits',value:'original'});await pause(500);
   check(/reports: picture 0 76x184/.test(logs().slice(mark)),'original switch republishes captured picture');
   await shot('fallback-original');
   await B.request('mods_set',{key:'ui.portraits',value:'native'});await pause(500);
   await shot('restored-native');
   const head=(await raw())[34];
   await B.request('poke',{addr:0x4d60aa,type:'u8',value:21});await pause(500);
   await shot('fallback-custom-head');
   check(!/portrait: profile 0 head 21/.test(logs()),'custom head uses original fallback');
   await B.request('poke',{addr:0x4d60aa,type:'u8',value:head});await pause(500);
   check(/portrait: profile 0 head /.test(logs()),'stock portrait returns after custom fallback');
   await click('look3');
   check(await wait(async()=>!!((await raw())[33]&128)),'female selection via real input');
  }
 }
 await shot('female-final');
 await click('done');await pause(700);
 check(result.master_before===sha(),'original master save unchanged');
 result.status='PASS';
}catch(e){result.status='FAIL';result.error=String(e);console.log(e.stack);}
finally{if(inst){fs.writeFileSync(path.join(out,'game.log'),logs());result.stop=await instances.stop(inst.id);}
 fs.writeFileSync(path.join(out,'result.json'),JSON.stringify(result,null,2));}
console.log(result.status,result.checks.length+' checks',result.cases.length+' palette choices',JSON.stringify(result.stop));
process.exitCode=result.status==='PASS'&&result.stop?.exit===0?0:1;


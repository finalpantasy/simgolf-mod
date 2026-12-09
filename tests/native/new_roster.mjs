// Actual profiles, expressions, arrivals, player selection, imports and persistence.
// Bridge-controlled setup is labeled separately from real player input.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const out=path.resolve(root,process.env.ROSTER_OUT||'build/new-roster-native');fs.mkdirSync(out,{recursive:true});
const roster=JSON.parse(fs.readFileSync(path.join(root,'data/roster/new-golfers.json'))).characters;
const instances=new Instances(root),symbols=new Symbols(path.join(root,'data/symbols.json'));
const result={checks:[],screens:[],stops:[],limitations:['Profile matrix and arrival sampling use controlled original-function calls. Actual click selection, clothing input and save/reload are checked separately.']};
const windowSize=/window=(\d+)x(\d+)/.exec(process.env.ROSTER_DISPLAY||'window=1920x1080');
let inst,B,ui,base,memberBase,quoteBase;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const check=(ok,label)=>{result.checks.push({ok,label});console.log((ok?'PASS ':'FAIL ')+label);if(!ok)throw Error(label);};
const wait=async(fn,ms=10000)=>{const end=Date.now()+ms;while(Date.now()<end){if(await fn())return true;await sleep(80);}return false;};
const pk=async(addr,type='u32',len=64)=>(await B.request('peek',{addr,type,len})).value;
const po=(addr,type,value)=>B.request('poke',{addr,type,value});
const logs=()=>instances.tail(inst,2000000);
const layout=()=>{const line=logs().split('\n').filter(l=>l.includes('reports: layout kind 30 ')).pop();if(!line)return null;const r={};for(const m of line.matchAll(/ ([A-Za-z0-9+.=\-]+) (\d+),(\d+)/g))r[m[1]]=[+m[2],+m[3]];const size=/target (\d+)x(\d+)/.exec(line);r.target=[+size[1],+size[2]];return r;};
const click=async(name)=>{const p=layout();check(!!p?.[name],'actual native '+name+' control exists');await B.request('wclick',{x:Math.round(p[name][0]*(+windowSize[1])/p.target[0]),y:Math.round(p[name][1]*(+windowSize[2])/p.target[1])});};
const shot=async(name)=>{const r=await instances.screenshot(inst,path.join(out,name+'.png'),2,true);result.screens.push(r.path);};
const launch=async(enabled=true)=>{
 inst=await instances.launch({gameDir:path.join(root,'build/native_run/game'),mods:'[ui]\nfrontend=original\n[gameplay]\nnew_roster='+(enabled?1:0)+'\n',env:{SIMGOLF_DIALOGS:'frosted_mint',SIMGOLF_REPORTS_LOG:'1',SIMGOLF_GOLFERS_LOG:'1',SIMGOLF_PORTRAITS_LOG:'1',SIMGOLF_PORTRAITS_DIR:path.join(root,'art_local/portraits/new-roster-20261015'),SIMGOLF_PRO_SETUP:'original',SIMGOLF_SEED:'12345',SIMGOLF_DISPLAY:process.env.ROSTER_DISPLAY||'display=windowed;window=1920x1080;fps=60'}});
 B=inst.bridge;ui=new UI(inst,symbols);await instances.waitTitle(inst);
};
const stop=async(name)=>{if(!inst)return;fs.writeFileSync(path.join(out,name+'.log'),logs());const r=await instances.stop(inst.id);result.stops.push(r);inst=null;check(r.exit===0,name+' owned game exits0');};
const load=async(file)=>{await ui.load(file);base=(await B.request('peek',{addr:0x4d6088,type:'u32'})).addr;memberBase=(await B.request('peek',{addr:0x5849e0,type:'u32'})).addr;quoteBase=(await B.request('peek',{addr:0x543d10,type:'u32'})).addr;await symbols.write(B,'paused_in_game',1);await sleep(200);};
const open=async(profile)=>{const mark=logs().length;await B.request('call',{addr:0x4385d0,args:[profile,0x98],async:1});check(await wait(()=>logs().slice(mark).includes('portrait: profile '+profile+' ')),'profile '+profile+' actually renders');};
const close=async()=>{await click('done');check(await wait(async()=>!(await B.request('ping')).modal),'profile closes through actual input');};
const snapshot=async()=>{const r=[];for(let i=0;i<76;i++)r.push(await pk(base+i*560,'bytes',48));return r;};
const source='F:/dev/simgolf/game/Saved Games/Showcase Resort.sve';
const hashSource=()=>crypto.createHash('sha256').update(fs.readFileSync(source)).digest('hex');
try {
 result.exe_sha256=crypto.createHash('sha256').update(fs.readFileSync(path.join(root,'build/native/golf.exe'))).digest('hex');result.source_before=hashSource();
 await launch(false);await load(source);result.originals=await snapshot();await stop('original-mode');
 await launch();await load(source);check(JSON.stringify(await snapshot())===JSON.stringify(result.originals),'all original 76 identity headers match original mode');
 for(let i=0;i<45;i++) {
  const c=roster[i],profile=84+i,r=Buffer.from(await pk(base+profile*560,'bytes',560),'hex');
  check(r.subarray(16,32).toString('latin1').split('\0')[0]===c.name,'distinct stored identity '+c.name);
  check(r[41]===0x52&&r[42]===i+1&&r[43]===0x4e,'stable separate portrait identity '+c.name);
  check((r[33]>>7)===(c.gender==='F'?1:0)&&!!(r[44]&8)===c.child,'gender and child semantics '+c.name);
  if(c.child)check((r[33]&0x18)===8,'child visitor is single rather than married');
  check(r.subarray(48).toString('latin1').split('\0')[0]===c.biography,'stored personal biography '+c.name);
  const q=Buffer.from(await pk(quoteBase+profile*1250,'bytes',1250),'hex');
  const events=[0,1,3,9,13,19],sayings=Object.values(c.sayings);
  for(let n=0;n<6;n++)check(q.subarray(events[n]*50,(events[n]+1)*50).toString('latin1').split('\0')[0]===sayings[n],'stored event saying '+c.name+' / '+n);
  if(i<25)check(await pk(memberBase+profile*44+2,'u8')===1,'additional regular is invited '+c.name);
 }
 result.pros={};result.celebrities={};
 const proBase=(await B.request('peek',{addr:0x58dd50,type:'u32'})).addr;
 for(let i=0;i<120;i++) {
  const pro=await pk(proBase+i*56,'str',32),celeb=i<100?await pk(0x55d738+i*37,'str',32):'';
  if(roster.slice(25,35).some(c=>c.name===pro))result.pros[pro]=i;
  if(roster.slice(35).some(c=>c.name===celeb))result.celebrities[celeb]=i;
 }
 check(Object.keys(result.pros).length===10,'all ten additional touring pros are registered after legacy load');
 for(const c of roster.slice(25,35))check(await pk(proBase+result.pros[c.name]*56+32,'u8')!==255,'additional touring pro is active '+c.name);
 check(Object.keys(result.celebrities).length===10,'all ten additional celebrity visitors are registered after legacy load');
 for(const c of roster.slice(35)) {
  const category=await pk(0x55d738+result.celebrities[c.name]*37+32,'u8');
  check(category===c.celebrity_type,'celebrity uses correct original body category '+c.name+' actual '+category+' expected '+c.celebrity_type);
  await B.request('call',{addr:0x462020,args:[156+result.celebrities[c.name]]});
  check(!!(await B.request('ping')).ok,'original special visitor palette dispatch remains live '+c.name);
 }
 // Original palette dispatch must bind new touring pros to their dedicated
 // records, leaving the original shared club-pro record byte-identical.
 const pro76=await pk(base+76*560,'bytes',560),fixtureSlot=140;
 const slotBefore=await pk(0x5794b8+fixtureSlot*256,'bytes',256);
 for(let i=25;i<35;i++) {
  const record=Buffer.alloc(256);record[0x18]=0x20;record[0xbb]=result.pros[roster[i].name];record.writeInt16LE(76,0xb6);
  await po(0x5794b8+fixtureSlot*256,'bytes',record.toString('hex'));await B.request('call',{addr:0x462020,args:[fixtureSlot]});
  check(await pk(0x57956e+fixtureSlot*256,'i16')===84+i,'touring pro binds its own profile '+roster[i].name);
 }
 check(await pk(base+76*560,'bytes',560)===pro76,'all new touring pros preserve the original club-pro record');
 await po(0x5794b8+fixtureSlot*256,'bytes',slotBefore);
 // All 135 actual in-engine expression publications, not a concept-sheet check.
 for(let i=0;i<45;i++) {
  if(process.env.ROSTER_MATRIX_IDS&&!process.env.ROSTER_MATRIX_IDS.split(',').map(Number).includes(i))continue;
  const profile=84+i;await open(profile);
  for(let expr=0;expr<3;expr++) {
   const mark=logs().length;const mood=await pk(0x579540+0x99*256,'u16');
   await po(0x579540+0x99*256,'u16',(mood&~0xc000)|[0x4000,0,0x8000][expr]);
   const pattern=new RegExp('portrait: profile '+profile+' head 8 male [01] expression '+expr+' .*replacement 1 character '+i+'(?:\\n|$)');
   check(await wait(()=>pattern.test(logs().slice(expr===0?0:mark))),'correct rendered portrait '+roster[i].name+' expression '+expr);
  }
  if([0,12,14,16,18,20,22,24,25,27,29,31,33,35,36,37,38,39,40,41,42,43,44].includes(i))await shot('profile-'+profile);
  await close();
 }
 // Real original arrival selection, with each sampled waiting record retired
 // between samples so the original 19-family waiting restriction stays intact.
 const found=new Set();let latest=-1;
 for(let tries=0;tries<800&&found.size<25;tries++) {
  const r=await B.request('call',{addr:0x421bc0,args:[1]});const slot=r.result??r.value;
  if(!Number.isInteger(slot)||slot<0||slot>=152)throw Error('unexpected createGolfer return '+JSON.stringify(r));
  const profile=await pk(0x57956e+slot*256,'i16');
  if(profile>=84&&profile<109){found.add(profile);latest=slot;const c=roster[profile-84];check(await pk(0x5795a8+slot*256,'bytes',10)==='00'.repeat(10),'arrival retains original visitor skill progression '+c.name);}
  await po(0x5794d9+slot*256,'u8',0);
 }
 check(found.size===25,'all 25 new regulars selected by original arrival function');
 result.arrivals=[...found];
 // Native recoloring, then a full actual save and reload of authored records.
 await open(96);const before=await pk(base+96*560+36,'u8');await click('look6');
 check(await wait(async()=>await pk(base+96*560+36,'u8')===(before+1)%10),'actual shirt click recolors a new portrait body');
 await shot('new-outfit');await close();
 await po(memberBase+84*44+2,'u8',3);
 await po(memberBase+84*44+42,'u16',4);
 const rosterMark=logs().length;await B.request('key',{name:'F9'});
 check(await wait(()=>logs().slice(rosterMark).includes('reports: open 10')),'actual membership roster opens with added members');
 await shot('membership-roster');await B.request('key',{name:'Escape'});
 check(await wait(async()=>!(await B.request('ping')).modal),'membership roster closes through input');
 check(/reports: closed 10 \([1-9]\d* texts\)/.test(logs().slice(rosterMark)),'membership roster actually draws text');
 const extraBefore=await pk(base+84*560,'bytes',45*560);
 await symbols.write(B,'paused_in_game',0);result.save=await ui.save('New Roster Verified Roundtrip');
 for(const suffix of ['', '.camera-tiles','.mods.toml'])if(fs.existsSync(result.save.saved+suffix))fs.copyFileSync(result.save.saved+suffix,path.join(out,'verified.sve'+suffix));
 const savedData=fs.readFileSync(result.save.saved),tag=savedData.length-(20+45*(560+44+1250)+20*56);
 check(savedData.toString('ascii',tag,tag+4)==='SGRP','actual saved file contains complete roster payload');
 const savedMembers=savedData.subarray(tag+20+45*560,tag+20+45*(560+44)).toString('hex');
 const savedQuotes=savedData.subarray(tag+20+45*(560+44),tag+20+45*(560+44+1250)).toString('hex');
 check(logs().includes('roster: saved SGRP 45 additional identities'),'actual save writes the versioned roster extension');
 await stop('roster-game');await launch();await load(result.save.saved);
 check(await pk(base+84*560,'bytes',45*560)===extraBefore,'all 45 full profiles survive actual save and reload');
 check(await pk(memberBase+84*44+2,'u8')===3,'additional regular membership progress survives reload');
 check(await pk(memberBase+84*44,'bytes',45*44)===savedMembers,'all45 membership records match actual saved payload');
 check(await pk(quoteBase+84*1250,'bytes',45*1250)===savedQuotes,'all45 quote tables and270 authored sayings survive reload');
 await open(96);await shot('after-reload');await close();await stop('reload-game');
 check(hashSource()===result.source_before,'shared source save remains byte-identical');
 result.status='PASS';
} catch(error){result.status='FAIL';result.error=String(error);console.error(error.stack);process.exitCode=1;}
finally {if(inst){fs.writeFileSync(path.join(out,'failure.log'),logs());result.stops.push(await instances.stop(inst.id));}
 fs.writeFileSync(path.join(out,'result.json'),JSON.stringify(result,null,2));}
console.log(result.status,result.checks.length+' checks');

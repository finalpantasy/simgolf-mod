// Actual pro-picker input and card/profile linkage, plus real native imports.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..'),out=path.join(root,process.env.ROSTER_FLOW==='imports'?'build/new-roster-imports':'build/new-roster-flows');fs.mkdirSync(out,{recursive:true});
const I=new Instances(root),symbols=new Symbols(path.join(root,'data/symbols.json'));
const result={checks:[],screens:[],stops:[],limitations:['Original modal calls open Pick A Pro and import files. Pro row choice, acceptance, on-course selection, Profile and clothing changes use real window input. Practice begins from controlled skill-ready flags.']};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));let inst,B,ui,base;
const check=(ok,label)=>{result.checks.push({ok,label});console.log((ok?'PASS ':'FAIL ')+label);if(!ok)throw Error(label);};
const wait=async(fn,ms=15000)=>{const end=Date.now()+ms;while(Date.now()<end){if(await fn())return true;await sleep(100);}return false;};
const pk=async(addr,type='u32',len=64)=>(await B.request('peek',{addr,type,len})).value;
const po=(addr,type,value)=>B.request('poke',{addr,type,value});
const call=async(addr,args=[])=> (await B.request('call',{addr,args})).result;
const logs=()=>I.tail(inst,2000000);
const lay=(prefix)=>{const line=logs().split('\n').filter(l=>l.includes(prefix)).pop();if(!line)return null;const r={};for(const m of line.matchAll(/ ([A-Za-z0-9+.=\-]+) (\d+),(\d+)/g))r[m[1]]=[+m[2],+m[3]];const s=/target (\d+)x(\d+)/.exec(line);r.target=[+s[1],+s[2]];return r;};
const click=async(prefix,name)=>{const r=lay(prefix);check(!!r?.[name],'actual '+name+' control exists');await B.request('wclick',{x:Math.round(r[name][0]*1920/r.target[0]),y:Math.round(r[name][1]*1080/r.target[1])});};
const shot=async(name)=>{const r=await I.screenshot(inst,path.join(out,name+'.png'),2,true);result.screens.push(r.path);};
const closeProfile=async()=>{await click('reports: layout kind 30 ','done');check(await wait(async()=>!(await B.request('ping')).modal),'profile editor finishes its actual close and writeback');};
const profile=async()=>Buffer.from(await pk(base,'bytes',560),'hex');
const name=r=>r.subarray(16,32).toString('latin1').split('\0')[0];
try {
 result.exe_sha256=crypto.createHash('sha256').update(fs.readFileSync(path.join(root,'build/native/golf.exe'))).digest('hex');
 inst=await I.launch({gameDir:path.join(root,'build/native_run/game'),mods:'[ui]\nfrontend=original\n',env:{SIMGOLF_FRONTEND_LOG:'1',SIMGOLF_DIALOGS_LOG:'1',SIMGOLF_DIALOGS:'frosted_mint',SIMGOLF_REPORTS_LOG:'1',SIMGOLF_GOLFERS_LOG:'1',SIMGOLF_PORTRAITS_LOG:'1',SIMGOLF_PORTRAITS_DIR:path.join(root,'art_local/portraits/new-roster-20261015'),SIMGOLF_PRO_SETUP:'original',SIMGOLF_SEED:'12345',SIMGOLF_DISPLAY:'display=windowed;window=1920x1080;fps=60'}});
 B=inst.bridge;ui=new UI(inst,symbols);await I.waitTitle(inst);await ui.load('F:/dev/simgolf/game/Saved Games/Showcase Resort.sve');
 base=(await B.request('peek',{addr:0x4d6088,type:'u32'})).addr;await symbols.write(B,'paused_in_game',1);
 if(process.env.ROSTER_FLOW!=='imports') {
 await B.request('mods_set',{key:'ui.frontend',value:'frosted_mint'});
 const oldFlags=await pk(0x59e7b8);await po(0x59e7b8,'u32',(oldFlags|0x4000000)>>>0);
 await B.request('call',{addr:0x43a8c0,args:[],async:1});
 check(await wait(()=>!!lay('frontend: layout screen 5 ')),'Pick A Pro actually opens');
 const files=[];for(let i=0;i<11;i++)files.push(await pk(0x80b130+i*100,'str',100));result.pro_files=files;
 const index=files.findIndex(n=>n==='Ada Fairway.pro');check(index>=0,'added Ada appears in the real Pick A Pro list');
 await click('frontend: layout screen 5 ','row'+index);
 check(await wait(()=>new RegExp('frontend: state pro rows \\d+ sel '+index+' skills 10 "Ada Fairway"').test(logs())),'pro selection publishes its actual skills preview');await shot('01-picked-ada');
 await click('frontend: layout screen 5 ','ok');
 check(await wait(async()=>name(await profile())==='Ada Fairway'),'actual picker accepts the additional pro');
 let r=await profile();check(r[42]===26&&(r[33]&128)!==0,'picked pro keeps unique identity and female appearance');
 check(r[34]>=20&&r[34]<72,'picked pro uses an allocated custom portrait index');
 await po(0x59e7b8,'u32',oldFlags>>>0);
 // The practice fixture is the same existing-course route as portrait_flow.
 for(let i=0;i<10;i++)await po(0x5a5a04+i,'u8',1);
 await po(0x4c2c9c,'u16',0x3ff);await symbols.write(B,'paused_in_game',0);
 const flags=await pk(0x59e7b8);await po(0x59e7b8,'u32',((flags&~0x2000)|0x4000)>>>0);
 let slot=-1;check(await wait(async()=>{slot=await pk(0x5a59f8,'i32');return slot>=0&&slot<152;},25000),'chosen new pro starts on the actual course');
 const x=await pk(0x5794b8+slot*256,'i32'),y=await pk(0x5794bc+slot*256,'i32');
 await po(0x4c2ba0,'i32',x>>10);await po(0x4c2ba4,'i32',y>>10);await sleep(1800);await symbols.write(B,'paused_in_game',1);
 const mood=await pk(0x579540+slot*256,'u16');await po(0x579540+slot*256,'u16',(mood&~0xc000)|0x4000);
 const cx=await pk(0x5794c0+slot*256,'i32'),cy=await pk(0x5794c4+slot*256,'i32');const frame=await ui.frame(),k=1920/frame.width;
 let selected=false;
 for(let attempt=0;attempt<4&&!selected;attempt++) {
  const px=await pk(0x5794c0+slot*256,'i32'),py=await pk(0x5794c4+slot*256,'i32');
  await B.request('wclick',{x:Math.round(px*k),y:Math.round(py*k)});
  selected=await wait(async()=>await pk(0x53df54,'i32')===slot+1,2000);
 }
 check(selected,'real course click selects that same new pro');
 check(await wait(()=>/portrait: card profile 0 .*replacement 1 character 25/.test(logs())),'compact card uses Ada\'s own portrait');await shot('02-ada-card');
 const line=logs().split('\n').filter(l=>l.includes('golfers: card at')).pop(),point=/profile (\d+),(\d+)/.exec(line||'');check(!!point,'selected card exposes the actual Profile button');
 await B.request('wclick',{x:+point[1],y:+point[2]});
 check(await wait(()=>/portrait: profile 0 .*replacement 1 character 25/.test(logs())),'card opens matching new pro profile');await shot('03-ada-profile');
 await closeProfile();
 }
 // Import the authored child using the real native reader and PCX allocator.
 const ptr=await call(0x4a504f,[128]);check(ptr>0x10000,'owned native filename buffer allocated');
 const importFile=async(file)=>{await po(ptr,'str',file);return call(0x437fa0,[ptr,0,0x99]);};
 const before=await pk(0x59b76c,'u32');check(await importFile('New Roster\\Pip Sparks.chr')===1,'authored child imports through native reader');
 let r=await profile();check(name(r)==='Pip Sparks'&&r[42]===25&&(r[44]&8)!==0,'import preserves child identity and child bit');
 check(r[34]===before&&await pk(0x59b76c,'u32')===before+1,'import allocates a fresh female head without replacing old indices');
 await B.request('call',{addr:0x4385d0,args:[0,0x98],async:1});check(await wait(()=>/portrait: profile 0 .*child 1 .*replacement 1 character 24/.test(logs())),'native imported child uses correct portrait and smaller body');await shot('04-imported-child');
 const pickerMark=logs().length;await B.request('wclick',{x:463,y:987});
 check(await wait(()=>logs().slice(pickerMark).includes('roster: character picker appended 45 entries')),'actual Load character control offers all 45 additions');
 // Exercise every page through actual native controls, then import the final
 // authored identity through the same picker rather than a direct reader call.
 const seen=new Set();let pageStart=pickerMark,lastRows;
 const menuRows=()=>{
  const tail=logs().slice(pageStart),current=tail.slice(Math.max(0,tail.lastIndexOf('roster: character page ')));
  const rows=[];for(const m of current.matchAll(/dialogs: item (\d+) at ([\d.]+),([\d.]+) size ([\d.]+)x([\d.]+) target ([\d.]+)x([\d.]+) \[(.*?)\]/g))rows[+m[1]]={x:+m[2]+ +m[4]/2,y:+m[3]+ +m[5]/2,w:+m[6],h:+m[7],label:m[8]};
  return rows;
 };
 const menuClick=async row=>B.request('wclick',{x:Math.round(row.x*1920/row.w),y:Math.round(row.y*1080/row.h)});
 for(let page=0;page<13;page++) {
  check(await wait(()=>{const rows=menuRows(),m=[...logs().slice(pageStart).matchAll(/roster: character page \d+ first \d+ rows (\d+) previous (-?\d+) next (-?\d+)/g)].at(-1);return m&&rows.length===+m[1]+(+m[2]>=0?1:0)+(+m[3]>=0?1:0)&&Array.from(rows).every(Boolean);}), 'character page '+page+' publishes actual controls');
  const rows=menuRows();lastRows=rows;for(const row of rows)seen.add(row.label);
  if(page===0)await shot('05-character-picker');
  const next=rows.find(r=>r.label==='Next page');if(!next)break;
  pageStart=logs().length;await menuClick(next);
  check(await wait(()=>logs().slice(pageStart).includes('roster: character page '+(page+1)+' ')), 'real Next page opens character page '+(page+1));
 }
 const cast=JSON.parse(fs.readFileSync(path.join(root,'data/roster/new-golfers.json'),'utf8')).characters;
 check(cast.every(c=>seen.has(c.name)),'all45 character names are reachable across actual picker pages');
 await shot('06-character-picker-last');
 if(process.env.ROSTER_FLOW!=='imports') {
  const previous=lastRows.find(r=>r.label==='Previous page');check(!!previous,'last character page offers Previous page');
  pageStart=logs().length;await menuClick(previous);
  check(await wait(()=>menuRows().some(r=>r?.label==='Next page')),'real Previous page returns to earlier characters');
  const next=menuRows().find(r=>r?.label==='Next page');pageStart=logs().length;await menuClick(next);
  check(await wait(()=>menuRows().some(r=>r?.label===cast.at(-1).name)),'real Next page returns to final character');lastRows=menuRows();
 }
 const finalRow=lastRows.find(r=>r.label===cast.at(-1).name);check(!!finalRow,'final added celebrity has a visible selectable row');
 await menuClick(finalRow);
 check(await wait(async()=>{const p=await profile();return name(p)===cast.at(-1).name&&p[42]===45;}),'actual last picker row imports its matching new character');
 await shot('07-picker-imported-final');await closeProfile();
 const counter=await pk(0x59b76c),record=await pk(base,'bytes',560);await po(0x59b76c,'u32',72);
 check(await importFile('New Roster\\Pip Sparks.chr')===0,'full custom-head bank rejects another authored import');
 const afterRecord=await pk(base,'bytes',560),afterCounter=await pk(0x59b76c);
 result.full_bank={before:record,after:afterRecord,counter:afterCounter,differences:[]};
 const rb=Buffer.from(record,'hex'),ra=Buffer.from(afterRecord,'hex');for(let j=0;j<560;j++)if(rb[j]!==ra[j])result.full_bank.differences.push([j,rb[j],ra[j]]);
 check(afterRecord===record&&afterCounter===72,'full-bank refusal preserves current profile and existing indices');await po(0x59b76c,'u32',counter);
 // Existing custom portraits retain their source fallback rather than a new ID.
 const theme=await pk(0x567328,'str',100),folder=path.join(root,'build/native_run/game/Themes',theme);
 const old=fs.readdirSync(folder).find(n=>n.toLowerCase().endsWith('.chr'));check(!!old,'existing theme has a stock custom character fixture');
 const bytes=fs.readFileSync(path.join(folder,old));check(await importFile(old)===1,'existing character still imports');r=await profile();
 check(name(r)===bytes.subarray(16,32).toString('latin1').split('\0')[0]&&r[41]!==0x52,'existing imported identity is preserved without a new roster marker');
 if(bytes[34]>=20)check(r[34]>=20&&r[34]<72,'existing custom portrait keeps its allocated index');
 const oldCustom=path.join(root,'build/native_run/game/Themes/Firaxis/Kelley.chr');
 const customDest=path.join(folder,'New Roster/Existing Import Fixture.chr');fs.mkdirSync(path.dirname(customDest),{recursive:true});fs.copyFileSync(oldCustom,customDest);
 const oldCustomData=fs.readFileSync(oldCustom),male=!(oldCustomData[33]&128),priorCustom=await pk(0x59b76c+(male?4:0));
 check(await importFile('New Roster\\Existing Import Fixture.chr')===1,'pre-existing custom PCX portrait imports through original reader');r=await profile();
 check(r[34]===priorCustom&&r[41]!==0x52&&name(r)===oldCustomData.subarray(16,32).toString('latin1').split('\0')[0],'pre-existing custom portrait identity and fresh index are preserved');
 await call(0x4a4ffc,[ptr]);
 result.status='PASS';
} catch(error){result.status='FAIL';result.error=String(error);console.error(error.stack);process.exitCode=1;}
finally {if(inst){fs.writeFileSync(path.join(out,'game.log'),logs());result.stops.push(await I.stop(inst.id));}
 fs.writeFileSync(path.join(out,'result.json'),JSON.stringify(result,null,2));}
console.log(result.status,result.checks.length+' checks',JSON.stringify(result.stops));

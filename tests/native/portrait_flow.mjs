// Appearance linkage through a real pro, native card/profile, save and reload.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Instances } from '../../tools/mcp/simgolf/lib/instances.js';
import { Symbols } from '../../tools/mcp/simgolf/lib/symbols.js';
import { UI } from '../../tools/mcp/simgolf/lib/ui.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..'),out=path.join(root,process.env.PORTRAIT_OUT||'build/portrait-flow-v3');
fs.mkdirSync(out,{recursive:true});
const instances=new Instances(root),symbols=new Symbols(path.join(root,'data/symbols.json'));
const family=!!process.env.PORTRAIT_PACK;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),result={checks:[],screens:[],stops:[],limitations:['Practice starts from a controlled existing-course fixture; this does not test its HUD button.']};
let inst,B,ui;
const check=(ok,label)=>{result.checks.push({ok,label});console.log((ok?'PASS ':'FAIL ')+label);if(!ok)throw Error(label);};
const wait=async(fn,ms=8000)=>{const end=Date.now()+ms;while(Date.now()<end){if(await fn())return true;await pause(100);}return false;};
const pk=async(addr,type='u32',extra={})=>(await B.request('peek',{addr,type,...extra})).value;
const po=(addr,type,value)=>B.request('poke',{addr,type,value});
const logs=()=>instances.tail(inst,100000);
const layout=(kind=30)=>{const line=logs().split('\n').filter(s=>s.includes('reports: layout kind '+kind+' ')).pop();if(!line)return null;const c={};for(const m of line.matchAll(/ ([A-Za-z0-9+.=\-]+) (\d+),(\d+)/g))c[m[1]]=[+m[2],+m[3]];const t=/target (\d+)x(\d+)/.exec(line);c.target=[+t[1],+t[2]];return c;};
const click=async(name,kind=30)=>{const c=layout(kind);check(!!c?.[name],'native '+kind+'/'+name+' exists');await B.request('wclick',{x:Math.round(c[name][0]*1920/c.target[0]),y:Math.round(c[name][1]*1080/c.target[1])});};
const shot=async(name)=>{const s=await instances.screenshot(inst,path.join(out,name+'.png'),2,true);result.screens.push(s.path);};
const appearance=async()=>{const r=Buffer.from(await pk(0x4d6088,'bytes',{len:48}),'hex');return {gender:r[33]>>7,head:r[34],body:(r[35]>>4)&3,shirt:r[36],pants:r[37],skin:r[39],hair:r[40],child:!!(r[44]&8)};};
const launch=async(start='original')=>{
 inst=await instances.launch({gameDir:path.join(root,'build/native_run/game'),mods:'[ui]\nfrontend=original\n',env:{
  SIMGOLF_DIALOGS:'frosted_mint',SIMGOLF_REPORTS_LOG:'1',SIMGOLF_GOLFERS_LOG:'1',SIMGOLF_PORTRAITS_LOG:'1',
  SIMGOLF_ART_DEFAULT:'hd',SIMGOLF_PRO_SETUP:start,SIMGOLF_SEED:'12345',
  SIMGOLF_PORTRAITS_DIR:path.resolve(root,process.env.PORTRAIT_PACK||'art_local/portraits/sample-20261015'),
  SIMGOLF_DISPLAY:process.env.PORTRAIT_DISPLAY||'display=windowed;window=1920x1080;fps=60'}});
 B=inst.bridge;ui=new UI(inst,symbols);await instances.waitTitle(inst);
};
const stop=async(name)=>{if(!inst)return;fs.writeFileSync(path.join(out,name+'.log'),logs());const s=await instances.stop(inst.id);result.stops.push(s);check(s.exit===0,name+' owned exit0');inst=null;};
try{
 result.exe_sha256=crypto.createHash('sha256').update(fs.readFileSync(path.join(root,'build/native/golf.exe'))).digest('hex');
 const source='F:/dev/simgolf/game/Saved Games/Showcase Resort.sve',sha=()=>crypto.createHash('sha256').update(fs.readFileSync(source)).digest('hex');
 result.master_before=sha();await launch();await ui.load(source);
 await B.request('call',{addr:0x4385d0,args:[0,0x98],async:1});
 check(await wait(()=>!!layout()),'pro profile opens');
 for(let i=0;i<2;i++){const old=(await appearance()).shirt;await click('look6');check(await wait(async()=>(await appearance()).shirt===(old+1)%10),'shirt changes by actual input');}
 await pause(250);result.selected=await appearance();await shot('01-pro-selected-outfit');
 await click('done');await pause(600);
 // Ready skills and practice flags are fixture preparation, unchanged game rules.
 for(let i=0;i<10;i++)await po(0x5a5a04+i,'u8',1);
 await po(0x4c2c9c,'u16',0x3ff);
 const flags=await pk(0x59e7b8);await po(0x59e7b8,'u32',((flags&~0x2000)|0x4000)>>>0);
 let slot=-1;
 check(await wait(async()=>{slot=await pk(0x5a59f8,'i32');return slot>=0&&slot<156;},20000),'real pro starts on the existing course');
 result.pro_slot=slot;await pause(2500);
 const x=await pk(0x5794b8+slot*256,'i32'),y=await pk(0x5794bc+slot*256,'i32');
 await po(0x4c2ba0,'i32',x>>10);await po(0x4c2ba4,'i32',y>>10);await pause(1500);
 await symbols.write(B,'paused_in_game',1);await pause(300);
 check(JSON.stringify(await appearance())===JSON.stringify(result.selected),'on-course pro retains selected appearance');
 await shot('02-same-pro-on-course');
 // Controlled expression0 for the one-expression art sample.
 const mood=await pk(0x579540+slot*256,'u16');await po(0x579540+slot*256,'u16',(mood&~0xc000)|0x4000);
 // Select via real window input from the game's own logged sprite position.
 const tag=logs().split('\n').filter(l=>l.includes('tag slot '+slot+' ')).pop();
 const m=tag&&/at (-?\d+),(-?\d+)/.exec(tag);
 // The debug log prints only its first40 tags; use the actual click-test fields.
 const cx=await pk(0x5794c0+slot*256,'i32'),cy=await pk(0x5794c4+slot*256,'i32');
 check(cx>=0&&cy>=0,'actual pro click-test position exists');
 const frame=await ui.frame(),k=1920/frame.width;
 result.click={tag,canvas:[frame.width,frame.height],source:[cx,cy],point:[Math.round(cx*k),Math.round(cy*k)]};
 console.log('pro actual click '+JSON.stringify(result.click));
 await B.request('wclick',{x:Math.round(cx*k),y:Math.round(cy*k)});
 const selected=await wait(async()=>(await pk(0x53df54,'i32'))===slot+1);
 check(selected,'clicking the on-course pro selects that same golfer');
 check(await wait(()=>/portrait: card profile 0 head 8 expression 0 .*replacement 1/.test(logs())),'compact card uses fitted head for same profile');
 await shot('03-same-pro-card');
 for(const expr of [1,2,0]){
  const mark=logs().length,flags=await pk(0x579540+slot*256,'u16');
  await po(0x579540+slot*256,'u16',(flags&~0xc000)|[0x4000,0,0x8000][expr]);
  check(await wait(()=>new RegExp('portrait: card profile 0 head 8 expression '+expr+' .*replacement '+(family||expr===0?1:0)).test(logs().slice(mark))),'card expression '+expr+' invalidates immediately');
  await shot('03-card-expression-'+expr);
 }
 const cl=logs().split('\n').filter(l=>l.includes('golfers: card at')).pop();
 const cm=cl&&/profile (\d+),(\d+)/.exec(cl);
 check(!!cm,'native card Profile control exists');
 const target=layout().target;
 await B.request('wclick',{x:Math.round(+cm[1]*1920/target[0]),y:Math.round(+cm[2]*1080/target[1])});
 check(await wait(()=>/reports: open 30/.test(logs().slice(logs().lastIndexOf('golfers: card at')))),'card Profile opens');
 await pause(350);check(JSON.stringify(await appearance())===JSON.stringify(result.selected),'profile matches selected course golfer');
 await shot('04-same-pro-profile');await click('done');await pause(600);
 await symbols.write(B,'paused_in_game',0);
 result.saved=await ui.save('Portrait Lab Roundtrip');
 result.saved_appearance=await appearance();await shot('05-after-save');
 await stop('first-game');
 await launch();await ui.load(result.saved.saved);
 check(JSON.stringify(await appearance())===JSON.stringify(result.saved_appearance),'appearance survives real save and reload');
 await shot('06-after-reload');await stop('reloaded-game');
 check(sha()===result.master_before,'source master unchanged');
 // A genuine new-career creation route, without calling the profile function.
 await launch('start');await ui.click(560,110);await pause(5000);await ui.click(390,352);await pause(5000);
 const pins=await ui.yellowPins();check(pins.length>0,'new career has affordable site');
 await ui.click(pins[0][0]-137,pins[0][1]+8);
 check(await wait(()=>/hud: pro create/.test(logs())&&!!layout(),25000),'new career naturally opens pro creator');
 check(await wait(()=>new RegExp('portrait: profile 0 head 8 male 1 expression 1 .*replacement '+(family?1:0)).test(logs())),family?'creator uses completed expression variant':'creator retains source for missing expression variant');
 // The optional sample covers expression0 only. This controlled preview does
 // not claim that the other two expressions have replacement art.
 const creatorMood=await pk(0x579540+0x99*256,'u16');
 await po(0x579540+0x99*256,'u16',(creatorMood&~0xc000)|0x4000);
 check(await wait(()=>/portrait: profile 0 head 8 male 1 expression 0 .*replacement 1/.test(logs())),'creator uses fitted head in controlled expression0 preview');
 await shot('07-new-pro-creator');
 for(const expr of [1,2,0]){
  const mark=logs().length,flags=await pk(0x579540+0x99*256,'u16');
  await po(0x579540+0x99*256,'u16',(flags&~0xc000)|[0x4000,0,0x8000][expr]);
  check(await wait(()=>new RegExp('portrait: profile 0 head 8 male 1 expression '+expr+' .*replacement '+(family||expr===0?1:0)).test(logs().slice(mark))),'profile expression '+expr+' invalidates immediately');
  await shot('07-creator-expression-'+expr);
 }
 await click('look6');await pause(600);await shot('08-creator-matching-shirt');
 await click('done');
 check(await wait(()=>!!layout(33),20000),'Next opens real skill allocation');
 for(let i=0;i<10;i++){const old=await pk(0x5a5a04+i,'u8');await click('sk'+i+'+',33);check(await wait(async()=>(await pk(0x5a5a04+i,'u8'))===old+1),'skill input '+i+' still works');}
 await click('done',33);check(await wait(()=>/hud: pro done/.test(logs()),15000),'pro creation completes');
 await shot('09-creator-finished');await stop('creator-game');result.status='PASS';
}catch(e){result.status='FAIL';result.error=String(e);console.log(e.stack);}
finally{if(inst){fs.writeFileSync(path.join(out,'failure.log'),logs());result.stops.push(await instances.stop(inst.id));}
 fs.writeFileSync(path.join(out,'result.json'),JSON.stringify(result,null,2));}
console.log(result.status,result.checks.length+' checks',JSON.stringify(result.stops));
process.exitCode=result.status==='PASS'&&result.stops.every(s=>s.exit===0)?0:1;


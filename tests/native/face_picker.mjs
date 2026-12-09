// Face picker: actual appearance controls, catalog, preview/cancel, confirmation,
// original/imported faces and persistence. Only initial profile opening is setup.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const out=path.resolve(root,process.env.FACE_OUT||'build/face-picker-1080');fs.mkdirSync(out,{recursive:true});
const roster=JSON.parse(fs.readFileSync(path.join(root,'data/roster/new-golfers.json'),'utf8')).characters;
const executable=path.resolve(root,process.env.FACE_EXE||'build/native/golf.exe');
const display=process.env.FACE_DISPLAY||'display=windowed;window=1920x1080;fps=60',size=/window=(\d+)x(\d+)/.exec(display);
const win=[+size[1],+size[2]],I=new Instances(root),symbols=new Symbols(path.join(root,'data/symbols.json'));
const result={checks:[],screens:[],stops:[],display,limitations:['Initial profile opening, legacy custom fixture import and test save are controlled setup. Face button, catalog filters, paging, preview, cancel and confirmation use actual native input.']};
const ownedStop=async target=>{try{await target.bridge.request('quit',{code:0},3000);}catch{}const until=Date.now()+25000;while(target.exited===null&&Date.now()<until)await new Promise(r=>setTimeout(r,100));return I.stop(target.id);};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));let inst,B,ui,base,profile=84,faceMark=0,layoutMark=0;
const check=(ok,label)=>{result.checks.push({ok:!!ok,label});console.log((ok?'PASS ':'FAIL ')+label);if(!ok)throw Error(label);};
const wait=async(fn,ms=15000)=>{const until=Date.now()+ms;while(Date.now()<until){if(await fn())return true;await sleep(100);}return false;};
const pk=async(addr,type='u32',len=64)=>(await B.request('peek',{addr,type,len})).value;
const po=(addr,type,value)=>B.request('poke',{addr,type,value});
const logs=()=>I.tail(inst,3000000);
const call=async(addr,args=[])=>(await B.request('call',{addr,args})).result;
const data=async()=>Buffer.from(await pk(base+profile*560,'bytes',560),'hex');
const marker=p=>p[41]===0x53?((p[42]|p[43]<<8)&63)-1:p[41]===0x52&&p[43]===0x4e?p[42]-1:-1;
const identity=p=>p[41]===0x53?((p[42]|p[43]<<8)>>6)-1:marker(p);
const assertOnlyAppearance=(before,after,label)=>{const allowed=new Set([34,39,40,41,42,43,44]);check(before.every((v,i)=>allowed.has(i)||after[i]===v),label);};
const shot=async name=>{const r=await I.screenshot(inst,path.join(out,name+'.png'),2,true);result.screens.push(r.path);};
const parse=line=>{if(!line)return null;const r={};for(const m of line.matchAll(/ ([a-z]+\d*) (\d+),(\d+)/g))r[m[1]]=[+m[2],+m[3]];const t=/target (\d+)x(\d+)/.exec(line);r.target=t?[+t[1],+t[2]]:win;const st=/page (\d+) filter (\d+) selected (-?\d+)/.exec(line);if(st){r.page=+st[1];r.filter=+st[2];r.selected=+st[3];}return r;};
const profileLayout=()=>parse(logs().split('\n').filter(l=>l.includes('reports: layout kind 30 ')).pop());
const layout=()=>parse(logs().slice(Math.max(faceMark,layoutMark)).split('\n').filter(l=>l.includes('faces: layout target ')).pop());
const clickPoint=async(p,target)=>B.request('wclick',{x:Math.round(p[0]*win[0]/target[0]),y:Math.round(p[1]*win[1]/target[1])});
const control=async name=>{const l=layout();check(!!l?.[name],'actual face '+name+' control exists');await clickPoint(l[name],l.target);};
const profileControl=async name=>{const l=profileLayout();check(!!l?.[name],'actual profile '+name+' control exists');await clickPoint(l[name],l.target);};
const openProfile=async id=>{profile=id;const mark=logs().length;await B.request('call',{addr:0x4385d0,args:[id,0x98],async:1});check(await wait(()=>logs().slice(mark).includes('portrait: profile '+id+' ')),'profile '+id+' renders');};
const closeProfile=async()=>{await profileControl('done');check(await wait(async()=>!(await B.request('ping')).modal),'profile closes through native Done');};
const openFaces=async()=>{faceMark=layoutMark=logs().length;await profileControl('look0');check(await wait(()=>!!layout()),'normal Face button opens Frosted Mint face browser');};
const filter=async n=>{if(layout()?.filter===n)return;const l=layout();layoutMark=logs().length;await clickPoint(l['filter'+n],l.target);check(await wait(()=>layout()?.filter===n),'actual face filter '+n+' opens');};
const page=async next=>{const l=layout(),target=l.page+(next?1:-1);layoutMark=logs().length;await clickPoint(l[next?'next':'prev'],l.target);check(await wait(()=>layout()?.page===target),'actual face page '+target+' opens');};
const tiles=()=>{const tail=logs().slice(Math.max(faceMark,layoutMark));const entries=new Map();for(const m of tail.matchAll(/faces: tile code (\d+) at (\d+),(\d+) ready (\d) target (\d+)x(\d+) \[(.*?)\]/g))entries.set(+m[1],{code:+m[1],point:[+m[2],+m[3]],ready:+m[4],target:[+m[5],+m[6]],name:m[7]});return entries;};
const choose=async code=>{if(code>=1000 && layout()?.filter===1){const gender=profile===85?'M':'F',ids=roster.map((c,i)=>({c,i})).filter(x=>x.c.gender===gender).map(x=>x.i),desired=Math.floor(ids.indexOf(code-1000)/12);while(layout().page<desired)await page(true);while(layout().page>desired)await page(false);}check(await wait(()=>tiles().get(code)?.ready),'face '+code+' is displayed with its image');const t=tiles().get(code);layoutMark=logs().length;await clickPoint(t.point,t.target);check(await wait(()=>layout()?.selected===code),'real tile click previews face '+code);};
const accept=async code=>{const mark=logs().length;await control('apply');check(await wait(()=>logs().slice(mark).includes('faces: applied profile '+profile+' ')),'Use face commits through the normal appearance control');check(await wait(()=>logs().slice(mark).includes('portrait: profile '+profile+' ')||code<1000),'updated profile publishes its actual portrait');};
try {
 result.exe_sha256=crypto.createHash('sha256').update(fs.readFileSync(executable)).digest('hex');
 const launch=async()=>{inst=await I.launch({exe:executable,gameDir:path.join(root,'build/native_run/game'),mods:process.env.FACE_MODS||'[ui]\nfrontend=original\n',env:{SIMGOLF_DIALOGS:'frosted_mint',SIMGOLF_REPORTS_LOG:'1',SIMGOLF_PORTRAITS_LOG:'1',SIMGOLF_DIALOGS_LOG:'1',SIMGOLF_PRO_SETUP:'original',...(process.env.FACE_PACKAGE_ART==='1'?{}:{SIMGOLF_PORTRAITS_DIR:path.join(root,'art_local/portraits/new-roster-20261015')}),SIMGOLF_SEED:'12345',SIMGOLF_DISPLAY:display}});B=inst.bridge;ui=new UI(inst,symbols);await I.waitTitle(inst);};await launch();
 await ui.load('F:/dev/simgolf/game/Saved Games/Showcase Resort.sve');base=(await B.request('peek',{addr:0x4d6088,type:'u32'})).addr;await symbols.write(B,'paused_in_game',1);
 // Give the browser a genuine pre-existing custom portrait, in a private theme.
 const theme=await pk(0x567328,'str',100),folder=path.join(root,'build/native_run/game/Themes',theme,'New Roster');
 const fixture=fs.readFileSync(path.join(root,'build/native_run/game/Themes/Firaxis/Kelley.chr')),dest=path.join(folder,'Face Browser Existing.chr');
 check(!fs.existsSync(dest)||fs.readFileSync(dest).equals(fixture),'private existing-face fixture is owned or identical');fs.writeFileSync(dest,fixture);
 const ptr=await call(0x4a504f,[128]),oldCount=await pk(0x59b76c);await po(ptr,'str','New Roster\\Face Browser Existing.chr');check(await call(0x437fa0,[ptr,0,0x99])===1,'original custom PCX fixture imports');await call(0x4a4ffc,[ptr]);
 check(await pk(0x59b76c)===oldCount+1,'original import allocates its own bank slot');
 const counters=await pk(0x59b76c,'bytes',8);
 await openProfile(84);await openFaces();check(!tiles().has(19),'reserved authoring stencil is hidden from normal face choices');await shot('01-all-faces');
 const initial=await data();await filter(1);await choose(1025);check((await data()).equals(initial),'previewing another face leaves the full profile unchanged');await shot('02-preview-ada');
 await control('cancel');check(await wait(()=>logs().includes('faces: cancelled profile 84')),'Cancel closes the face browser');check((await data()).equals(initial),'Cancel preserves every profile byte');
 const seen=new Map();
 for(const [id,gender] of [[84,'F'],[85,'M']]) {
  if(profile!==id){await closeProfile();await openProfile(id);}
  await openFaces();await filter(1);
  const list=roster.map((c,i)=>({c,code:1000+i})).filter(x=>x.c.gender===gender);
  for(let p=0;p<Math.ceil(list.length/12);p++) {
   if(p)await page(true);
   const expected=list.slice(p*12,p*12+12);
   check(await wait(()=>expected.every(x=>tiles().get(x.code)?.ready)),'every '+gender+' face on page '+p+' has an actual image');
   for(const x of expected){const tile=tiles().get(x.code);check(tile.name===x.c.name,'normal browser contains '+x.c.name);seen.set(x.code,tile.name);}
   await shot('catalog-'+gender+'-'+p);
  }
  if(list.length>12){await page(false);await page(true);}
  const wanted=list.at(-1).code,before=await data();await choose(wanted);await accept(wanted);
  const after=await data();check(marker(after)===wanted-1000,'selected '+gender+' face keeps its stable portrait ID');check(identity(after)===identity(before),'face choice preserves '+gender+' gameplay identity');assertOnlyAppearance(before,after,'face choice preserves '+gender+' name, biography, traits, outfit and progress');
  await shot('applied-'+gender);
 }
 check(seen.size===45,'all45 authored faces are present in the normal browser');result.catalog=[...seen.entries()];
 await closeProfile();await openProfile(84);await openFaces();await filter(2);
 while(layout().page<Math.floor(oldCount/12))await page(true);
 await choose(oldCount);await accept(oldCount);let p=await data();check(p[34]===oldCount&&marker(p)===-1,'existing imported PCX face remains selectable and clears the painted-face binding');await shot('imported-face-profile');
 await openFaces();await filter(2);await choose(0);await accept(0);p=await data();check(p[34]===0&&marker(p)===-1,'original stock face remains selectable and restores its own portrait');await shot('original-face-profile');
 // The approved painted replacement for stock head8 must also be the face
 // pictured in the browser, rather than previewing the old pixel face.
 await openFaces();await filter(2);await choose(8);
 check(logs().slice(faceMark).includes('faces: original painted head 8 male 0'),'approved original face replacement is used by the browser');
 await accept(8);check((await data())[34]===8&&marker(await data())===-1,'approved original face remains a stock choice');await shot('approved-original-face');
 // Keyboard cancel and confirmation retain the same transactional semantics.
 await openFaces();await filter(1);const beforeKey=await data();await choose(1025);await B.request('key',{name:'Escape'});check(await wait(()=>!((logs().slice(faceMark).split('faces: cancelled profile').length-1)===0)),'Escape cancels a preview');check((await data()).equals(beforeKey),'Escape preserves the original face and full profile');
 await openFaces();await filter(1);await choose(1025);await B.request('key',{name:'Return'});check(await wait(async()=>marker(await data())===25),'Enter accepts a previewed face');
 const changed=await data();await closeProfile();check(await pk(0x59b76c,'bytes',8)===counters,'choosing added, original and imported faces consumes no custom head slots');
 await symbols.write(B,'paused_in_game',0);const saved=await ui.save('Face Browser Verified');result.save=saved;
 for(const suffix of ['', '.camera-tiles','.mods.toml'])if(fs.existsSync(saved.saved+suffix))fs.copyFileSync(saved.saved+suffix,path.join(out,'verified.sve'+suffix));
 fs.writeFileSync(path.join(out,'before-reload.log'),logs());const firstStop=await ownedStop(inst);result.stops.push(firstStop);inst=null;check(firstStop.exit===0,'first owned game exits0 before fresh-process reload');await launch();await ui.load(saved.saved);base=(await B.request('peek',{addr:0x4d6088,type:'u32'})).addr;await symbols.write(B,'paused_in_game',1);
 const restored=await data();check(marker(restored)===25,'chosen face survives actual save and reload');check(identity(restored)===0,'Mabel keeps her own gameplay identity after choosing Ada face');assertOnlyAppearance(changed,restored,'reload preserves the edited golfer identity');await openProfile(84);await shot('after-reload');await closeProfile();
 let found=false;
 for(let n=0;n<1200 && !found;n++) {
  const slot=await call(0x421bc0,[1]);if(slot<0 || slot>=152)throw Error('invalid original arrival slot '+slot);
  const who=await pk(0x57956e+slot*256,'i16');
  if(who===84){check(await pk(0x5795a8+slot*256,'bytes',10)===Buffer.from(roster[0].skills).toString('hex'),'visitor with changed face arrives with her original authored skills');found=true;}
  await po(0x5794d9+slot*256,'u8',0);
 }
 check(found,'original arrival function exercises the golfer with a changed face');
 // Dedicated touring profiles must retain a face choice when their live palette
 // binds them from the original shared pro slot.
 await openProfile(109);await openFaces();await filter(1);await choose(1000);await accept(1000);const proFace=await data();await closeProfile();
 const proBase=(await B.request('peek',{addr:0x58dd50,type:'u32'})).addr;let proIndex=-1;
 for(let n=0;n<120;n++)if(await pk(proBase+n*56,'str',32)==='Ada Fairway'){proIndex=n;break;}
 check(proIndex>=0,'touring identity exists for appearance preservation test');
 const slot=140,old=await pk(0x5794b8+slot*256,'bytes',256),proFixture=Buffer.alloc(256);proFixture[0x18]=0x20;proFixture[0xbb]=proIndex;proFixture.writeInt16LE(76,0xb6);
 await po(0x5794b8+slot*256,'bytes',proFixture.toString('hex'));await call(0x462020,[slot]);
 check(await pk(0x57956e+slot*256,'i16')===109,'touring pro still binds to her dedicated identity');
 const bound=await data();check(marker(bound)===0&&identity(bound)===25,'live touring binding preserves chosen face and original gameplay identity');assertOnlyAppearance(proFace,bound,'touring palette does not reset identity or biography');await po(0x5794b8+slot*256,'bytes',old);

 result.status='PASS';
} catch(error){result.status='FAIL';result.error=String(error);console.error(error.stack);process.exitCode=1;}
finally {if(inst){fs.writeFileSync(path.join(out,'game.log'),logs());const stopped=await ownedStop(inst);result.stops.push(stopped);if(stopped.exit!==0){result.status='FAIL';process.exitCode=1;}}
 fs.writeFileSync(path.join(out,'result.json'),JSON.stringify(result,null,2));}
console.log(result.status,result.checks.length+' checks',JSON.stringify(result.stops));

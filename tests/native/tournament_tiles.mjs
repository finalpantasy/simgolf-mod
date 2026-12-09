// Actual game placement/removal routines, byte comparisons, and save reload.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
import {visibleWindows} from '../../tools/mcp/simgolf/lib/visible.js';
const root=path.resolve(import.meta.dirname,'../..');
const out=path.join(root,'evidence/task-117');fs.mkdirSync(out,{recursive:true});
execFileSync('powershell.exe',['-NoProfile','-Command',`(Get-Process -Id ${process.pid}).PriorityClass='BelowNormal'`],{windowsHide:true});
const instances=new Instances(root);let inst;let checks=0;const messages=[];
const say=s=>{console.log(s);messages.push(s);};
const check=(v,s)=>{checks++;say(`${v?'PASS':'FAIL'}: ${s}`);if(!v)throw Error(s);};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const timer=setTimeout(async()=>{say('FAIL: 540-second watchdog');await instances.stopAll();process.exit(1);},540000);
try {
 inst=await instances.launch({env:{SIMGOLF_FRONTEND:'original',SIMGOLF_SEED:'12345'}});
 const B=inst.bridge;const symbols=new Symbols(path.join(root,'data/symbols.json'));const ui=new UI(inst,symbols);
 check(visibleWindows([inst.pid]).length===0,'hidden game');
 check(execFileSync('powershell.exe',['-NoProfile','-Command',`(Get-Process -Id ${inst.pid}).PriorityClass.ToString()`],{encoding:'utf8',windowsHide:true}).trim()==='BelowNormal','BelowNormal game');
 await instances.waitTitle(inst);await ui.newGame('sandbox');await B.request('pause');
 const peek=(addr,type='i32',extra={})=>B.request('peek',{addr,type,...extra}).then(r=>r.value);
 const poke=(addr,type,value)=>B.request('poke',{addr,type,value});
 const call=(addr,args=[])=>B.request('call',{addr,args},120000).then(r=>r.result);
 const grid=await B.request('grid');
 fs.writeFileSync(path.join(out,'grid.json'),JSON.stringify(grid,null,2));
 const fields=[[0x5722e8,1,0],[0x53bbac,1,0],[0x56988c,1,0],[0x53caf0,2,0],[0x5a4998,1,1]];
 const W=grid.map_w||grid.w||50,H=grid.map_h||grid.h||50;
 const snapshot=async()=>Object.fromEntries(await Promise.all(fields.map(async([a,sz,c])=>[a.toString(16),await peek(a,'bytes',{len:(W+c)*(H+c)*sz})])));
 const compare=(a,b,label)=>{fs.writeFileSync(path.join(out,label.replaceAll('/','-').replaceAll(' ','-')+'.json'),JSON.stringify({before:a,after:b}));for(const [k,v]of Object.entries(a)){if(v!==b[k]){const x=Buffer.from(v,'hex'),y=Buffer.from(b[k],'hex');say('DIFF '+k+' '+Array.from(x.entries()).filter(([i,n])=>n!==y[i]).slice(0,40).map(([i,n])=>`${i}:${n}->${y[i]}`).join(' '));}check(v===b[k],`${label}: full ${k} array byte-identical`);}};
 const placed=[];
 // The fixture includes fairway and a flower-bed decoration with nonzero flags.
 for(const [x,y,kind,terrain,deco,fl]of [[10,10,17,2,7,0x200],[25,25,18,4,13,0x120]]){
  const i=x*50+y;await poke(0x5722e8+i,'u8',terrain);await poke(0x53bbac+i,'u8',deco);await poke(0x53caf0+2*i,'u16',fl);
 }
 const before=await snapshot();
 for(const [x,y,kind]of [[10,10,17],[25,25,18]]){
  const slot=await call(0x40e000,[x,y,kind,0]);placed.push(slot);
  check(await peek(0x58bcb8+slot*16,'i16')===kind,`camera type ${kind} allocated slot ${slot}`);
 }
 check(JSON.stringify(before)!==JSON.stringify(await snapshot()),'camera placement really changes tiles');
 await poke(0x838eac,'str','Camera Tiles');check(await call(0x40b4a0,[0x838eac])===0,'game serializer save succeeds');
 const save=path.join(ui.savesDir(),'Camera Tiles.sve'),side=save+'.camera-tiles';
 check(fs.existsSync(side),'mid-tournament save has a camera sidecar');
 const sidebytes=fs.readFileSync(side);check(sidebytes.readUInt32LE(16)>0,'sidecar stores camera cells');
 fs.writeFileSync(path.join(out,'identity.json'),JSON.stringify({exeSha256:crypto.createHash('sha256').update(fs.readFileSync(path.join(root,'build/native/golf.exe'))).digest('hex'),scenario:'native camera placement and removal functions on decorated course fixture',sidecarBytes:sidebytes.length},null,2));
 for(const slot of placed)await call(0x40e400,[slot]);compare(before,await snapshot(),'direct cleanup');
 // A metadata-only load must not replace live snapshots.
 await poke(0x838eac,'str','Camera Tiles.sve');await call(0x40b9b0,[0x838eac,0,1,0]);
 await poke(0x838eac,'str','Camera Tiles.sve');await call(0x40b9b0,[0x838eac,0,0,0]);
 await B.request('pause');
 check(fs.readFileSync(inst.log,'utf8').includes('camera-tiles: loaded'),'full load restored snapshots');
 for(const slot of placed)await call(0x40e400,[slot]);compare(before,await snapshot(),'save/load cleanup');
 for(const [name,mutate]of [
  ['version',b=>{b.writeUInt32LE(99,4);return b;}],
  ['oversized count',b=>{b.writeUInt32LE(99999,16);return b;}],
  ['truncated payload',b=>b.subarray(0,b.length-1)],
  ['payload checksum',b=>{b[b.length-3]^=1;return b;}],
  ['stale save checksum',b=>{b[28]^=1;return b;}],
  ['trailing data',b=>Buffer.concat([b,Buffer.from([1])])]]){
  const count=fs.readFileSync(inst.log,'utf8').split('rejected stale or invalid').length;
  fs.writeFileSync(side,mutate(Buffer.from(sidebytes)));
  await poke(0x838eac,'str','Camera Tiles.sve');await call(0x40b9b0,[0x838eac,0,0,0]);
  check(fs.readFileSync(inst.log,'utf8').split('rejected stale or invalid').length===count+1,`reject ${name} sidecar`);
 }
 fs.writeFileSync(side,sidebytes);
 await poke(0x838eac,'str','Camera Tiles.sve');await call(0x40b9b0,[0x838eac,0,0,0]);
 for(const slot of placed)await call(0x40e400,[slot]);
 
 // Switch off captures to demonstrate the original destructive result.
 await B.request('mods_set',{key:'gameplay.restore_camera_tiles',value:'0'});
 const old=await snapshot();const legacy=await call(0x40e000,[10,10,17,0]);await call(0x40e400,[legacy]);
 check(JSON.stringify(old)!==JSON.stringify(await snapshot()),'disabled fix reproduces original tile loss');
 await B.request('mods_set',{key:'gameplay.restore_camera_tiles',value:'1'});
 const showcase=path.join(root,'game/Saved Games/Showcase Resort.sve');
 if(!fs.existsSync(showcase))throw Error('Showcase Resort fixture missing');
 fs.copyFileSync(showcase,path.join(ui.savesDir(),'Showcase Resort.sve'));
 await poke(0x838eac,'str','Showcase Resort.sve');await call(0x40b9b0,[0x838eac,0,0,0]);await B.request('pause');
 await poke(0x59e7b8,'i32',(await peek(0x59e7b8))|4); // pause simulation while modal input remains live
 await B.request('resume');await sleep(1000);await B.request('pause'); // finish the loaded course's first render before baseline
 const automaticBefore=await snapshot();
 await B.request('call',{addr:0x46d200,args:[],async:1});await B.request('resume');
 await sleep(800);await instances.screenshot(inst,path.join(out,'preparation.png'),2,true);
 await B.request('click',{x:607,y:220});await sleep(1500);await B.request('pause');
 let autoSlots=[];
 for(let i=0;i<256;i++){const kind=await peek(0x58bcb8+i*16,'i16');if(kind===17||kind===18)autoSlots.push(i);}
 check(autoSlots.length>0,`automatic tournament preparation places ${autoSlots.length} cameras`);
 const autoDuring=await snapshot();check(JSON.stringify(automaticBefore)!==JSON.stringify(autoDuring),'automatic tournament changes tile arrays');
 await poke(0x838eac,'str','Auto Cameras');check(await call(0x40b4a0,[0x838eac])===0,'automatic camera mid-tournament save succeeds');
 for(const slot of autoSlots)await call(0x40e400,[slot]);compare(automaticBefore,await snapshot(),'automatic cleanup');
 await poke(0x838eac,'str','Auto Cameras.sve');await call(0x40b9b0,[0x838eac,0,0,0]);await B.request('pause');
 for(const slot of autoSlots)await call(0x40e400,[slot]);compare(automaticBefore,await snapshot(),'automatic save/load cleanup');
 await B.request('resume');await sleep(400);const shot=await instances.screenshot(inst,path.join(out,'restored-course.png'),2,false);check(shot.fresh,'restored course capture has fresh rendered frames');
 say(`PASS: ${checks} camera restoration checks`);
}catch(e){say(`FAIL: ${e.stack}`);process.exitCode=1;}
finally{clearTimeout(timer);if(inst){fs.copyFileSync(inst.log,path.join(out,'runtime.txt'));await instances.stopAll();}fs.writeFileSync(path.join(out,'result.txt'),messages.join('\n')+'\n');}

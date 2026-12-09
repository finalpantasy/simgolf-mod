// Task-104: real hiring dialog, safe limits, full-load barriers and wages.
import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';import {execFileSync} from 'node:child_process';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';import {UI} from '../../tools/mcp/simgolf/lib/ui.js';import {visibleWindows} from '../../tools/mcp/simgolf/lib/visible.js';
if(!process.env.GAMELOCK_SLOT)throw Error('Machine lock required');
execFileSync('powershell.exe',['-NoProfile','-Command',`(Get-Process -Id ${process.pid}).PriorityClass='BelowNormal'`],{windowsHide:true});
const root=path.resolve(import.meta.dirname,'../..'),out=path.join(root,'evidence/task-104');fs.mkdirSync(out,{recursive:true});
const instances=new Instances(root),messages=[];let inst,checks=0;const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const say=s=>{console.log(s);messages.push(s);};const check=(v,s)=>{checks++;say(`${v?'PASS':'FAIL'}: ${s}`);if(!v)throw Error(s);};
const timer=setTimeout(async()=>{say('FAIL: watchdog 540 seconds');await instances.stopAll();process.exit(1);},540000);
try{
 inst=await instances.launch({env:{SIMGOLF_FRONTEND:'frosted_mint',SIMGOLF_FRONTEND_LOG:'1',SIMGOLF_OPTIONS_LOG:'1',SIMGOLF_SEED:'12345',SIMGOLF_DISPLAY:'display=windowed;window=1920x1080'}});
 const B=inst.bridge,symbols=new Symbols(path.join(root,'data/symbols.json')),ui=new UI(inst,symbols);
 const peek=(addr,type='i32',extra={})=>B.request('peek',{addr,type,...extra}).then(r=>r.value);
 const poke=(addr,type,value)=>B.request('poke',{addr,type,value});const call=(addr,args=[])=>B.request('call',{addr,args},120000).then(r=>r.result);
 const log=()=>fs.readFileSync(inst.log,'utf8');
 async function wait(fn,ms=15000){const end=Date.now()+ms;while(Date.now()<end){const v=await fn();if(v)return v;await sleep(100);}return null;}
 function layout(re){const line=log().split(/\r?\n/).filter(s=>re.test(s)&&(!s.startsWith('options:')||s.trimEnd().endsWith(' end'))).pop();if(!line)return null;const m=/target (\d+)x(\d+)/.exec(line);if(!m)return null;const k=1920/+m[1],r={};for(const p of line.matchAll(/ ([a-z]+\d*(?:s\d+)?) (-?\d+),(-?\d+)/g))r[p[1]]=[Math.round(+p[2]*k),Math.round(+p[3]*k)];return r;}
 const click=async p=>{check(!!p,'native control target exists');await B.request('wmove',{x:p[0],y:p[1]});await sleep(100);await B.request('wclick',{x:p[0],y:p[1]});};
 const shot=n=>instances.screenshot(inst,path.join(out,n+'.png'),3,true);
 check(visibleWindows([inst.pid]).length===0,'hidden game');
 check(execFileSync('powershell.exe',['-NoProfile','-Command',`(Get-Process -Id ${inst.pid}).PriorityClass.ToString()`],{encoding:'utf8',windowsHide:true}).trim()==='BelowNormal','BelowNormal game');
 const initial=await B.request('staff');check(initial.capacity===128&&initial.stride===76&&initial.hire_max===20,'physical capacity 128, default vanilla paid cap 20');
 await wait(()=>layout(/frontend: layout screen 1 /));await click(layout(/frontend: layout screen 1 /).btn6);
 await wait(()=>layout(/options: layout tab 0 /));await click(layout(/options: layout tab 0 /).tab1);
 const options=await wait(()=>{const r=layout(/options: layout tab 1 /);return r?.row1s0&&r?.row1s1?r:null;});check(!!options?.row1s0&&!!options?.row1s1,'Gameplay Staff slider has two endpoints');
 await shot('1-options-default');await click(options.row1s1);
 check(!!(await wait(()=>/\[gameplay\][^\[]*staff_max=100/.test(fs.readFileSync(inst.modsFile,'utf8')))),'slider writes gameplay.staff_max=100 to mods.ini');
 check((await B.request('staff')).hire_max===100,'slider raises live cap to 100');await shot('2-options-100');
 await B.request('key',{name:'Escape'});await sleep(400);
 await click(layout(/frontend: layout screen 1 /).btn1);await wait(()=>layout(/frontend: layout screen 2 /));await click(layout(/frontend: layout screen 2 /).btn0);await wait(()=>layout(/frontend: layout screen 3 /));
 let world=layout(/frontend: layout screen 3 /);await click(world.row0);world=await wait(()=>{const l=layout(/frontend: layout screen 3 /);return l?.ok?l:null;});await click(world.ok);await ui.waitCourse(120000);
 await poke(0x59e7b8,'i32',(await peek(0x59e7b8))|4);await B.request('pause');
 const base=(await B.request('staff')).base;
 // Use the actual hire handler and its original mouse-operated job dialog.
 for(let n=(await B.request('staff')).paid;n<100;n++){
  await B.request('call',{addr:0x40aa80,args:[],async:1});await B.request('resume');await sleep(350);
  if(n===0)await shot('3-hire-dialog');
  await B.request('click',{x:390,y:180});
  check(!!(await wait(async()=>(await B.request('staff')).paid===n+1,5000)),`real Hire creates paid staff ${n+1}`);
  await B.request('pause');
 }
 check((await B.request('staff')).paid===100,'100 real hires reach the configured maximum');
 const extras=await peek(base+64*76,'bytes',{len:64*76});check(!/^0+$/.test(extras),'extra physical records are used');
 await poke(0x838eac,'str','Staff Expansion');check(await call(0x40b4a0,[0x838eac])===0,'expanded game save succeeds');
 const save=path.join(ui.savesDir(),'Staff Expansion.sve'),original=fs.readFileSync(save);
 check(original.subarray(100,104).toString()==='SGST','expanded save contains SGST before legacy fields');
 for(let i=64;i<128;i++)await poke(base+i*76+0x12,'u8',0);
 check((await B.request('staff')).paid<100,'extra staff cleared for reload test');
 await poke(0x838eac,'str','Staff Expansion.sve');await call(0x40b9b0,[0x838eac,0,0,0]);
 check((await B.request('staff')).paid===100,'all 100 staff survive game save/load');
 check(await peek(base+64*76,'bytes',{len:64*76})===extras,'all extra staff bytes survive game save/load');
 const coursePath='Saved Games/Staff Course.gcr',courseFile=path.join(ui.savesDir(),'Staff Course.gcr');
 await poke(0x51a068,'str',coursePath);check(await call(0x40b680)===0,'expanded course save succeeds');
 const courseBytes=fs.readFileSync(courseFile);check(courseBytes.subarray(200,204).toString()==='SGST','course save contains SGST after two metadata blocks');
 for(let i=64;i<128;i++)await poke(base+i*76+0x12,'u8',0);
 const courseMark=log().length;
 await poke(0x51a068,'str',coursePath);await B.request('call',{addr:0x40b840,args:[0],async:1});await B.request('resume');
 check(!!(await wait(()=>/staff_count 100/.test(log().slice(courseMark)),60000)),'full course loading returns to a live HUD');await B.request('pause');
 check((await B.request('staff')).paid===100,'all 100 staff survive full course save/load');
 check(await peek(base+64*76,'bytes',{len:64*76})===extras,'all extra staff bytes survive course save/load');
  const stable=async()=>JSON.stringify({pool:await peek(base,'bytes',{len:128*76}),money:await peek(0x571fd4),tiles:await peek(0x5722e8,'bytes',{len:2500}),flags:await peek(0x59e7b8)});
 const mutations=[['version',b=>b.writeUInt32LE(2,104)],['count',b=>b.writeUInt32LE(65,108)],['stride',b=>b.writeUInt32LE(77,112)],['length',b=>b.writeUInt32LE(4865,116)],['CRC',b=>{b[120]^=1;}],['payload',b=>{b[140]^=1;}]];
 for(const[name,fn]of mutations){let b=Buffer.from(original);fn(b);fs.writeFileSync(path.join(ui.savesDir(),'Bad Staff.sve'),b);const before=await stable();await poke(0x838eac,'str','Bad Staff.sve');check(await call(0x40b9b0,[0x838eac,0,0,0])===0xffffffff,`reject SGST ${name}`);check(await stable()===before,`SGST ${name} rejected before course mutation`);}
 for(const[name,b]of [['truncated extension',original.subarray(0,300)],['truncated legacy body',original.subarray(0,original.length-1)]]){fs.writeFileSync(path.join(ui.savesDir(),'Bad Staff.sve'),b);const before=await stable();await poke(0x838eac,'str','Bad Staff.sve');check(await call(0x40b9b0,[0x838eac,0,0,0])===0xffffffff,`reject ${name}`);check(await stable()===before,`${name} rejected before mutation`);}
 const badCourse=Buffer.from(courseBytes);badCourse.writeUInt32LE(65,208);fs.writeFileSync(path.join(ui.savesDir(),'Bad Course.gcr'),badCourse);
 let prior=await stable();await poke(0x51a068,'str','Saved Games/Bad Course.gcr');check(await call(0x40b840,[0])===0xffffffff,'invalid course extension rejected');check(await stable()===prior,'invalid course rejected before reset/mutation');
 fs.writeFileSync(path.join(ui.savesDir(),'Bad Course.gcr'),courseBytes.subarray(0,courseBytes.length-1));
 prior=await stable();await poke(0x51a068,'str','Saved Games/Bad Course.gcr');check(await call(0x40b840,[0])===0xffffffff,'truncated course body rejected');check(await stable()===prior,'truncated course rejected before reset/mutation');
 const job=await peek(base+64*76+0x13,'u8');await poke(base+64*76+0x13,'u8',255);
 await poke(0x838eac,'str','Invalid Record');check(await call(0x40b4a0,[0x838eac])===0xffffffff,'invalid extra record makes save report failure');await poke(base+64*76+0x13,'u8',job);
  await B.request('mods_set',{key:'gameplay.staff_max',value:'1'});check((await B.request('staff')).paid===100,'lowering cap preserves existing staff');
 const before=await stable();check(await call(0x402970,[-2])===0xffffffff,'allocator refuses above lowered cap');check(await stable()===before,'failed allocation changes no pool or course bytes');
 await B.request('mods_set',{key:'gameplay.staff_max',value:'100'});
 for(const value of ['101','127','999999999999999999999']) {
  await B.request('mods_set',{key:'gameplay.staff_max',value});
  check((await B.request('staff')).hire_max===100,`configured ${value} clamps to 100`);
  const capped=await stable();
  check(await call(0x402970,[-2])===0xffffffff,'100 paid staff refuses another hire');
  check(await stable()===capped,'maximum refusal changes no pool or course bytes');
 }
 await B.request('mods_set',{key:'gameplay.staff_max',value:'100'});
 // Return to the real 100 hires for wage/list proof.
 await poke(0x838eac,'str','Staff Expansion.sve');await call(0x40b9b0,[0x838eac,0,0,0]);
 await poke(0x567afc,'i32',2);await poke(0x561254,'i32',1);await B.request('resume');await sleep(800);
 check(/staff_count 100 staff_limit 100/.test(log()),'native HUD lists all 100 staff');await shot('4-staff-list');
 await B.request('pause');const wages=await peek(base+0x24,'i16',{count:128,stride:76});
 // Payday fixtures select an upgraded clubhouse and an exact pay tick. The
 // original simulation loop, not a replacement wage helper, performs payment.
 await poke(0x822c88,'i32',3);const payPeriod=Math.floor(1024/(3+2));await poke(0x834170,'i32',payPeriod-1);await poke(0x59e7b8,'i32',(await peek(0x59e7b8))&~4);
 await B.request('step',{frames:8},120000);say(`PAYROLL tick ${await peek(0x834170)} flags ${(await peek(0x59e7b8)).toString(16)} period ${payPeriod}`);const afterWages=await peek(base+0x24,'i16',{count:128,stride:76});
 say(`PAYROLL changed ${wages.slice(1,101).filter((v,i)=>afterWages[i+1]>v).length}/100`);check(wages.slice(1,101).every((v,i)=>afterWages[i+1]>v),'all 100 staff are paid by the original simulation loop');
 // Deliberately stop a write inside the extension. Only this second hidden
 // instance gets the fault environment, after the first instance is stopped.
 const preserved=path.join(root,'build/task-104-fixture.sve');fs.copyFileSync(save,preserved);
 await instances.stopAll();inst=await instances.launch({env:{SIMGOLF_TEST_SAVE_FAIL_AFTER:'123',SIMGOLF_FRONTEND:'original'}});
 const F=inst.bridge;await instances.waitTitle(inst);await new UI(inst,new Symbols(path.join(root,'data/symbols.json'))).load(preserved);await F.request('pause');check((await F.request('staff')).paid===100,'fresh instance with vanilla default cap retains 100 saved staff');
 const partial=path.join(inst.dir,'user/Saved Games/Short Write.sve');fs.copyFileSync(preserved,partial);
 const priorSave=fs.readFileSync(partial);
 await F.request('poke',{addr:0x838eac,type:'str',value:'Short Write'});
 const failedSave=await F.request('call',{addr:0x40b4a0,args:[0x838eac]},120000);
 check(failedSave.result===0xffffffff,'short write propagates failure through the original save caller');
 check(fs.statSync(partial+'.tmp').size===123,'fault performs an actual 123-byte partial temporary save');
 check(fs.readFileSync(partial).equals(priorSave),'failed overwrite preserves every byte of the prior 100-staff save');
 check(!fs.existsSync(partial+'.camera-tiles')&&!fs.existsSync(partial+'.mods.toml'),'failed write produces no successful sidecar receipts');
 fs.writeFileSync(path.join(out,'identity.json'),JSON.stringify({exeSha256:crypto.createHash('sha256').update(fs.readFileSync(path.join(root,'build/native/golf.exe'))).digest('hex'),checks,paid:100,capacity:128},null,2));
  say(`PASS: ${checks} staff expansion checks`);
}catch(e){say('FAIL: '+e.stack);process.exitCode=1;}
finally{clearTimeout(timer);if(inst){fs.copyFileSync(inst.log,path.join(out,'runtime.txt'));await instances.stopAll();}fs.writeFileSync(path.join(out,'result.txt'),messages.join('\n')+'\n');}

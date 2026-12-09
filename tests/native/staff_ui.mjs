// Task-104: scroll and operate staff beyond slot 63 using actual window input.
import fs from 'node:fs';import path from 'node:path';import {execFileSync} from 'node:child_process';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
if(!process.env.GAMELOCK_SLOT)throw Error('Machine lock required');execFileSync('powershell.exe',['-NoProfile','-Command',`(Get-Process -Id ${process.pid}).PriorityClass='BelowNormal'`],{windowsHide:true});
const root=path.resolve(import.meta.dirname,'../..'),out=path.join(root,'evidence/task-104/ui');fs.mkdirSync(out,{recursive:true});const instances=new Instances(root),messages=[];let inst,n=0;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));const say=s=>{console.log(s);messages.push(s);};const check=(v,s)=>{n++;say(`${v?'PASS':'FAIL'}: ${s}`);if(!v)throw Error(s);};
const timer=setTimeout(async()=>{await instances.stopAll();process.exit(1);},540000);
try{
 inst=await instances.launch({env:{SIMGOLF_FRONTEND:'original',SIMGOLF_DISPLAY:'display=windowed;window=1920x1080'}});const B=inst.bridge,S=new Symbols(path.join(root,'data/symbols.json')),ui=new UI(inst,S);
 await instances.waitTitle(inst);await ui.load(path.join(root,'build/task-104-fixture.sve'));await S.write(B,'paused_in_game',1);await B.request('mods_set',{key:'gameplay.staff_max',value:'100'});
 const peek=(addr,type='i32',len)=>B.request('peek',{addr,type,len}).then(r=>r.value);const log=()=>fs.readFileSync(inst.log,'utf8');
 const last=re=>{const l=log().split(/\r?\n/).filter(l=>re.test(l)).pop();return l?re.exec(l):null;};
 async function wait(fn,ms=12000){const end=Date.now()+ms;while(Date.now()<end){const v=await fn();if(v)return v;await sleep(150);}return null;}
 const click=async(x,y)=>{await B.request('wmove',{x,y});await sleep(300);await B.request('wclick',{x,y});await sleep(1000);};
 const shot=name=>instances.screenshot(inst,path.join(out,name+'.png'),3,true);
 const row=()=>{const m=last(/hud: people staff first row (\d+) at (-?\d+),(-?\d+) size (\d+)x(\d+)/);return m?{i:+m[1],x:+m[2],y:+m[3],w:+m[4],h:+m[5]}:null;};
 const tile=name=>{const m=last(new RegExp(`hud: people ${name} at (-?\\d+),(-?\\d+) size (\\d+)x(\\d+)`));return m?[+m[1]+(+m[3])/2,+m[2]+(+m[4])/2]:null;};
 const open=async()=>{for(let a=0;a<3;a++){const mark=log().length;await click(36,1044);await click(196,1044);await click(305,939);if(await wait(()=>log().slice(mark).includes('hud: people panel up: Staff'),3000))return true;}return false;};
 check((await B.request('staff')).paid===100,'saved fixture loads all 100 real hires');
 const pool=(await B.request('staff')).base;await B.request('poke',{addr:pool+100*76+0x12,type:'u8',value:0});check((await B.request('staff')).paid===99,'one vacancy prepared for real maximum hire');check(await open(),'actual Staff tab opens its visible panel');
 check(!!row()&&!!tile('Hire'),'staff rows and Hire control are rendered');await shot('1-staff-99');
 let hire=tile('Hire');await click(...hire);await sleep(500);await B.request('click',{x:400,y:180});check(!!(await wait(async()=>(await B.request('staff')).paid===100)),'visible Hire tile works beyond both 20 and 63 staff');await sleep(500);

 let r=row();await B.request('wwheel',{x:Math.round(r.x+r.w/2),y:Math.round(r.y+r.h/2),n:-100});await sleep(600);r=row();
 check(r.i>=90&&r.i<100,'list scrolls to the final staff page');await shot('2-staff-last-page');
 const x=Math.round(r.x+r.w/2),y=Math.round(r.y+r.h/2+(99-r.i)*(r.h+4));await click(x,y);
 check(!!(await wait(()=>/selected 100 moving/.test(log()))),'last employee record 100 is selectable');await shot('3-staff-100-selected');
 const base=(await B.request('staff')).base,addr=base+100*76;
 let p=tile('Rename');check(!!p&&!!tile('Move')&&!!tile('Fire'),'extended staff has Fire, Move and Rename controls');await click(...p);await S.write(B,'paused_in_game',0);await sleep(500);
 await B.request('key',{name:'Backspace',count:30});await B.request('text',{text:'Expansion Tester'},120000);await B.request('key',{name:'Return'});await sleep(1000);
 check(await peek(addr+0x2a,'str',30)==='Expansion Tester','Rename changes extended record 100');await S.write(B,'paused_in_game',1);await shot('4-renamed');
 const before=[await peek(addr+0x10,'i8'),await peek(addr+0x11,'i8')];p=tile('Move');check(!!p,'Move control remains present');await click(...p);
 check(await peek(0x4c2e10)===100,'Move arms extended employee 100');await click(760,420);const after=[await peek(addr+0x10,'i8'),await peek(addr+0x11,'i8')];
 check(String(before)!==String(after),'real course click moves extended employee');await shot('5-moved');
 await open();r=row();await click(Math.round(r.x+r.w/2),Math.round(r.y+r.h/2+(99-r.i)*(r.h+4)));p=tile('Fire');check(!!p,'Fire control is visible');const money=await peek(0x571fd4);await click(...p);
 check((await B.request('staff')).paid===99&&await peek(addr+0x12,'u8')===0,'Fire removes extended record 100');check(money-await peek(0x571fd4)===25,'Fire charges the original 2500 cost');await shot('6-fired');
 say(`PASS: ${n} extended-staff UI checks`);
}catch(e){say('FAIL: '+e.stack);process.exitCode=1;}finally{clearTimeout(timer);if(inst){fs.copyFileSync(inst.log,path.join(out,'runtime.txt'));await instances.stopAll();}fs.writeFileSync(path.join(out,'result.txt'),messages.join('\n')+'\n');}

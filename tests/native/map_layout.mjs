// Native layout edge cases. Staff rows are disposable display fixtures, not real hires.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Instances } from '../../tools/mcp/simgolf/lib/instances.js';
import { Symbols } from '../../tools/mcp/simgolf/lib/symbols.js';
import { UI } from '../../tools/mcp/simgolf/lib/ui.js';
import { visibleWindows } from '../../tools/mcp/simgolf/lib/visible.js';
if (!process.env.GAMELOCK_SLOT) throw Error('Shared game lease required');
const root = path.resolve(import.meta.dirname, '../..'), label = process.argv[2] || '1080';
const size = label.includes('4k') ? [3840,2160] : [1920,1080];
const out = path.join(root, 'build/map-layout', label); fs.mkdirSync(out,{recursive:true});
const hash = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const save = path.join(root,'game/Saved Games/Showcase Resort.sve'), saveHash = hash(save);
const results = [], instances = new Instances(root);
let inst;
const sleep = ms => new Promise(r=>setTimeout(r,ms));
const check = (ok,text) => { results.push({ok:!!ok,text}); console.log(`${ok?'ok':'FAIL'} ${text}`); if(!ok) throw Error(text); };
try {
  inst = await instances.launch({env:{SIMGOLF_REPORTS:'frosted_mint',SIMGOLF_DIALOGS:'frosted_mint',SIMGOLF_REPORTS_LOG:'1',
    SIMGOLF_DISPLAY:`display=windowed;window=1920x1080;render=${size[0]}x${size[1]};fps=60;vsync=0`,SIMGOLF_FRAMELOG:path.join(out,'frames.csv')}});
  const B = inst.bridge, log = () => fs.readFileSync(inst.log,'utf8');
  const peek = (addr,type='i32',extra={}) => B.request('peek',{addr,type,...extra}).then(r=>r.value);
  const poke = (addr,type,value) => B.request('poke',{addr,type,value});
  async function until(fn,text) { const end=Date.now()+15000; while(!await fn()) { if(Date.now()>end) throw Error(text); await sleep(100); } }
  function control(kind,name) {
    const line=log().split(/\r?\n/).filter(l=>l.startsWith(`reports: layout kind ${kind} `)).pop()||'';
    const m=new RegExp(` ${name} (\\d+),(\\d+)`).exec(line);
    if(!m) throw Error('missing control '+name);
    return [+m[1]*1920/size[0],+m[2]*1080/size[1]];
  }
  async function click(kind,name) { const [x,y]=control(kind,name).map(Math.round); await B.request('wmove',{x,y}); await sleep(100); await B.request('wclick',{x,y}); }
  const shot = name => instances.screenshot(inst,path.join(out,name+'.png'),2,true);
  await instances.waitTitle(inst);
  check(visibleWindows([inst.pid]).length===0,'game stays on hidden desktop');
  check(!!await new UI(inst,new Symbols(path.join(root,'data/symbols.json'))).load(save),'copied Showcase loads');
  await poke(0x59e7b8,'i32',(await peek(0x59e7b8))|4); await sleep(500);
  const base=(await B.request('staff')).base;
  const pool=await peek(base,'bytes',{len:128*76}), bytes=Buffer.from(pool,'hex');
  let sample=null;
  for(let i=0;i<128;i++) if(bytes[i*76] && bytes.readInt8(i*76+1)<0 && bytes.readInt8(i*76+1)!==-6) {sample=bytes.subarray(i*76,(i+1)*76);break;}
  check(!!sample,'fixture copies an actual hired staff record');
  const money=await peek(0x571fd4);
  async function overview(count) {
    const fixture=Buffer.alloc(128*76);
    for(let i=0;i<count;i++) sample.copy(fixture,i*76);
    await poke(base,'bytes',fixture.toString('hex'));
    await poke(0x4d20dc,'i32',0);
    const mark=log().length;
    await B.request('call',{addr:0x456be0,args:[],async:1});
    await until(()=>log().slice(mark).includes('reports: open 37 native 1'),'staff overview not published');
    if(count) await until(()=>log().slice(mark).includes(`reports: routing staff offset 0 of ${count}`),'staff count not published');
    else check((await B.request('staff')).paid===0,'empty fixture contains no paid staff');
    await sleep(500);
  }
  async function closeOverview() {
    const mark=log().length; await click(37,'close');
    await until(()=>log().slice(mark).includes('reports: closed 37'),'overview did not close'); await sleep(300);
  }
  await overview(0); await shot('staff-empty');
  check(true,'zero-staff overview renders with native controls');
  let mark=log().length; await click(37,'next'); await sleep(300);
  check(!/reports: native action/.test(log().slice(mark)),'empty list disables scrolling');
  await closeOverview(); await overview(12); await shot('staff-first-eight');
  for(let offset=1;offset<=4;offset++) {
    mark=log().length; await click(37,'next');
    await until(()=>log().slice(mark).includes(`reports: routing staff offset ${offset} of 12`),'staff scroll failed');
    check(true,`original staff handler reaches offset ${offset}`);
  }
  await sleep(400); await shot('staff-last-eight');
  mark=log().length; await click(37,'next'); await sleep(300);
  check(!/reports: native action/.test(log().slice(mark)),'last eight disable further scrolling');
  for(let offset=3;offset>=0;offset--) {
    mark=log().length; await click(37,'previous');
    await until(()=>log().slice(mark).includes(`reports: routing staff offset ${offset} of 12`),'staff reverse scroll failed');
  }
  check(true,'scrolling back reaches the first staff entry');
  await closeOverview(); await poke(base,'bytes',pool);
  check(await peek(base,'bytes',{len:128*76})===pool,'staff fixture restored byte for byte');
  check(await peek(0x571fd4)===money,'staff inspection preserves cash');
  async function land() { const m=log().length; await B.request('call',{addr:0x4587a0,args:[],async:1}); await until(()=>log().slice(m).includes('reports: open 32 native 1'),'land did not open'); await sleep(600); }
  async function landClosed(mark) { await until(()=>log().slice(mark).includes('reports: closed 32'),'land did not close'); await sleep(350); }
  await land(); mark=log().length; await click(32,'decline'); await landClosed(mark);
  check(await peek(0x571fd4)===money,'No thanks leaves without buying');
  await land(); mark=log().length; await click(32,'tr.tract0'); await landClosed(mark);
  check(await peek(0x571fd4)<money,'actual numbered tract row buys land through original handler');
  check(hash(save)===saveHash,'source save unchanged');
} catch(e) { results.push({ok:false,text:e.stack||String(e)}); console.log('FAIL '+e.stack); }
finally {
  if(inst) { fs.copyFileSync(inst.log,path.join(out,'golf.log')); const stopped=await instances.stop(inst.id); results.push({ok:stopped.exit===0,text:'owned muted game exits zero'}); }
  fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify({label,size,exe_sha256:hash(path.join(root,'build/native/golf.exe')),
    source_save_unchanged:hash(save)===saveHash,fixture:'Cloned staff records in private runtime; no real hires or progression claimed',results},null,2));
}
console.log(`map layout: ${results.filter(r=>r.ok).length}/${results.length} passed`);
process.exitCode=results.some(r=>!r.ok)?1:0;

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Instances } from '../../tools/mcp/simgolf/lib/instances.js';
import { Symbols } from '../../tools/mcp/simgolf/lib/symbols.js';
import { UI } from '../../tools/mcp/simgolf/lib/ui.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const [scenario = 'month', label = '1080'] = process.argv.slice(2);
const size = label.includes('4k') ? [3840, 2160] : [1920, 1080];
const original = label.includes('original');
const out = path.join(root, 'build/remaster-remaining', scenario + '-' + label);
fs.mkdirSync(out, {recursive:true});
const hash = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const exe = path.resolve(root, process.env.SIMGOLF_UI_EXE || 'build/native/golf.exe');
const save = path.join(root, 'game/Saved Games/Showcase Resort.sve'), saveHash = hash(save);
const results = [], instances = new Instances(root);
const check = (ok, text) => {results.push({ok:!!ok,text});console.log(`${ok?'ok':'FAIL'} ${text}`);};
const wait = ms => new Promise(r => setTimeout(r,ms));
let inst;
try {
  inst = await instances.launch({exe,env:{
    SIMGOLF_DISPLAY:`display=windowed;window=1920x1080;render=${size[0]}x${size[1]};vsync=0;fps=60`,
    SIMGOLF_DIALOGS:'frosted_mint', SIMGOLF_REPORTS:original?'original':'frosted_mint',
    ...(scenario==='quit'?{SIMGOLF_FRONTEND:'frosted_mint'}:{}),
    SIMGOLF_REPORTS_LOG:'1', SIMGOLF_REPORTS_DUMP:'1', SIMGOLF_ART_DEFAULT:'upscaled', SIMGOLF_FRONTEND_LOG:'1'
    ,SIMGOLF_FRAMELOG:path.join(out,'frames.csv'),
    ...(process.env.SIMGOLF_UI_DEFAULTS==='1'?{SIMGOLF_DIALOGS:'',SIMGOLF_REPORTS:'',SIMGOLF_FRONTEND:''}:{})
  }});
  const B=inst.bridge, log=()=>fs.readFileSync(inst.log,'utf8');
  const peek=async(addr,type='i32',extra={})=>(await B.request('peek',{addr,type,...extra})).value;
  const poke=async(addr,value,type='i32')=>B.request('poke',{addr,type,value});
  const shot=async name=>instances.screenshot(inst,path.join(out,name+'.png'),2,true);
  async function until(fn,text,timeout=20000){const t=Date.now();for(;;){const r=await fn();if(r)return r;if(Date.now()-t>timeout)throw Error(text);await wait(100);}}
  async function layout(kind,mark=0){return until(()=>log().slice(mark).split(/\r?\n/).findLast(l=>l.startsWith(`reports: layout kind ${kind} `)),'missing layout '+kind);}
  const clickLayout=async(line,key='close')=>{const m=new RegExp(` ${key} (-?\\d+),(-?\\d+)`).exec(line);if(!m)throw Error('missing '+key);await B.request('wclick',{x:Math.round(+m[1]*1920/size[0]),y:Math.round(+m[2]*1080/size[1])});};
  const bounds=line=>/target (\d+)x(\d+) panel (-?\d+),(-?\d+),(\d+),(\d+)/.exec(line).slice(1).map(Number);
  const fit=line=>{const[w,h,x,y,pw,ph]=bounds(line);check(x>=0&&y>=0&&x+pw<=w&&y+ph<=h,'panel fits viewport');};
  await instances.waitTitle(inst);
  if(scenario==='credits'||scenario==='quit'){
    let mark=log().length;
    if(scenario==='quit') {
      const title=await until(()=>log().split(/\r?\n/).findLast(l=>l.startsWith('frontend: layout screen 1 ')),'native title layout missing');
      await clickLayout(title,'btn5');
    } else await B.request('call',{addr:0x44b9c0,args:[],async:1});
    if(original){await wait(1600);await shot('credits-original');await B.request('key',{name:'Escape'});await wait(700);check(!/reports: open 38 native 1/.test(log().slice(mark)),'Original credits retained');}
    else {
      const line=await layout(38,mark);fit(line);
      const counts=await until(()=>/reports: credits (\d+) source lines, (\d+) native lines/.exec(log().slice(mark)),'credits source not captured');
      check(+counts[1]>100&&counts[1]===counts[2],'all original credit lines captured');
      await wait(600);await shot('credits');
      await B.request('wwheel',{x:960,y:700,n:-100});await wait(600);await shot('credits-end');
      if(scenario==='quit') {
        try { await B.request('key',{name:'Return'}); }
        catch(e) { if(e.code!=='ECONNRESET'&&e.code!=='EPIPE'&&!/closed/i.test(e.message))throw e; }
        await until(()=>inst.exited!==null,'normal Quit did not exit');
        check(inst.exited===0,'actual title Quit and credits Return exit normally');
        check(!/^crash:/m.test(log()),'normal Quit has no crash');
      } else {
        await clickLayout(line);await until(()=>/reports: closed 38 /.test(log().slice(mark)),'credits Close did not return');
        check(true,'native credits Close returns through original cleanup');
        mark=log().length;await B.request('call',{addr:0x44b9c0,args:[],async:1});
        await until(()=>/reports: open 38 native 1/.test(log().slice(mark)),'credits did not reopen');
        await B.request('key',{name:'Escape'});await until(()=>/reports: closed 38 /.test(log().slice(mark)),'credits Escape did not return');
        check(true,'credits Escape returns through original cleanup');
      }
    }
  } else {
    const ui=new UI(inst,new Symbols(path.join(root,'data/symbols.json')));
    check(!!await ui.load(save),'loaded copied showcase save');
    const flags=await peek(0x59e7b8);await poke(0x59e7b8,flags|4);await wait(500);
    const mark=log().length;
    if(scenario==='month'){
      await poke(0x569498,8);
      const line=await layout(8,mark);fit(line);
      const[w,h,x,y,pw,ph]=bounds(line);check(Math.abs(x+pw/2-w/2)<=1&&Math.abs(y+ph/2-h/2)<=1,'ranking centered');
      await wait(800);await shot('ranking');
      const raw=await peek(0x5422f8,'i32',{count:60,stride:4});
      const rows=Array.from({length:10},(_,i)=>({index:i,v:raw.slice(i*6,i*6+6)})).sort((a,b)=>b.v[5]-a.v[5]||b.index-a.index);
      await clickLayout(line);await until(()=>/reports: closed 8 /.test(log().slice(mark)),'ranking Close did not return');
      const actual=[...log().slice(mark).matchAll(/reports: ranking row (\d+) counts ([\d,-]+)/g)];
      check(actual.length===10,'all ten ranking rows captured');
      for(let i=0;i<10;i++)check(JSON.stringify(actual[i]?.[2].split(',').map(Number))===JSON.stringify(rows[i].v.slice(0,5).map(v=>Math.max(0,v))),`row ${i+1} matches original counts and ordering`);
      check(await peek(0x569498)===0,'real Close dismisses original monthly state');
      await B.request('mods_set',{key:'ui.reports',value:'original'});await wait(400);
      const off=log().length;await poke(0x569498,8);await wait(1000);await shot('ranking-original');
      check(!/reports: open 8 native 1/.test(log().slice(off)),'Original ranking remains reachable');
      await B.request('key',{name:'Escape'});await wait(500);
    } else {
      // Display fixtures exercise the original tournament presenter and cleanup.
      // They do not establish a naturally qualified or played tournament.
      const live=scenario==='live',kind=live?24:23;
      await B.request('pause');
      if(!live)for(let i=0;i<152;i++)await poke(0x5794d9+256*i,0,'u8');
      await poke(0x59e7b8,flags|4|0x200000);await B.request('resume');
      const line=await layout(kind,mark);fit(line);
      const[w,h,x,y,pw,ph]=bounds(line);
      await wait(800);await shot(scenario);
      if(live){
        check(pw/w<.3&&x+pw<w/2,'live standings use compact side panel');
        check(!(await B.request('ping')).modal,'live standings keep game nonmodal');
        await B.request('wwheel',{x:Math.round((x+pw/2)*1920/w),y:Math.round((y+ph*.7)*1080/h),n:-30});await wait(400);await shot('live-scrolled');
        await B.request('key',{name:'F12'});await wait(700);await shot('live-options');
        check(log().slice(mark).includes('ui: Options page layer on'),'Options opens over live standings');
        await B.request('key',{name:'Escape'});await wait(400);
        const bar=log().length;await B.request('wclick',{x:36,y:1044});await wait(500);
        check(log().slice(bar).includes('hud: bar open'),'toolbar click outside standings reaches HUD');
        await B.request('key',{name:'Escape'});await wait(300);
        const off=log().length;await B.request('mods_set',{key:'ui.reports',value:'original'});
        await until(()=>/reports: closed 24 /.test(log().slice(off)),'Original toggle did not release live panel');
        check(true,'live Original toggle releases panel');await shot('live-original');
        const on=log().length;await B.request('mods_set',{key:'ui.reports',value:'frosted_mint'});
        await until(()=>/reports: open 24 native 1/.test(log().slice(on)),'live modern panel did not return');
        check(true,'modern live panel restored without tournament restart');
        await poke(0x59e7b8,flags|4);await until(()=>/reports: closed 24 /.test(log().slice(on)),'live board did not disappear');
        check(true,'panel disappears with tournament context');
      }else{
        check(Math.abs(x+pw/2-w/2)<=1&&Math.abs(y+ph/2-h/2)<=1,'final results centered');
        await clickLayout(line);await until(()=>/reports: closed 23 /.test(log().slice(mark)),'final results Close did not return');
        check(!(await peek(0x59e7b8)&0x200000),'real Close completes original tournament cleanup');
      }
    }
  }
  check(hash(save)===saveHash,'source save unchanged');
  if(!original){
    const frames=fs.readFileSync(path.join(out,'frames.csv'),'utf8').trim().split(/\r?\n/).map(l=>l.split(',').map(Number));
    check(frames.length>30,'presented-frame coverage recorded');
    check(frames.every(f=>f.length>=7&&f[5]===0&&f[6]===0),'no uncovered native dialog or report frames');
  }
}catch(e){check(false,e.stack||String(e));}
finally{
  if(inst){if(fs.existsSync(inst.log))fs.copyFileSync(inst.log,path.join(out,'golf.log'));const stopped=await instances.stop(inst.id);check(stopped.exit===0,'owned hidden muted game exits zero');}
  fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify({scenario,label,size,exe_path:exe,exe_sha256:hash(exe),results},null,2));
}
console.log(`remaining UI: ${results.filter(r=>r.ok).length}/${results.length} passed`);
process.exitCode=results.some(r=>!r.ok)?1:0;

// port/tests/bridge/fixes_0139.mjs: 0.1.39 checks through the test bridge (needs the simgolf
// bridge library: SIMGOLF_BRIDGE_ROOT = the folder with tools/mcp/simgolf/lib and data/symbols.json).
// probe: golfers and the flying-animation frame table (0x53f460; entries 4 and 9 are 0).
// champ: Save Course for Championship writes Type= and FunRating= with values.
// eject: Move/Eject a male golfer, then up to three female golfers; the game must stay alive.
// ret: ban six regulars, run past the month tick, count who came back (golfers_return).
// env: EXE (golf.exe), GAME (game folder), SAVE (.sve to load), STEPS (probe,champ,eject,ret), OUT (results folder)
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const root=process.env.SIMGOLF_BRIDGE_ROOT; if(!root) throw new Error('set SIMGOLF_BRIDGE_ROOT');
const lib=f=>import(pathToFileURL(path.join(root,'tools/mcp/simgolf/lib',f)).href);
const {Instances}=await lib('instances.js'), {Symbols}=await lib('symbols.js'), {UI}=await lib('ui.js');
const _r=root, out=process.env.OUT; fs.mkdirSync(out,{recursive:true});
const steps=(process.env.STEPS||'probe').split(',');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const res={steps:{}}; let inst;
try {
  const instances=new Instances(root);
  inst=await instances.launch({exe:process.env.EXE,gameDir:process.env.GAME,env:{SIMGOLF_FRONTEND:'original',SIMGOLF_DISPLAY:'display=windowed;window=1280x720;fps=60'}});
  const B=inst.bridge, ui=new UI(inst,new Symbols(path.join(root,'data/symbols.json')));
  await instances.waitTitle(inst); await ui.load(process.env.SAVE); await sleep(4000);
  const peek=async(addr,type='u32')=>(await B.request('peek',{addr,type})).value;
  const call=async(addr,args=[])=>(await B.request('call',{addr,args})).result;
  // golfers on the course: slot s has a profile id at 0x57956e+s*0x100 (short); gender via FUN_0046c940(slot): 1 = male
  const golfers=[];
  for (let s=0;s<152;s++){const prof=await peek(0x57956e+s*0x100,'i16'); if(prof>0){golfers.push({slot:s,prof,male:await call(0x46c940,[s])});}}
  res.golfers=golfers.length; res.female=golfers.filter(g=>!g.male).length;
  if (steps.includes('probe')) {
    const t=[]; for(let i=0;i<10;i++) t.push(await peek(0x53f460+i*4,'i32'));
    res.steps.probe={fly_frames_by_index:t, sample:golfers.slice(0,12)};
  }
  if (steps.includes('champ')) {
    const rel='Saved Games'+String.fromCharCode(92)+'champ139.srf', file=path.join(inst.dir,'user','Saved Games','champ139.srf');
    await B.request('poke',{addr:0x587da0,type:'str',value:rel,len:260});
    await call(0x431fa0,[0x587da0]);
    res.steps.champ={file, text: fs.existsSync(file)?fs.readFileSync(file,'latin1'):null};
  }
  if (steps.includes('eject')) {
    const f=golfers.find(g=>!g.male), m=golfers.find(g=>g.male);
    const tried=[];
    for (const g of [m,...golfers.filter(g=>!g.male).slice(0,3)].filter(Boolean)) {
      await B.request('poke',{addr:0x4c2e10,type:'u32',value:0x80+g.slot});
      await call(0x4038f0); await sleep(1500);
      tried.push({...g, alive:(await B.request('ping',{},5000)).ok===true});
    }
    res.steps.eject=tried;
  }
  if (steps.includes('ret')) {
    // Ban six regulars who are not on the course (two also resigned: invite level 0), run past the month tick, read back.
    const onCourse=new Set(golfers.map(g=>g.prof)), picks=[];
    for (let p=2;p<75 && picks.length<6;p+=7) if(!onCourse.has(p)) picks.push(p);
    const before=[];
    for (const [i,p] of picks.entries()) {
      before.push({p, ban:await peek(0x584a09+p*0x2c,'u8'), level:await peek(0x5849e2+p*0x2c,'u8')});
      await B.request('poke',{addr:0x584a09+p*0x2c,type:'u8',value:0xff});
      if (i<2) await B.request('poke',{addr:0x5849e2+p*0x2c,type:'u8',value:0});
    }
    const t0=await peek(0x834170,'i32'), boundary=(Math.floor(t0/1024)+1)*1024;
    await B.request('poke',{addr:0x834170,type:'i32',value:boundary-5});
    await B.request('speed',{speed:4}); await B.request('resume',{});
    let t=0; const until=Date.now()+90000;
    while (Date.now()<until) { t=await peek(0x834170,'i32'); if (t>=boundary+2) break; await sleep(250); }
    await B.request('pause',{});
    const after=[];
    for (const p of picks) after.push({p, ban:await peek(0x584a09+p*0x2c,'u8'), level:await peek(0x5849e2+p*0x2c,'u8')});
    res.steps.ret={t0,boundary,reached:t,before,after,returned:after.filter(a=>a.ban!==0xff).length};
  }
  const fails=[], st=res.steps;
  if (st.champ && !/^Type=\w+\r?$/m.test(st.champ.text||'')) fails.push('champ: Type= has no value');
  if (st.champ && !/^FunRating=\d{1,4}\r?$/m.test(st.champ.text||'')) fails.push('champ: FunRating= missing or out of range');
  if (st.eject && st.eject.some(g=>!g.alive)) fails.push('eject: the game stopped answering');
  if (st.ret && st.ret.reached<st.ret.boundary) fails.push('ret: the month tick was not reached');
  if (st.ret && st.ret.after.some((a,i)=>a.level!==(i<2?0:st.ret.before[i].level))) fails.push('ret: invite level changed');
  res.fails=fails; res.pass=fails.length===0;
} catch(e){res.pass=false;res.error=String(e).slice(0,400);}
finally {
  if(inst){ fs.writeFileSync(path.join(out,'game.log'), (()=>{try{return new Instances(root).tail?.(inst,4000)||''}catch{return ''}})());
    try{await inst.bridge.request('quit',{code:0},3000);}catch{}
    await sleep(3000); try{ if(inst.exited===null) (await import('node:child_process')).execFileSync('taskkill',['/PID',String(inst.ps.pid),'/T','/F'],{stdio:'ignore'});}catch{} }
  fs.writeFileSync(path.join(out,'result.json'),JSON.stringify(res,null,1)); console.log(JSON.stringify(res).slice(0,1500));
}

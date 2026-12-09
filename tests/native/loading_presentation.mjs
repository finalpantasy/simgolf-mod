// Hidden, muted player-presentation timing. Run under the shared game lease.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Instances } from '../../tools/mcp/simgolf/lib/instances.js';
import { Symbols } from '../../tools/mcp/simgolf/lib/symbols.js';
const root=path.resolve(import.meta.dirname,'../..');
const capture=process.argv.includes('--capture');
const profile=process.argv.includes('--profile');
const stepped=process.argv.includes('--stepped');
const courseBench=process.argv.includes('--course');
const out=path.resolve(process.env.SIMGOLF_PRESENTATION_OUT || path.join(root,
  capture?'build/loading-motion':profile?'build/loading-profile':stepped?'build/loading-stepped':courseBench?'build/course-loading-timings':'build/loading-presentation'));
fs.mkdirSync(out,{recursive:true});
const instances=new Instances(root), symbols=new Symbols(path.join(root,'data/symbols.json'));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const rows=[];
try {
  for (const [index,fast] of (capture||profile||stepped?[1]:[0,1,0,1,0,1]).entries()) {
    const name=`${index}-${fast}`, prefix=path.join(out,name);
    const inst=await instances.launch({exe:profile?'build/final/golf-profile.exe':'build/final/golf.exe',gameDir:'F:/dev/simgolf/game',
      mods:`[performance]\nfast_loading=${courseBench?1:fast}\nfast_course_loading=${courseBench?fast:1}\n[ui]\nsmooth_loading=${stepped?0:1}\n`,env:{
        SIMGOLF_FRONTEND:'frosted_mint',SIMGOLF_DIALOGS:'frosted_mint',SIMGOLF_ART_DEFAULT:'upscaled',
        SIMGOLF_OPTIONS_FILE:path.join(root,'build/final/options.ini'),SIMGOLF_SEED:'12345',
        SIMGOLF_DISPLAY:`render=${capture?'1920x1080':'3840x2160'};canvas=auto;ui_scale=auto;vsync=1;fps=120`,
        SIMGOLF_LOADING_TRACE:'1', SIMGOLF_FRONTEND_LOG:'1',
        SIMGOLF_FRAMELOG:prefix+'-frames.csv',
        ...(profile?{SIMGOLF_IP_PROFILE:prefix+'-ip.csv'}:{}),
        ...(courseBench?{SIMGOLF_COURSE_TRACE:'1'}:{}),
        ...(capture?{SIMGOLF_FRAMELOG_SHOTS:prefix+'-frame-',
          SIMGOLF_FRAMELOG_AT:Array.from({length:60},(_,i)=>String(1+i*2)).join(',')}:{}),
      }});
    try {
      await instances.waitTitle(inst);
      await sleep(200);
      if(courseBench) await inst.bridge.request('pause_at',{addr:0x834170,value:1});
      await inst.bridge.request('click',{x:150,y:445});
      await sleep(700);
      await inst.bridge.request('click',{x:330,y:85});
      const deadline=Date.now()+90000;
      while(await symbols.read(inst.bridge,'tick')<=0) {
        if(Date.now()>deadline) throw Error('new course did not start');
        await sleep(50);
      }
      if(courseBench) {
        const end=Date.now()+5000;
        while(!(await inst.bridge.request('ping')).paused) {
          if(Date.now()>end)throw Error('benchmark first-tick pause not confirmed');
          await sleep(20);
        }
        if(await symbols.read(inst.bridge,'tick')!==1)throw Error('benchmark work count changed');
        const g=await symbols.gridInfo(inst.bridge),digest=crypto.createHash('sha256');
        for(const a of g.arrays) {
          const len=(g.w+a.corner)*(g.h+a.corner)*a.elem;
          digest.update(String(a.addr));
          for(let off=0;off<len;off+=16384) {
            const n=Math.min(16384,len-off);
            const r=await inst.bridge.request('peek',{addr:a.base+off,type:'bytes',len:n});
            if(r.value.length!==n*2)throw Error('incomplete benchmark map checksum');
            digest.update(Buffer.from(r.value,'hex'));
          }
        }
        inst.workChecksum=digest.digest('hex');
        inst.workRng=(await inst.bridge.request('peek',{addr:0x822d9c,type:'u32'})).value;
      }
      await symbols.write(inst.bridge,'paused_in_game',1);
      await sleep(250);
      await instances.screenshot(inst,prefix+'-course.png',courseBench?0:2,true);
    } finally {
      await instances.stop(inst.id);
      fs.copyFileSync(inst.log,prefix+'.log');
      if(inst.exited!==0) throw Error(`owned exit ${inst.exited}`);
    }
    const log=fs.readFileSync(prefix+'.log','utf8');
    const frames=[...log.matchAll(/^loading-frame ([\d.]+) (-?\d+) (\d+) (-?[\d.]+) (-?[\d.]+) (\d+)/gm)]
      .map(m=>({ms:+m[1],screen:+m[2],epoch:+m[3],shown:+m[4],target:+m[5],course:+m[6]}));
    const title=frames.find(f=>f.screen===1)?.ms;
    const course=frames.find(f=>f.course)?.ms;
    if(!title||!course) throw Error('missing title/course presentation evidence');
    const progress=frames.filter(f=>f.screen===7 && f.shown>=0);
    if(progress.length<10) throw Error('not enough real loading frames to validate motion');
    if(stepped) {
      if(progress.some(f=>![0,25,50,75,100].includes(f.shown))) throw Error('stepped fallback changed');
    } else {
      if(new Set(progress.map(f=>f.shown)).size<20) throw Error('progress still coarse');
      if(progress.some(f=>f.shown>99 || f.shown>f.target)) throw Error('progress completes early or exceeds real work');
      for(let i=1;i<progress.length;i++) if(progress[i].epoch===progress[i-1].epoch &&
         progress[i].shown+0.001<progress[i-1].shown) throw Error('bar regressed within a load');
    }
    const row={name,fast,title,course,frames:frames.length,progressFrames:progress.length,
      distinctProgress:new Set(progress.map(f=>f.shown)).size};
    if(courseBench) {
      const start=/^course-build ([\d.]+)/m.exec(log);
      if(!start) throw Error('missing exact property-close timestamp');
      row.buildStart=+start[1];row.buildToCourse=course-row.buildStart;
      row.workChecksum=inst.workChecksum;row.workRng=inst.workRng;
      const phases=[...log.matchAll(/^course-phase ([\d.]+) ([0-9a-f]+) (begin|end) (\d+)/gm)];
      const stack=[];row.phases=[];
      for(const p of phases) {
        if(p[3]==='begin') stack.push(p);
        else {
          const a=stack.pop();if(!a||a[2]!==p[2]) throw Error('unbalanced creation scope');
          row.phases.push({fn:p[2],depth:+p[4],start:+a[1],ms:+p[1]-a[1]});
        }
      }
      if(stack.length)throw Error('creation scope leaked');
    }
    rows.push(row);
    fs.writeFileSync(path.join(out,'result.json'),JSON.stringify({pass:false,stepped,profile,capture,rows},null,2));
    console.log(JSON.stringify(row));
  }
  if(courseBench && (new Set(rows.map(r=>r.workChecksum)).size!==1 || new Set(rows.map(r=>r.workRng)).size!==1))
    throw Error('benchmark map/RNG workloads differ');
  fs.writeFileSync(path.join(out,'result.json'),JSON.stringify({pass:true,stepped,profile,capture,rows},null,2));
} finally {await instances.stopAll();}

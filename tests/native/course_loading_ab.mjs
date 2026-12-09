// Actual fresh course creation, every relocated map array, and 2400 real ticks.
// Hidden, muted, disposable user folders. Run under tools/gamelock.sh.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Instances } from '../../tools/mcp/simgolf/lib/instances.js';
import { Symbols } from '../../tools/mcp/simgolf/lib/symbols.js';
const root=path.resolve(import.meta.dirname,'../..');
const properties=process.argv.includes('--properties');
const out=path.join(root,properties?'build/course-loading-properties':'build/course-loading-ab');fs.mkdirSync(out,{recursive:true});
const instances=new Instances(root), symbols=new Symbols(path.join(root,'data/symbols.json'));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const results=[];
async function bytes(b,addr,len) {
  const parts=[];
  for(let off=0;off<len;off+=16384) {
    const n=Math.min(16384,len-off);
    const r=await b.request('peek',{addr:addr+off,type:'bytes',len:n});
    if(typeof r.value!=='string'||r.value.length!==n*2)throw Error('incomplete state snapshot');
    parts.push(Buffer.from(r.value,'hex'));
  }
  return hash(Buffer.concat(parts));
}
async function snapshot(b) {
  const g=await symbols.gridInfo(b);
  const st={width:g.w,height:g.h,arrays:{}};
  for(const a of g.arrays) st.arrays[a.addr]=await bytes(b,a.base,(g.w+a.corner)*(g.h+a.corner)*a.elem);
  if(Object.keys(st.arrays).length!==20)throw Error('not all relocated grids were captured');
  for(const k of ['tick','money','golfers_on_course','fun_rating','skill_rating','stars']) st[k]=await symbols.read(b,k);
  for(const [k,a,n] of [['objects',0x58bcb8,4096],['golfers',0x5794b8,152*256],
    ['particles',0x5736b0,0x2404],['traces',0x59fc60,0x3880],['noise',0x838c1c,19*19],['sites',0x571fd8,16*46]])
    st[k]=await bytes(b,a,n);
  st.rng=(await b.request('peek',{addr:0x822d9c,type:'u32'})).value;
  return st;
}
const scenarios=properties?[4,8,12].map(tag=>({scale:1,side:50,seed:'12345',tag})):
  [{scale:1,side:50,seed:'12345'},{scale:4,side:100,seed:'54321'},{scale:10,side:158,seed:'12345',ticks:2400}];
try {
  for(const scenario of scenarios) {
    const arms=[];
    for(const [name,fast] of [['before',0],['after',1],['repeat-before',0]]) {
      const label=`${scenario.side}${scenario.tag!==undefined?'-p'+scenario.tag:''}-${name}`;
      const inst=await instances.launch({exe:'build/final/golf.exe',gameDir:'F:/dev/simgolf/game',
        mods:`[performance]\nfast_loading=1\nfast_course_loading=${fast}\n[ui]\nsmooth_loading=1\n`,env:{
          SIMGOLF_FRONTEND:'frosted_mint',SIMGOLF_DIALOGS:'original',SIMGOLF_ART_DEFAULT:'upscaled',
          SIMGOLF_MAP_SCALE:String(scenario.scale),SIMGOLF_SEED:scenario.seed,
          SIMGOLF_DISPLAY:'render=3840x2160;canvas=auto;ui_scale=auto;vsync=0;fps=60',
          SIMGOLF_TERRAIN_VERIFY:fast?'1':'',SIMGOLF_COURSE_TRACE:'1',
        }});
      try {
        await instances.waitTitle(inst);
        const b=inst.bridge;
        await b.request('poke',{addr:0x822d9c,type:'u32',value:0x2545f491});
        await b.request('pause_at',{addr:0x834170,value:1});
        await b.request('click',{x:150,y:445});await sleep(700);
        const tag=scenario.tag??0;
        const p=await b.request('peek',{addr:0x4e3dc0+4*tag,type:'i16',count:2});
        if(!Array.isArray(p.value)||p.value.length!==2)throw Error('property icon coordinates unavailable');
        await b.request('click',{x:p.value[0]+25,y:p.value[1]+25});
        const deadline=Date.now()+90000;
        while(await symbols.read(b,'tick')!==1) {
          if(Date.now()>deadline)throw Error('first course tick not reached');
          await sleep(50);
        }
        // pause_at takes effect on present, so explicitly wait for the pause receipt.
        for(let i=0;i<100;i++) {
          const p=await b.request('ping');if(p.paused)break;
          if(i===99)throw Error('frame-exact pause not confirmed');
          await sleep(20);
        }
        const before=await snapshot(b);
        if(before.width!==scenario.side)throw Error('wrong map workload');
        await instances.screenshot(inst,path.join(out,label+'-first.png'),0,true);
        let after;
        if(scenario.ticks) {
          await b.request('speed',{turbo:true});
          await b.request('pause_at',{addr:0x834170,value:1+scenario.ticks});
          await b.request('resume');
          const end=Date.now()+480000;
          while(await symbols.read(b,'tick')!==1+scenario.ticks) {
            if(Date.now()>end)throw Error('simulation did not complete');
            await sleep(100);
          }
          after=await snapshot(b);
        }
        const row={label,fast,scenario,before,after};arms.push(row);results.push(row);
        fs.writeFileSync(path.join(out,label+'.json'),JSON.stringify(row,null,2));
        console.log(`${label}: all20grids+objects+noise+RNG at tick1${after?' and tick2401':''}`);
      } finally {
        await instances.stop(inst.id);
        fs.copyFileSync(inst.log,path.join(out,label+'.log'));
        if(inst.exited!==0)throw Error(`owned game exit ${inst.exited}`);
      }
    }
    for(const other of arms.slice(1)) for(const phase of ['before','after']) {
      if(JSON.stringify(arms[0][phase])!==JSON.stringify(other[phase])) {
        const a=arms[0][phase],b=other[phase];
        const changed=Object.keys(a||{}).filter(k=>JSON.stringify(a[k])!==JSON.stringify(b[k]));
        throw Error(`${scenario.side} ${phase} mismatch ${other.label}: ${changed.join(',')}`);
      }
    }
    console.log(`PASS ${scenario.side}${scenario.tag!==undefined?' property'+scenario.tag:''} three-arm new-course parity`);
  }
  fs.writeFileSync(path.join(out,'result.json'),JSON.stringify({pass:true,results},null,2));
  console.log(properties?'PASS additional properties4/8/12: all20grids and state/RNG identical, repeat controls':
    'PASS fresh courses:50/100/158, all20grids and state/RNG identical, repeat controls, 2400ticks on158');
} finally {await instances.stopAll();}

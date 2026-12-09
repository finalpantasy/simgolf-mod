// TASK-58: real save loading and deterministic simulation comparison.
// Run through tools/gamelock.sh. Hidden, muted, isolated saves only.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Instances } from '../../tools/mcp/simgolf/lib/instances.js';
import { Symbols } from '../../tools/mcp/simgolf/lib/symbols.js';
import { UI } from '../../tools/mcp/simgolf/lib/ui.js';

const root=path.resolve(import.meta.dirname,'../..');
const dir=path.resolve(process.env.SIMGOLF_LOADING_AB_DIR || path.join(root,'build/loading-ab')); fs.mkdirSync(dir,{recursive:true});
const game=process.env.SIMGOLF_TEST_GAME || 'F:/dev/simgolf-coord/build/native_run/game';
const save=process.argv[2] || path.join(game,'Saved Games',"Ocean's Edge 12 June 2001.sve");
const frames=2400, seed=0x2545f491;
const sourceHash=crypto.createHash('sha256').update(fs.readFileSync(save)).digest('hex');
const instances=new Instances(root);
const symbols=new Symbols(path.join(root,'data/symbols.json'));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const results=[];
let tickTarget;
async function run(name,fast) {
  const inst=await instances.launch({exe:process.env.SIMGOLF_TEST_EXE,gameDir:game,mods:`[performance]\nfast_loading=${fast}\n[ui]\nsmooth_loading=${fast}\n`,env:{
    SIMGOLF_FRONTEND:process.env.SIMGOLF_LOADING_AB_FRONTEND || 'original',SIMGOLF_DIALOGS:'original',SIMGOLF_ART_DEFAULT:'upscaled',
    SIMGOLF_DISPLAY:'render=1920x1080;canvas=800x600;vsync=0;fps=60',SIMGOLF_SEED:'12345'
  }});
  const b=inst.bridge;
  try {
    await instances.waitTitle(inst);
    const ui=new UI(inst,symbols);
    if (tickTarget===undefined) {
      await ui.load(save);
      tickTarget=(await symbols.read(b,'tick'))+80;
      if(tickTarget%8192+frames>=8192) throw Error('fixture too close to year end');
      console.log(`probe tick target ${tickTarget}`);
      return;
    }
    // Copy every companion into the private instance; click the normal UI.
    const saves=path.join(inst.dir,'user','Saved Games'); fs.mkdirSync(saves,{recursive:true});
    for(const suffix of ['', '.camera-tiles','.mods.toml']) if(fs.existsSync(save+suffix))
      fs.copyFileSync(save+suffix,path.join(saves,path.basename(save)+suffix));
    await b.request('poke',{addr:0x822d9c,type:'u32',value:seed});
    const tickAddr=Number.parseInt(symbols.info('tick').addr);
    await b.request('pause_at',{addr:tickAddr,value:tickTarget});
    await b.request('click',{x:180,y:80}); await sleep(700);
    await b.request('click',{x:380,y:122}); await sleep(300);
    await b.request('click',{x:632,y:553});
    let tick=-1;
    const deadline=Date.now()+60000;
    do { tick=await symbols.read(b,'tick'); if(tick===tickTarget) break; await sleep(50); } while(Date.now()<deadline);
    if(tick!==tickTarget) throw Error(`not at deterministic start: ${tick}, expected ${tickTarget}`);
    await b.request('pause');
    const snapshot=async()=>{
      const st={};
      for(const key of ['tick','money','golfers_on_course','fun_rating','skill_rating','stars']) st[key]=await symbols.read(b,key);
      for(const [key,addr,len] of [['golfers',0x5794b8,152*256],['particles',0x5736b0,0x2404],['traces',0x59fc60,0x3880]]) {
        const r=await b.request('peek',{addr,type:'bytes',len});
        if(typeof r.value!=='string' || r.value.length<len*2) throw Error(`incomplete ${key} snapshot`);
        st[key]=crypto.createHash('sha256').update(r.value).digest('hex');
      }
      st.rng=(await b.request('peek',{addr:0x822d9c,type:'u32'})).value;
      return st;
    };
    const before=await snapshot();
    await b.request('hdshot',{path:path.join(dir,`${name}-loaded.bmp`).replaceAll('\\','/')});
    await symbols.write(b,'paused_in_game',0);
    await b.request('speed',{turbo:true});
    await b.request('pause_at',{addr:tickAddr,value:tickTarget+frames});
    await b.request('resume');
    const end=Date.now()+300000;
    do { tick=await symbols.read(b,'tick'); if(tick===tickTarget+frames) break; if(tick>tickTarget+frames) throw Error('simulation overshot'); await sleep(100); } while(Date.now()<end);
    if(tick!==tickTarget+frames) throw Error(`only reached tick ${tick}`);
    const after=await snapshot();
    const result={name,fast,before,after,instance:inst.dir}; results.push(result);
    fs.writeFileSync(path.join(dir,`${name}.json`),JSON.stringify(result,null,2));
    console.log(`${name}: ${frames} actual ticks, money ${after.money}, golfers ${after.golfers_on_course}, records ${after.golfers.slice(0,12)}`);
  } finally {
    await instances.stop(inst.id);
    if(fs.existsSync(inst.log)) fs.copyFileSync(inst.log,path.join(dir,`${name}.log`));
    if(inst.exited!==0) throw Error(`owned game exit ${inst.exited}`);
  }
}
try {
  await run('probe',0);
  await run('original-1',0);
  await run('fast',1);
  await run('original-2',0);
  for(const phase of ['before','after']) for(const other of results.slice(1)) {
    for(const [key,value] of Object.entries(results[0][phase]))
      if(JSON.stringify(value)!==JSON.stringify(other[phase][key])) throw Error(`${phase} ${key} mismatch: original vs ${other.name}`);
  }
  const still=crypto.createHash('sha256').update(fs.readFileSync(save)).digest('hex');
  if(still!==sourceHash) throw Error('source save changed');
  fs.writeFileSync(path.join(dir,'result.json'),JSON.stringify({pass:true,frames,sourceHash,tickTarget,results},null,2));
  console.log('PASS loading A/B: before and after 2400 real simulation ticks identical; repeat-original control identical; source save unchanged; owned exits 0');
} finally { await instances.stopAll(); }

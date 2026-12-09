import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const instances=new Instances(root), sym=new Symbols(root+'/data/symbols.json');
const save=process.env.CLOTHING_SAVE||path.join(root,'game/Saved Games/Christmas Pines Safe Test.sve');
const art=process.env.CLOTHING_ART||'original', label=process.env.CLOTHING_LABEL||art;
const hash=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const sourceHash=hash(save), evidence=root+'/evidence/clothing';fs.mkdirSync(evidence,{recursive:true});
let inst;
const results={art,save,sourceHash,source:hash(root+'/port/src/port/golf/clothing_palette.c'),checks:[],captures:[]};
try {
 inst=await instances.launch({exe:process.env.CLOTHING_EXE,gameDir:process.env.SIMGOLF_QA_GAME||path.join(root,'build/native_run/game'),waitMs:180000,
  mods:`[ui]\nfrontend=original\nhud=original\n[gameplay]\nspeed=1\n[fixes]\nclothing_palette=0\n`,
  env:{SIMGOLF_MAP_SCALE:'10',SIMGOLF_MUTE:'1',SIMGOLF_DIALOGS:'original',SIMGOLF_ART_DEFAULT:art,SIMGOLF_DISPLAY:process.env.CLOTHING_DISPLAY||'fps=60;vsync=0;render=800x600'}});
 const b=inst.bridge,ui=new UI(inst,sym);
 const peek=async(addr,type='u32',args={})=>(await b.request('peek',{addr,type,...args})).value;
 const call=async(addr,args)=>(await b.request('call',{addr,args})).result;
 await instances.waitTitle(inst);await ui.load(save);await b.request('pause');
 const golfers=(await sym.read(b,'golfers')).filter(g=>g.profile>=0&&g.profile<76);
 assert(golfers.length>=10);
 const check=async(g,expectFixed=true)=>{
  await call(0x462020,[g.slot]);
  const gender=await b.request('call',{addr:0x46c940,args:[g.slot]});
  const male=Number(gender.result??gender.value??gender.return??0)!==0;
  const rec=0x4d6088+g.profile*560, values=await peek(rec+0x23,'u8',{count:6});
  const edited=await peek(rec+0x2c), type=await peek(0x5794d0+g.slot*256,'u8');
  const pal=await peek(0x81ca14);assert(pal);
  const readColors=async(object,first,count)=>await peek(object+0xc+first*4,'u8',{count:count*4});
  const offset=male?0:139;
  let mismatches=0;
  for(const [first,count,selector] of [[0,20,values[1]],[20,20,values[2]],[40,20,values[4]],[60,20,values[0]&15]]) {
   const source=await peek(0x81ca6c+(selector+offset)*88);assert(source);
   const actual=await readColors(pal,first,count),expected=await readColors(source,first,count);
   for(let i=0;i<count;i++){
    if(JSON.stringify(actual.slice(i*4,i*4+3))!==JSON.stringify(expected.slice(i*4,i*4+3)))mismatches++;
    if(expectFixed)assert.deepEqual(actual.slice(i*4,i*4+3),expected.slice(i*4,i*4+3),`slot ${g.slot} palette ${first+i}`);
   }
  }
  return {...g,male,values,edited,type,gender,mismatches};
 };
 results.baseline=[];for(const g of golfers)results.baseline.push(await check(g,false));
 assert(results.baseline.reduce((n,g)=>n+g.mismatches,0)>0,'legacy composer must reproduce wrong colors');
 const target=golfers.find(g=>g.profile===3)||golfers[3];
 // Move only the inspection camera in the isolated process. Save stays untouched.
 await sym.write(b,'camera_tile_x',Math.floor(target.x/1024));await sym.write(b,'camera_tile_y',Math.floor(target.y/1024));
 await b.request('poke',{addr:0x4c2844,type:'i32',value:8});
 await b.request('move',{x:30,y:250});
 const capture=async(name)=>{
  await b.request('resume');await new Promise(r=>setTimeout(r,1200));await b.request('pause');
  const p=`evidence/clothing/${label}-${name}.png`;await instances.screenshot(inst,p,0);results.captures.push(p);
  const hd=`evidence/clothing/${label}-${name}-hd.png`;await instances.screenshot(inst,hd,0,true);results.captures.push(hd);
 };
 await b.request('mods_set',{key:'fixes.clothing_palette',value:'0'});await capture('before');
 await b.request('mods_set',{key:'fixes.clothing_palette',value:'1'});
 for(const g of [...golfers,...golfers.slice().reverse()])results.checks.push(await check(g));
 const ordinary=results.checks.slice(0,golfers.length);assert(new Set(ordinary.map(g=>g.values[1])).size>=4);
 await capture('after');
 // Continue actual simulation with the corrected composer, then inspect again.
 await b.request('resume');await new Promise(r=>setTimeout(r,6000));await b.request('pause');
 await instances.screenshot(inst,`evidence/clothing/${label}-later.png`,0);
 results.later=await check(target);
 assert.equal(hash(save),sourceHash);results.sourceUnchanged=true;
 results.exeHash=hash(process.env.CLOTHING_EXE||root+'/build/native/golf.exe');
 fs.copyFileSync(inst.log,evidence+`/${label}.log`);
 results.exit=await instances.stop(inst.id);inst=null;assert.equal(results.exit.exit,0);
 results.passed=true;fs.writeFileSync(evidence+`/${label}.json`,JSON.stringify(results,null,2));
 console.log('PASS',label,results.checks.length,'actual palette compositions, all 80 clothing RGB entries per golfer, forward/reverse order, live A/B captures, unchanged supplied save, exit0');
}catch(e){results.error=String(e);fs.writeFileSync(evidence+`/${label}-failure.json`,JSON.stringify(results,null,2));throw e;}
finally{if(inst)await instances.stopAll();}

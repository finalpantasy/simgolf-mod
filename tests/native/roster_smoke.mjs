// First current-build check of actual profile rendering and legacy save loading.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const out=path.resolve(root,process.env.ROSTER_SMOKE_OUT||'build/roster-smoke');fs.mkdirSync(out,{recursive:true});
const instances=new Instances(root),symbols=new Symbols(path.join(root,'data/symbols.json'));
const result={checks:[],screens:[]};let inst;
const check=(ok,label)=>{result.checks.push({ok,label});console.log((ok?'PASS ':'FAIL ')+label);if(!ok)throw Error(label);};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const wait=async(fn,ms=15000)=>{let end=Date.now()+ms;while(Date.now()<end){if(await fn())return true;await sleep(100);}return false;};
try {
 inst=await instances.launch({exe:process.env.ROSTER_SMOKE_EXE,gameDir:process.env.ROSTER_SMOKE_GAME||path.join(root,'build/native_run/game'),mods:process.env.ROSTER_SMOKE_MODS,env:{SIMGOLF_FRONTEND:'original',SIMGOLF_DIALOGS:'frosted_mint',SIMGOLF_REPORTS_LOG:'1',SIMGOLF_GOLFERS_LOG:'1',SIMGOLF_PORTRAITS_LOG:'1',...(process.env.ROSTER_SMOKE_PACKAGE_ART==='1'?{}:{SIMGOLF_PORTRAITS_DIR:path.join(root,'art_local/portraits/new-roster-20261015')}),SIMGOLF_DISPLAY:'display=windowed;window=1920x1080;fps=60'}});
 const B=inst.bridge,ui=new UI(inst,symbols);await instances.waitTitle(inst);
 await ui.load('F:/dev/simgolf/game/Saved Games/Showcase Resort.sve');
 const base=(await B.request('peek',{addr:0x4d6088,type:'u32'})).addr;
 result.people_base=base;
 const read=async(addr,type='u32',len=64)=>(await B.request('peek',{addr,type,len})).value;
 check(base!==0x4d6088,'identity storage relocated');
 for(const [id,name] of [[0,'Mabel Crumb'],[24,'Pip Sparks'],[25,'Ada Fairway'],[44,'Serena Volley']])
  check(await read(base+(84+id)*560+16,'str',16)===name,'legacy save gains '+name+' without replacing its original cast');
 for(const id of [0,12,25]) {
  const profile=84+id;let mark=instances.tail(inst,100000).length;
  await B.request('call',{addr:0x4385d0,args:[profile,0x98],async:1});
  check(await wait(()=>instances.tail(inst,100000).slice(mark).includes('portrait: profile '+profile+' ')),'actual new profile '+profile+' renders');
  await sleep(300);const logs=instances.tail(inst,100000);const line=logs.split('\n').filter(s=>s.includes('portrait: profile '+profile+' ')).pop();
  check(line.includes('replacement 1'),'new profile '+profile+' uses its generated portrait');
  const shot=await instances.screenshot(inst,path.join(out,'profile-'+profile+'.png'),2,true);result.screens.push(shot.path);
  await B.request('key',{name:'Escape'});await sleep(400);
 }
 result.pass=true;
} catch(error) {result.pass=false;result.error=String(error);console.error(error);process.exitCode=1;}
finally {
 if(inst){fs.writeFileSync(path.join(out,'game.log'),instances.tail(inst,100000));try{await inst.bridge.request('quit',{code:0},3000);}catch{} const until=Date.now()+25000;while(inst.exited===null&&Date.now()<until)await sleep(100);result.stop=await instances.stop(inst.id);if(result.stop.exit!==0){result.pass=false;result.error='owned game did not exit0';process.exitCode=1;}}
 fs.writeFileSync(path.join(out,'result.json'),JSON.stringify(result,null,2));
}

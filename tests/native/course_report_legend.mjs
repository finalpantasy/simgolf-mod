// Real Course Report input on a new course and a populated save.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
if(!process.env.GAMELOCK_SLOT)throw Error('Shared game lease required');
const root=path.resolve(import.meta.dirname,'../..');
const out=path.join(root,'build/issue75/course-report-legend');
fs.mkdirSync(out,{recursive:true});
const I=new Instances(root),S=new Symbols(path.join(root,'data/symbols.json'));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const checks=[];
const check=(ok,message)=>{checks.push({ok:!!ok,message});console.log(`${ok?'PASS':'FAIL'} ${message}`);if(!ok)throw Error(message);};
const timer=setTimeout(async()=>{await I.stopAll();process.exit(1)},240000);
let inst;
try {
  for(const fixture of ['new','populated']){
    inst=await I.launch({env:{SIMGOLF_FRONTEND:'original',SIMGOLF_REPORTS:'frosted_mint',
      SIMGOLF_DIALOGS:'original',SIMGOLF_REPORTS_LOG:'1',SIMGOLF_SEED:'12345',
      SIMGOLF_DISPLAY:'display=windowed;window=1920x1080'}});
    const B=inst.bridge,ui=new UI(inst,S);
    await I.waitTitle(inst);
    if(fixture==='new')await ui.newGame('sandbox');
    else await ui.load(path.join(I.gameDir(),'Saved Games/Showcase Resort.sve'));
    await B.request('key',{name:'Return'});await sleep(500);
    await S.write(B,'paused_in_game',1);
    const cash=await S.read(B,'money');
    const before=fs.readFileSync(inst.log,'utf8').length;
    await B.request('key',{name:'F1'});
    for(let i=0;i<60&&!fs.readFileSync(inst.log,'utf8').slice(before).includes('reports: open 2 native 1');i++)await sleep(200);
    check(fs.readFileSync(inst.log,'utf8').slice(before).includes('reports: open 2 native 1'),`${fixture}: F1 opens native Course Report`);
    await I.screenshot(inst,path.join(out,fixture+'.png'),3,true);
    // The original report has an opening input delay.
    await sleep(1800);
    await B.request('key',{name:'Escape'});
    for(let i=0;i<50&&(await B.request('ping')).modal;i++)await sleep(200);
    check(!(await B.request('ping')).modal,`${fixture}: Escape returns control to course`);
    check(await S.read(B,'money')===cash,`${fixture}: report navigation preserves cash`);
    fs.copyFileSync(inst.log,path.join(out,fixture+'.log'));
    check((await I.stop(inst.id)).exit===0,`${fixture}: clean exit`);inst=null;
  }
} finally {
  clearTimeout(timer);await I.stopAll();
  fs.writeFileSync(path.join(out,'result.json'),JSON.stringify({
    exe:crypto.createHash('sha256').update(fs.readFileSync(path.join(root,'build/native/golf.exe'))).digest('hex'),
    checks,visual_review_required:true},null,2));
}

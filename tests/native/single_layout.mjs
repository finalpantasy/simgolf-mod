// One supported course layout: actual stale-setting, tray, Rotate and Options controls.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import crypto from 'node:crypto';
const root=path.resolve(import.meta.dirname,'../..');
const lib=f=>import(pathToFileURL(path.join(root,'tools/mcp/simgolf/lib',f)).href);
const {Instances}=await lib('instances.js');
const {Symbols}=await lib('symbols.js');
const {UI}=await lib('ui.js');
if(!process.env.GAMELOCK_SLOT)throw Error('Shared game lock required');
const label=process.argv[2]||'candidate-1080';
const four=label.includes('4k');
const ev=path.join(root,'evidence/single-layout',label);fs.mkdirSync(ev,{recursive:true});
const I=new Instances(root),S=new Symbols(path.join(root,'data/symbols.json'));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));let inst;
const rows=[];let fail=0;
const check=(ok,msg)=>{rows.push({ok,msg});console.log((ok?'ok   ':'FAIL ')+msg);if(!ok)fail++};
const time=setTimeout(async()=>{await I.stopAll();process.exit(1)},120000);
try{
 inst=await I.launch({mods:`[ui]\nfrontend=original\nhud=frosted_mint\nhud_density=${label.startsWith('baseline')?'jwe':'regular'}\n`,env:{SIMGOLF_MUTE:'1',SIMGOLF_UI_COVERAGE:'1',SIMGOLF_OPTIONS_LOG:'1',SIMGOLF_DISPLAY:four?'display=windowed;window=1920x1080;render=3840x2160':'display=windowed;window=1920x1080'}});
 const B=inst.bridge,ui=new UI(inst,S);
 const peek=(addr,type='i32')=>B.request('peek',{addr,type}).then(r=>r.value);
 const click=async(x,y)=>{await B.request('wclick',{x,y});await sleep(700)};
 const key=async(name)=>{await B.request('key',{name});await sleep(700)};
 const snap=async(name)=>I.screenshot(inst,path.join(ev,name+'.png'),3,true);
 await I.waitTitle(inst);await ui.load(path.join(root,'game/Saved Games/Showcase Resort.sve'));await sleep(1000);
 await click(1808,34);
 check(Number(await S.read(B,'paused_in_game'))===1,'course paused through its real HUD control');
 // Baseline uses the existing selected density; candidate deliberately starts with a stale alternative.
 if(label.startsWith('baseline'))await B.request('mods_set',{key:'ui.hud_density',value:'jwe'});
 await click(36,1044);await click(116,1044);await click(104,980);
 check(Number(await peek(0x4c2854))===7,'selected layout opens Buildings and arms the real Snack Bar tool');
 await snap('tray-open');
 const rot0=Number(await peek(0x5a34f0));
 // The authoritative rotation is also recorded by the normal HUD state log.
 await key('Tab');await snap('after-tab');
 const rot1=Number(await peek(0x5a34f0));
 check(rot1===rot0+1,'Tab rotates the actual armed building');
 await click(411,939);await snap('after-tray-rotate');
 const rot2=Number(await peek(0x5a34f0));
 check(rot2===rot1+1,'the remaining tray Rotate button rotates the actual building');
 check(Number(await peek(0x4c2854))===7,'Tab and tray Rotate retain the armed building tool');
 await click(36,1044);await snap('tray-collapsed');
 check(Number(await peek(0x4c2854))===7,'collapsing the tray retains the armed building');
 await key('Tab');await snap('collapsed-after-tab');
 check(Number(await peek(0x5a34f0))===rot2+1,'Tab still rotates while the building tray is collapsed');
 await click(36,1044);await snap('bar-reopened');
 await click(116,1044);await snap('tray-reopened');
 check(Number(await peek(0x4c2854))===7,'reopening the Buildings tray retains placement');
 // The gameplay/UI tab must no longer expose either removed course-layout selector.
 await key('F12');await sleep(1200);
 let layout=fs.readFileSync(inst.log,'utf8').split(/\r?\n/).filter(x=>x.startsWith('options: layout ')&&x.endsWith(' end')).at(-1)||'';
 const gameplay=/ tab1 ([0-9.-]+),([0-9.-]+)/.exec(layout);
 check(!!gameplay,'the real Options page exposes its Gameplay tab');
 if(!gameplay)throw Error('Gameplay tab not logged');
 await click(Number(gameplay[1])/(four?2:1),Number(gameplay[2])/(four?2:1));
 await snap('options-gameplay');
 await B.request('wwheel',{x:1200,y:700,n:-6});await sleep(900);
 await snap('options-layout-section');
 // Full options.sh will exercise all existing unrelated settings and persistence assertions.
 const log=fs.readFileSync(inst.log,'utf8');
 fs.writeFileSync(path.join(ev,'result.json'),JSON.stringify({label,native_sha256:crypto.createHash('sha256').update(fs.readFileSync(path.join(root,'build/native/golf.exe'))).digest('hex'),checks:rows,failures:fail},null,2));
 fs.writeFileSync(path.join(ev,'runtime.log'),log);
 if(fail)process.exitCode=1;else console.log('PASS: selected layout and actual building controls captured');
}catch(e){console.log('FAIL: '+e.stack);process.exitCode=1}
finally{clearTimeout(time);if(inst)fs.copyFileSync(inst.log,path.join(ev,'runtime.log'));await I.stopAll()}

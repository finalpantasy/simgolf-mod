import fs from 'node:fs';import path from 'node:path';import {pathToFileURL} from 'node:url';
const root=path.resolve(import.meta.dirname,'../..'),out=path.join(root,'evidence/history-paths');fs.mkdirSync(out,{recursive:true});
const lib=async f=>import(pathToFileURL(path.join(root,'tools/mcp/simgolf/lib',f)).href);
const {Instances}=await lib('instances.js'),{Symbols}=await lib('symbols.js'),{UI}=await lib('ui.js');
if(!process.env.GAMELOCK_SLOT)throw Error('Machine game lock required');
const instances=new Instances(root),sleep=ms=>new Promise(r=>setTimeout(r,ms));let inst,n=0;
const check=(v,s)=>{console.log(`${v?'PASS':'FAIL'}: ${s}`);if(!v)throw Error(s);n++};
const wd=setTimeout(async()=>{await instances.stopAll();process.exit(1)},250000);
try{for(const [w,h] of [[1920,1080],[3840,2160]]){
 const k=h/1080;inst=await instances.launch({env:{SIMGOLF_DISPLAY:`display=windowed;window=${w}x${h};vsync=0;fps=60`,SIMGOLF_PATHS_LOG:'1'}});
 const B=inst.bridge,S=new Symbols(path.join(root,'data/symbols.json')),ui=new UI(inst,S);
 await instances.waitTitle(inst);await ui.load(path.join(root,'game/Saved Games/Showcase Resort.sve'));await S.write(B,'paused_in_game',1);
 const log=()=>fs.readFileSync(inst.log,'utf8'),pv=()=>log().split(/\r?\n/).filter(l=>/^paths: frame/.test(l)).at(-1)||'';
 const click=async(x,y)=>{await B.request('wmove',{x:Math.round(x*k),y:Math.round(y*k)});await sleep(100);await B.request('wclick',{x:Math.round(x*k),y:Math.round(y*k)});await sleep(700)};
 const openBuild=async()=>{if(log().split(/\r?\n/).filter(l=>/^hud: bar /.test(l)).at(-1)!=='hud: bar open')await click(36,1044)};
 const shot=name=>instances.screenshot(inst,path.join(out,`${h}-${name}.png`),3,true);
 await sleep(1200);check(/user 0,/.test(pv()),`${h}: path view starts unselected`);
 await shot("collapsed");
 await click(1920-54,234);check(/user 0,/.test(pv()),`${h}: former floating button area leaves path view off`);
 await click(36,1044);await shot("menu-open");
 await click(316,1044);check(/user 1,/.test(pv()),`${h}: Path in the expanded + menu turns the view on`);await shot('button-on');
 // Accepted original posts provide a real overflowing history without advancing the course.
 for(let i=0;i<14;i++){await B.request('poke',{addr:0x51a068,type:'str',value:`History notice ${i}: Keep this complete message readable while the cart path view stays selected.`});await B.request('call',{addr:0x40cb00,args:[0x80004010,1,0xffffffff]})}
 await click(1252,34);check(/hud: history open/.test(log()),`${h}: actual bell opens history`);await shot('history-fixed');
 await click(1920-54,234);check(/user 1,/.test(pv()),`${h}: overlap-area click does not toggle the selected path view`);
 await B.request('wmove',{x:Math.round(1780*k),y:Math.round(320*k)});await B.request('wwheel',{x:Math.round(1780*k),y:Math.round(320*k),n:-3});await sleep(700);await shot('history-scrolled');
 check(/hud: history scroll [1-9][0-9]* of/.test(log()),`${h}: history receives wheel scrolling`);
 await B.request('key',{name:'y'});await sleep(700);check(/user 0,/.test(pv()),`${h}: Y still turns the path view off with history open`);
 await B.request('key',{name:'y'});await sleep(700);check(/user 1,/.test(pv()),`${h}: Y still turns the path view on with history open`);
 await B.request('mods_set',{key:'ui.paths_menu',value:'0'});
 await B.request('mods_set',{key:'fixes.history_paths',value:'0'});await sleep(800);await shot('history-original');
 await click(1920-54,234);check(/user 0,/.test(pv()),`${h}: original switch restores the overlapping button and its input`);
 await B.request('mods_set',{key:'fixes.history_paths',value:'1'});
 await B.request('mods_set',{key:'ui.paths_menu',value:'1'});await sleep(700);
 await B.request('key',{name:'Escape'});await sleep(700);check(/hud: history closed/.test(log()),`${h}: Esc closes history`);
 await openBuild();await click(316,1044);check(/user 1,/.test(pv()),`${h}: + menu Path still turns view on after Esc`);
 await click(1252,34);await sleep(400);await click(1920-41,93);await shot('closed-x');
 check(log().split(/\r?\n/).filter(l=>/^hud: history /.test(l)).at(-1)==='hud: history closed',`${h}: visible X closes history`);
 await openBuild();await click(316,1044);check(/user 0,/.test(pv()),`${h}: + menu Path still turns view off after X`);
 check(!/FATAL|access violation|unhandled exception/i.test(log()),`${h}: no runtime crash`);
 fs.copyFileSync(inst.log,path.join(out,`${h}-runtime.log`));await instances.stop(inst.id);inst=null;
 }console.log(`PASS: ${n} actual history/path input checks`)
}catch(e){console.log('FAIL: '+e.stack);process.exitCode=1}
finally{clearTimeout(wd);if(inst)fs.copyFileSync(inst.log,path.join(out,'failed-runtime.log'));await instances.stopAll()}

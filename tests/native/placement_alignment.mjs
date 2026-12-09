import fs from 'node:fs';import path from 'node:path';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
import {tileToScreen} from '../../tools/mcp/simgolf/lib/tiles.js';
if(!process.env.GAMELOCK_SLOT)throw Error('Machine lock required');
const root=path.resolve(import.meta.dirname,'../..'),out=path.join(root,'evidence/placement-lines');fs.mkdirSync(out,{recursive:true});
const instances=new Instances(root),sleep=ms=>new Promise(r=>setTimeout(r,ms));let inst;const rows=[];
const timer=setTimeout(async()=>{await instances.stopAll();process.exit(1)},120000);
try{
 inst=await instances.launch({mods:'[ui]\nhud=original\npaths=original\n',env:{SIMGOLF_CAMERA_DEBUG:'1',SIMGOLF_DISPLAY:'display=windowed;window=2560x1440;render=2560x1440;ui_scale=auto;vsync=0;fps=60'}});
 const B=inst.bridge,S=new Symbols(path.join(root,'data/symbols.json')),ui=new UI(inst,S);
 const pk=(addr,type='i32')=>B.request('peek',{addr,type}).then(r=>r.value),po=(addr,value,type='i32')=>B.request('poke',{addr,type,value});
 await instances.waitTitle(inst);const save=process.argv[2]||path.join(root,'build/staff-large-map-fixture.sve');
 if(!fs.existsSync(save))throw Error('158-tile fixture missing: pass its save path');
 await ui.load(save);
 await po(0x4c2ba0,84);await po(0x4c2ba4,68);await S.write(B,'paused_in_game',1);await sleep(1500);
 await B.request('drag',{x:600,y:350,x2:613,y2:357,button:'middle',step_px:4});await sleep(1200);
 const t=await tileToScreen(S,B,85,66);if(!t.screen)throw Error('Actual known course tile not projected');
 await B.request('wmove',{x:t.screen[0]*2,y:t.screen[1]*2});await sleep(300);
 await po(0x567afc,0);await po(0x55e924,1);await po(0x55e928,0);
 for(const tool of [0,4]){
  for(const fix of [0,1]){
   await B.request('mods_set',{key:'fixes.placement_lines',value:String(fix)});
   await po(0x56a514,0);await po(0x4c2854,tool);await sleep(700);
   if(await pk(0x4c2854)!==tool)throw Error(`Actual tool ${tool} did not remain armed`);
   const row={tool,fix,tile:[await pk(0x543d08),await pk(0x543d0c)],center:t.screen,offset:[13,7],zoom:await pk(0x4c2844),name:await pk(0x51a068,'str')};rows.push(row);console.log(JSON.stringify(row));
   await instances.screenshot(inst,path.join(out,`tool${tool}-fix${fix}-canvas.png`),3,false);
   await instances.screenshot(inst,path.join(out,`tool${tool}-fix${fix}-hd.png`),3,true);
  }
 }
 await po(0x4c2854,-1);await sleep(700);await instances.screenshot(inst,path.join(out,'plain-canvas.png'),3,false);
 fs.writeFileSync(path.join(out,'rows.json'),JSON.stringify(rows,null,2));console.log('PASS: actual path and Sundial previews captured with original/fixed line transforms');
}catch(e){console.log('FAIL: '+e.stack);process.exitCode=1}
finally{clearTimeout(timer);if(inst)fs.copyFileSync(inst.log,path.join(out,'runtime.log'));await instances.stopAll()}

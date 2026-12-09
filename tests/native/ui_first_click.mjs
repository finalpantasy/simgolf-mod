// Real window clicks after placement, with optional drag input on and off.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
const {makeTools}=await import(process.env.SIMGOLF_TEST_TOOLS||'../../tools/mcp/simgolf/lib/tools.js');
const root=path.resolve(import.meta.dirname,'../..'),out=path.join(root,'build/ui-first-click');
// The integrated speed control reserves 66 pixels at the right of the bar.
const topShift=fs.readFileSync(path.join(root,'port/src/port/ui/ui_hud.c'),'utf8').includes('"hud.speedcycle"')?66:0;
fs.mkdirSync(out,{recursive:true});
const {defs,instances}=makeTools(root);
const call=async(n,a={})=>{
 const r=await defs[n].run(a);assert(!r.isError,JSON.stringify(r));
 return JSON.parse(r.content.filter(v=>v.type==='text').map(v=>v.text).join('\n'));
};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const identity=Object.fromEntries(['build/native/golf.exe','port/src/port/win32.c','port/src/port/golf/place_drag.c',
 'port/src/port/ui/ui_hit.c','port/src/port/ui/ui_kit.c','port/src/port/ui/ui_hud.c','port/src/port/hud_frosted.c','tests/native/ui_first_click.mjs']
 .map(p=>[p,crypto.createHash('sha256').update(fs.readFileSync(path.join(root,p))).digest('hex')]));
let active;
try {
 for(const drag of [0,1]) {
  active=(await call('launch',{game_dir:path.join(root,'build/native_run/game'),mods:`[ui]\ndrag_placement=${drag}\n`,
   env:{SIMGOLF_SEED:'2',SIMGOLF_DIALOGS:'frosted_mint',SIMGOLF_DISPLAY:'display=windowed;window=1920x1080;render=1920x1080;vsync=0;fps=60'}})).instance;
  await call('new_game',{instance:active,mode:'standard'});
  const inst=instances.get(active),b=inst.bridge;
  const set=(name,value)=>call('set_state',{instance:active,name,value});
  const state=async()=>({...await call('get_state',{instance:active,names:['tool_terrain','tool_building','dock_mode','paused_in_game','money','map_tiles','camera_tile_x','camera_tile_y','map_width']}),
    elevation:(await b.request('peek',{addr:0x55e928,type:'i32'})).value});
  const click=async(x,y)=>{
   await b.request('wclick',{x,y});
   // wclick queues window events; this following action waits for that queue.
   await b.request('move',{x:600,y:300});await sleep(350);
  };
  const checks=[];
  const expect=async(predicate,label)=>{
   let s;const end=Date.now()+5000;
   do{s=await state();if(await predicate(s)){checks.push(label);console.log(`PASS drag=${drag}: ${label}`);return s;}await sleep(100);}while(Date.now()<end);
   assert.fail(label+' '+JSON.stringify({tool:s.tool_terrain,dock:s.dock_mode,paused:s.paused_in_game}));
  };
  await set('paused_in_game',1);await set('money',100000);
  await set('dock_mode',0);await set('tool_building',-1);await set('tool_terrain',2);
  await b.request('poke',{addr:0x56a514,type:'i32',value:0});await sleep(300);
  const initial=await state(),canvas=await b.request('ping');
  const p=(await call('tile_to_screen',{instance:active,tx:initial.camera_tile_x,ty:initial.camera_tile_y})).screen;
  assert(p);
  const place=async(t)=>{
   const q=(await call('tile_to_screen',{instance:active,tx:initial.camera_tile_x,ty:initial.camera_tile_y})).screen;
   assert(q);await click(Math.round(q[0]*1920/canvas.canvas_w),Math.round(q[1]*1080/canvas.canvas_h));
   await expect(s=>s.map_tiles[initial.camera_tile_x*initial.map_width+initial.camera_tile_y]===t,`real window tile placement ${t}`);
  };
  await place(2);
  const before=fs.readFileSync(inst.log,'utf8').length;
  await click(36,1044);
  await call('screenshot',{instance:active,hd:true,save_as:`build/ui-first-click/menu-${drag}.png`});
  const log=fs.readFileSync(inst.log,'utf8').slice(before);
  fs.copyFileSync(inst.log,path.join(out,`game-${drag}.log`));
  assert(log.includes('hud: bar open'),`drag=${drag}: first Build click after placement must open the bar`);
  console.log(`PASS drag=${drag}: first Build click after real window placement`);
  await click(75,1044);
  await call('screenshot',{instance:active,hd:true,save_as:`build/ui-first-click/course-${drag}.png`});
  for(let i=0;i<3;i++) {
   await place(2);const cash=(await state()).money;
   await click(285,939);await click(49,982);
   await expect(s=>s.tool_terrain===7,'one-click Hazards tab and sand trap selection');
   assert.equal((await state()).money,cash,'switching tools must not spend money');
   if(i===0)await call('screenshot',{instance:active,hd:true,save_as:`build/ui-first-click/hazards-${drag}.png`});
   await place(7);const sandCash=(await state()).money;
   await click(210,939);await click(49,982);
   await expect(s=>s.tool_terrain===2,'one-click Fairway tab and tool selection');
   assert.equal((await state()).money,sandCash,'switching tools must not place a tile');
  }
  await place(2);
  let mark=fs.readFileSync(inst.log,'utf8').length;
  await click(1408-topShift,34);
  assert(fs.readFileSync(inst.log,'utf8').slice(mark).includes('hud: history open'),'first history click must open it');
  checks.push('one-click history after placement');await click(1408-topShift,34);
  await place(2);await click(1830-topShift,34);await expect(s=>s.paused_in_game===0,'one-click Play after placement');
  await click(1875-topShift,34);await expect(s=>s.paused_in_game===1,'one-click Pause');
  for(const [button,label] of [[115,'Buildings'],[155,'Landscape'],[195,'People']]) {
   await place(2);await click(button,1044);
   await expect(s=>label==='People'?s.dock_mode>=2&&s.dock_mode<=4:s.dock_mode===1&&s.elevation===(label==='Landscape'?1:0),`one-click ${label} category after placement`);
   await click(75,1044);await expect(s=>s.dock_mode===0,'return to Course');
   await click(210,939);await click(49,982);await expect(s=>s.tool_terrain===2,'select Fairway for next placement');
  }
  await place(2);const peek=async a=>(await b.request('peek',{addr:a,type:'i32'})).value;
  const rot=await peek(0x5685f4);await click(1887,1046);
  await expect(async()=>await peek(0x5685f4)!==rot,'one-click camera rotation after placement');
  await place(2);await click(1823,1046);
  await expect(async()=>await peek(0x5a34e8)===2,'one-click Zoom out after placement');
  await click(1791,1046);await expect(async()=>await peek(0x5a34e8)===4,'one-click Zoom in');
  await click(210,939);await click(49,982);await expect(s=>s.tool_terrain===2,'reselect Fairway after zoom');
  await place(2);await click(275,1044);
  await call('screenshot',{instance:active,hd:true,save_as:`build/ui-first-click/action-menu-${drag}.png`});
  fs.copyFileSync(inst.log,path.join(out,`game-${drag}.log`));
  fs.writeFileSync(path.join(out,`result-${drag}.json`),JSON.stringify({identity,drag,dialogs:'frosted_mint',first_build_click:true,checks,action_menu_capture:true},null,2));
  await call('stop',{instance:active});active=null;
 }
} finally {
 if(active){fs.copyFileSync(instances.get(active).log,path.join(out,'failure.log'));await call('stop',{instance:active});}
 await instances.stopAll();
}

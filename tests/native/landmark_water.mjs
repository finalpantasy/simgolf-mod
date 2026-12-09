// Hidden native reproduction: a Buddha on water, raised through real '=' input.
// Tool choices, camera and sandbox funds are fixture setup. Terrain placement,
// elevation, saving and loading use the original input paths. Shared lease required.
import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
import {tileToScreen} from '../../tools/mcp/simgolf/lib/tiles.js';
if(!process.env.GAMELOCK_SLOT)throw Error('Shared game lease required');
const root=process.cwd(),four=process.argv[2]==='4k';
const out=path.join(root,'build/landmark-water',four?'4k':'1080');fs.mkdirSync(out,{recursive:true});
const art=process.env.SIMGOLF_CLIFF_ART_DIR||'F:/dev/simgolf/art_local/upscaled';
const I=new Instances(root),S=new Symbols(path.join(root,'data/symbols.json'));
const wait=ms=>new Promise(r=>setTimeout(r,ms)),receipt={checks:[],centers:{}};let g;
const check=(ok,msg)=>{receipt.checks.push({ok,msg});console.log((ok?'PASS ':'FAIL ')+msg);assert(ok,msg);};
try{
 const reset=path.join(out,'reset-request');
 const env={SIMGOLF_FRONTEND:'original',SIMGOLF_DIALOGS:'original',SIMGOLF_SEED:'12345',
  SIMGOLF_ART_DEFAULT:'upscaled',SIMGOLF_TEST_GRAPHICS_RESET_FILE:reset,
  SIMGOLF_DISPLAY:`display=windowed;window=1920x1080;${four?'render=3840x2160;':''}fps=60;art=upscaled;art_cache_mb=256;art_dir=${art}`};
 g=await I.launch({env});
 let B=g.bridge,ui=new UI(g,S);const poke=(addr,value)=>B.request('poke',{addr,type:'i32',value});
 await I.waitTitle(g);await ui.newGame('sandbox');await B.request('key',{name:'Return'});await wait(1800);
 await S.write(B,'paused_in_game',0);await wait(1500);await S.write(B,'paused_in_game',1);
 check((await S.read(B,'tick'))>0,'procedural generation has ended before elevation fixture');
 await S.write(B,'money',1000000);const x=20,y=20;
 await S.write(B,'camera_tile_x',x);await S.write(B,'camera_tile_y',y);
 const click=async(tx,ty)=>{const p=await tileToScreen(S,B,tx,ty);assert(p.clickable);await B.request('move',{x:p.screen[0],y:p.screen[1]});await wait(150);await B.request('click',{x:p.screen[0],y:p.screen[1]});await wait(250);};
 await S.write(B,'dock_mode',0);await S.write(B,'tool_terrain',17);await S.write(B,'tool_building',-1);await poke(0x55e928,0);await wait(700);
 for(let dx=-2;dx<=2;dx++)for(let dy=-2;dy<=2;dy++)await click(x+dx,y+dy);
 await poke(0x55e924,1);await S.write(B,'tool_terrain',-1);await S.write(B,'tool_building',4);await poke(0x56a514,8);await wait(600);await click(x,y);
 await S.write(B,'paused_in_game',0);await wait(3000);await S.write(B,'paused_in_game',1);
 check((await S.read(B,'map_tiles'))[x*50+y]===22,'original landmark placement creates its foundation on water');
 let grid=await B.request('grid');const base=addr=>grid.arrays.find(a=>a.addr===addr).base;
 const height=()=>B.request('peek',{addr:base(0x5a4998)+x*51+y,type:'u8'}).then(r=>r.value);
 const before=await height();
 await S.write(B,'tool_building',-1);await S.write(B,'dock_mode',1);await poke(0x55e928,1);await S.write(B,'tool_elevation',0);await wait(400);
 const p=await tileToScreen(S,B,x,y);await B.request('move',{x:p.screen[0],y:p.screen[1]});await wait(300);
 for(let i=0;i<4;i++){await B.request('key',{name:'='});await B.request('text',{text:'='});await wait(500);}
 check(await height()===before+4,'four real elevation keys raise the selected foundation corner four steps');
 await poke(0x55e928,0);await S.write(B,'dock_mode',5);await wait(500);
 async function capture(label,rot,modes){
  await poke(0x5685f4,rot);await wait(700);
  for(const mode of modes){
   await B.request('mods_set',{key:'display.water',value:mode==='original'?'original':'hd'});
   await B.request('mods_set',{key:'fixes.water_occlusion',value:mode==='off'?'0':'1'});await wait(700);
   const pos=await tileToScreen(S,B,x,y),file=path.join(out,`${label}-${mode}.png`);
   await I.screenshot(g,file,3,true);const png=fs.readFileSync(file),ping=await B.request('ping');
   receipt.centers[label]={x:pos.screen[0]*png.readUInt32BE(16)/ping.canvas_w,y:pos.screen[1]*png.readUInt32BE(20)/ping.canvas_h,scale:png.readUInt32BE(16)/ping.canvas_w};
   check(png.readUInt32BE(16)===(four?3840:1920),`${label} ${mode} has the intended render resolution`);
  }
 }
 for(const rot of [0,2,4,6])await capture('rot'+rot,rot,['original','off','on']);
 const saved=await ui.save('Landmark Water Regression'),raised=await height();
 fs.copyFileSync(g.log,path.join(out,'authored-runtime.log'));
 await I.stop(g.id);g=await I.launch({env});B=g.bridge;ui=new UI(g,S);
 await I.waitTitle(g);await ui.load(saved.saved);await B.request('key',{name:'Return'});await wait(1000);await S.write(B,'paused_in_game',1);
 grid=await B.request('grid');
 check(await height()===raised,'original save and reload preserve the authored corner height');
 check((await S.read(B,'map_tiles'))[x*50+y]===22,'original save and reload preserve the landmark foundation');
 await capture('reloaded',0,['original','on']);
 const text=()=>fs.readFileSync(g.log,'utf8'),n=(text().match(/graphics resources recovered/g)||[]).length;
 fs.writeFileSync(reset,'reset');for(let i=0;i<100&&(text().match(/graphics resources recovered/g)||[]).length===n;i++)await wait(100);
 check((text().match(/graphics resources recovered/g)||[]).length>n,'the visible cliff scene recovers from a graphics reset');
 await capture('recovered',0,['original','on']);
 check(!/FATAL|Unhandled exception/i.test(text()),'the run has no fatal error');
 fs.copyFileSync(g.log,path.join(out,'runtime.log'));receipt.instance=I.describe(g);
}finally{fs.writeFileSync(path.join(out,'result.json'),JSON.stringify(receipt,null,2));await I.stopAll();}

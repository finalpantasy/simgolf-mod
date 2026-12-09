// Rendering fixture in the real native game. Input/economy is separately
// proved by SIMGOLF_JOINED_POT_TEST=1 drag_placement.mjs.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
const toolsUrl=new URL(process.env.SIMGOLF_TEST_TOOLS||'../../tools/mcp/simgolf/lib/tools.js',import.meta.url);
const {makeTools}=await import(toolsUrl);
const {UI}=await import(new URL('./ui.js',toolsUrl));
// Review saves may be paused. A populated course is sufficient here.
UI.prototype.waitCourse=async function() {
 const started=Date.now();
 while(Date.now()-started<60000) {
  if(!(await this.onTitle()) && (await this.symbols.read(this.b,'map_tiles')).filter(v=>v!==0).length>100)return Date.now()-started;
  await new Promise(r=>setTimeout(r,200));
 }
 throw Error('Fixture course did not load');
};
const preview=process.env.SIMGOLF_POT_PREVIEW==='1';
const reference=process.env.SIMGOLF_POT_REFERENCE==='1';
const root=path.resolve(import.meta.dirname,'../..'),out=path.join(root,'build/joined-pot',reference?'original-sand-reference':preview?'natural-preview':'native');
fs.mkdirSync(out,{recursive:true});
const {defs,instances}=makeTools(root);
const call=async(n,a={})=>{
 const r=await defs[n].run(a);if(r.isError)throw Error(JSON.stringify(r));
 return JSON.parse(r.content.filter(c=>c.type==='text').map(c=>c.text).join('\n'));
};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const rows=[];let active;
const launch=async(vanilla=false)=>{
 active=(await call('launch',{game_dir:path.join(root,'build/native_run/game'),
  mods:'[ui]\nhud=original\ndrag_placement=1\n[terrain]\njoined_pot_bunkers=1\n',
  env:{SIMGOLF_SEED:'2',SIMGOLF_PROFILE:vanilla?'vanilla':'default',SIMGOLF_NO_MODS:vanilla?'1':'0',SIMGOLF_DISPLAY:'render=1280x720;vsync=0;fps=60',SIMGOLF_DIALOGS:'original',SIMGOLF_ART_DEFAULT:'original'}})).instance;
 return instances.get(active).bridge;
};
const set=(name,value,index)=>call('set_state',{instance:active,name,value,index});
const state=()=>call('get_state',{instance:active,names:['map_tiles','tile_flags','money','theme']});
const mod=value=>call('mods_set',{instance:active,key:'terrain.joined_pot_bunkers',value:String(value)});
const shot=name=>call('screenshot',{instance:active,hd:true,save_as:path.join(out,name+'.png')});
let saved,expected;
try {
 for(const theme of (preview?[0]:[0,1,2,3])) {
 let b=await launch();
 const source=['Water Theme Parkland.sve','Water Theme Desert.sve','Showcase Resort.sve','Water Theme Links.sve'][theme];
 await call('load_game',{instance:active,name:path.join(root,'build/joined-pot/fixtures',source)});
 await set('paused_in_game',1);await set('tool_building',-1);await set('tool_terrain',-1);
 assert.equal((await state()).theme,theme,'fixture must load its actual course theme and sprites');
 await set('camera_tile_x',25);await set('camera_tile_y',theme===2?29:25);
 const s=await call('get_state',{instance:active,names:['camera_tile_x','camera_tile_y','map_width']});
 const cx=s.camera_tile_x,cy=s.camera_tile_y,w=s.map_width;
 const put=async(x,y,type)=>{
  await set('map_tiles',type,(cx+x)*w+cy+y);await set('tile_flags',0,(cx+x)*w+cy+y);
 };
 // Deterministic footprint fixture. This is not input-placement evidence.
 for(let x=-5;x<=5;x++)for(let y=-5;y<=4;y++)await put(x,y,4);
 const pots=[[-4,-4],[-2,-4],[-1,-4],[0,-4],[-2,-3],[-1,-3],[0,-3],
  [2,-4],[3,-4],[4,-4],[2,-3],[2,-2],
  [-3,0],[-2,0],[-1,0],[-3,1],[-1,1],[-3,2],[-2,2],[-1,2],[2,1],[3,2]];
 for(const [x,y] of pots)await put(x,y,reference?7:9);
 const rebuild=async()=>{
  await b.request('call',{addr:0x449520,args:[]});
  await b.request('move',{x:100,y:650});
  // Count rendered frames and freeze between captures. A wall-clock delay
  // can leave original tile bookkeeping pending on a busy machine.
  await b.request('step',{frames:3},120000);
 };
  for(const rotation of (preview?[0,2]:[0,2,4,6])) {
   await b.request('poke',{addr:0x5685f4,type:'i32',value:rotation});
   await mod(1);await rebuild();const before=await state();
   await shot(`theme-${theme}-rotation-${rotation}-joined`);
   await mod(0);await rebuild();const after=await state();
   fs.writeFileSync(path.join(out,`state-${theme}-${rotation}.json`),JSON.stringify({before,after}));
   assert.deepEqual(after,before,'render switch cannot change gameplay');
   await shot(`theme-${theme}-rotation-${rotation}-original`);
   const single=await call('tile_to_screen',{instance:active,tx:cx-4,ty:cy-4});
   rows.push({theme,rotation,pot_tiles:pots.length,state_unchanged:true,single_screen:single.screen});
  }
 if(theme!==3 || preview) { await call('stop',{instance:active});active=null;continue; }
 // Repainting a bridge tile splits a footprint immediately, without stale art.
 await mod(1);await put(-1,-4,4);await rebuild();await shot('removed');
 assert.equal((await state()).map_tiles[(cx-1)*w+cy-4],4);
 await put(-1,-4,9);await rebuild();await shot('repainted');
 await b.request('poke',{addr:0x5685f4,type:'i32',value:0});await rebuild();
 expected=await state();
 // Dialog input must run freely after frame-exact rendering captures.
 await b.request('resume');
 const result=await call('save_game',{instance:active,name:'Joined Pots Review'});
 saved=path.join(out,'Joined Pots Review.sve');
 fs.copyFileSync(result.saved,saved);
 for(const suffix of ['.mods.toml','.camera-tiles','.course-lights','.path-styles'])
  if(fs.existsSync(result.saved+suffix))fs.copyFileSync(result.saved+suffix,saved+suffix);
 await call('stop',{instance:active});active=null;
 }
 // Fresh process, then a vanilla process opening the same original-format save.
 for(const vanilla of (preview?[]:[false,true])) {
  await launch(vanilla);await call('load_game',{instance:active,name:saved});await set('paused_in_game',1);
  const got=await state();assert.deepEqual(got.map_tiles,expected.map_tiles,'fresh reload retains every terrain tile');
  assert.equal(got.money,expected.money,'reload retains cash');
  assert.equal(got.theme,expected.theme,'reload retains course theme');
  await shot(vanilla?'vanilla-reload':'joined-reload');
  rows.push({reload:true,vanilla,tiles:got.map_tiles.length,cash:got.money,theme:got.theme});
  await call('stop',{instance:active});active=null;
 }
 const files=['build/native/golf.exe','port/src/platform/terrain_dll.cpp','port/src/platform/joined_pot.h','port/src/platform/terrain_gl.h','port/src/port/golf/place_drag.c'];
 const identity=Object.fromEntries(files.map(f=>[f,crypto.createHash('sha256').update(fs.readFileSync(path.join(root,f))).digest('hex')]));
 fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify({identity,fixture:true,rows,saved,limitations:['Theme/footprint setup uses fixture writes; actual gesture and price evidence is separate.','Player acceptance remains open.']},null,2));
 console.log(preview?'PASS natural-edge preview: Parkland at 0 and 90 degrees':'PASS joined pots native: 4 themes x 4 rotations, state-preserving off switch, removal/repaint, fresh joined and vanilla save reloads');
} finally {await instances.stopAll();}

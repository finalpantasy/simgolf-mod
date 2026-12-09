// Slow batches expose interruptions and overlapping input in the real game.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const {makeTools}=await import(process.env.SIMGOLF_TEST_TOOLS||'../../tools/mcp/simgolf/lib/tools.js');
const root=path.resolve(import.meta.dirname,'../..'),out=path.join(root,'build/issue62');
const {defs,instances}=makeTools(root);
const call=async(n,a={})=>{
 const r=await defs[n].run(a);assert(!r.isError,JSON.stringify(r));
 return JSON.parse(r.content.filter(v=>v.type==='text').map(v=>v.text).join('\n'));
};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let active;
try {
 active=(await call('launch',{game_dir:path.join(root,'build/native_run/game'),
  mods:'[ui]\ndrag_placement=1\ndrag_tiles_per_frame=1\n',
  env:{SIMGOLF_SEED:'2',SIMGOLF_DISPLAY:'render=1280x720;vsync=0;fps=10'}})).instance;
 await call('new_game',{instance:active,mode:'standard'});
 const inst=instances.get(active),b=inst.bridge;
 const set=(name,value)=>call('set_state',{instance:active,name,value});
 const poke=(addr,value)=>b.request('poke',{addr,type:'i32',value});
 const state=()=>call('get_state',{instance:active,names:['money','map_tiles','tile_flags','camera_tile_x','camera_tile_y','map_width']});
 await set('paused_in_game',1);await set('money',1000000);
 await set('dock_mode',0);await set('tool_building',-1);await set('tool_terrain',2);
 await poke(0x56a514,0);await poke(0x4c2844,2);await sleep(800);
 const initial=await state(),x=initial.camera_tile_x,y=initial.camera_tile_y,w=initial.map_width;
 const point=async(x,y)=>{
  const p=await call('tile_to_screen',{instance:active,tx:x,ty:y});
  assert(p.clickable,JSON.stringify(p));return p.screen;
 };
 const gesture=async(a,z)=>b.request('drag',{path:[...await point(...a),...await point(...z)],steps:3});
 const indices=[];for(let xx=x-3;xx<=x+4;xx++)for(let yy=y-3;yy<=y+4;yy++)indices.push(xx*w+yy);
 const painted=s=>indices.filter(i=>s.map_tiles[i]===2).length;
 // A second selection arrives while most of the first is still pending.
 await gesture([x-3,y-3],[x+4,y+4]);
 const partial=await state();assert(painted(partial)>0&&painted(partial)<64,'must exercise a partially completed queue');
 await gesture([x-5,y],[x-4,y+1]);
 await sleep(900);const replaced=await state();
 for(let xx=x-5;xx<=x-4;xx++)for(let yy=y;yy<=y+1;yy++)assert.equal(replaced.map_tiles[xx*w+yy],2,'rapid replacement drag must retain its full rectangle');
 console.log('PASS rapid replacement selection while a prior queue is draining');
 assert(painted(replaced)<64,'new gesture must stop the previous unfinished selection');
 // Cancel after some original placements have committed. Cash and map must
 // remain stable afterward, including the next several frames.
 await set('tool_terrain',17);await gesture([x-3,y-3],[x+4,y+4]);
 const during=await state(),water=during.map_tiles.filter((v,i)=>v===17&&indices.includes(i)).length;
 assert(water>0&&water<64,'must interrupt actual committed placements');
 await b.request('key',{name:'Escape'});await sleep(300);
 const stopped=await state();await sleep(1000);const later=await state();
 assert.equal(later.money,stopped.money);assert.deepEqual(later.map_tiles,stopped.map_tiles);
 assert.deepEqual(later.tile_flags.map(v=>v&0xbfff),stopped.tile_flags.map(v=>v&0xbfff));
 assert(later.map_tiles.filter((v,i)=>v===17&&indices.includes(i)).length<64);
 console.log('PASS cancelling a partially completed queue retains completed tiles and stops further spending');
 // An ordinary click after cancellation still places exactly one tile.
 const target=[x-5,y+2],p=await point(...target),before=await state();
 await b.request('click',{x:p[0],y:p[1]});await sleep(400);const after=await state();
 assert.equal(after.map_tiles[target[0]*w+target[1]],17);
 const changed=before.map_tiles.flatMap((v,i)=>v!==after.map_tiles[i]?[i]:[]);
 assert.deepEqual(changed,[target[0]*w+target[1]]);
 console.log('PASS ordinary click after cancelling queued placements');
 fs.writeFileSync(path.join(out,'stress.json'),JSON.stringify({partial:painted(partial),replaced:painted(replaced),water,checks:3},null,2));
} finally {
 if(active){fs.copyFileSync(instances.get(active).log,path.join(out,'stress-game.log'));await call('stop',{instance:active});}
 await instances.stopAll();
}

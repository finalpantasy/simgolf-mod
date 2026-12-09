// Native, hidden and muted. Compare real gestures against ordinary clicks.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
const { makeTools } = await import(process.env.SIMGOLF_TEST_TOOLS || '../../tools/mcp/simgolf/lib/tools.js');
const root=path.resolve(import.meta.dirname,'../..');
const out=path.join(root,'build/issue62'); fs.mkdirSync(out,{recursive:true});
const {defs,instances}=makeTools(root);
const call=async(name,args={})=>{
  const r=await defs[name].run(args);
  if(r.isError) throw new Error(JSON.stringify(r));
  return JSON.parse(r.content.filter(x=>x.type==='text').map(x=>x.text).join('\n'));
};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const controls=[];
const potTest=process.env.SIMGOLF_JOINED_POT_TEST==='1';
const cases=[
  ...(potTest ? [
    {name:'pot rectangle over existing terrain',t:9,cash:100000},
    {name:'pot repeat stays original',t:9,cash:100000},
    ...[0,2,4,6].map(rot=>({name:`pot reverse rotation ${rot}`,t:9,cash:100000,rot,z:4,dx:-1,dy:-1,ox:rot/2*3})),
    {name:'clear pot rectangle with rough',t:4,cash:100000},
    {name:'repaint cleared pot rectangle',t:9,cash:100000},
    {name:'pot normal affordability limit',t:9,cash:1500,limit:true,oy:3},
  ] : []),
  {name:'fairway over rough and trees',t:2},
  {name:'repeat existing fairway',t:2},
  {name:'green',t:1},
  {name:'replace with sand bunker',t:7},
  {name:'water',t:17},
  {name:'flowers',b:2},
  {name:'scenic trees',b:16},
  {name:'trees',t:13},
  {name:'L-shaped paths',b:0,line:true},
  {name:'repeat existing paths',b:0,line:true},
  {name:'early-game credit stays original',t:3,cash:0},
  {name:'twenty tiles across multiple frames',t:4,wide:true},
  ...[0,2,4,6].flatMap(rot=>[1,2,4].map((z,i)=>({
    name:`reverse terrain rotation ${rot} after zoom ${z}`,t:[2,17,7][(rot/2+i)%3],cash:100000,
    rot,z,dx:i===1?1:-1,dy:i===0?1:-1,
  }))),
  ...[0,2,4,6].flatMap(rot=>[
    {name:`clear reverse path rotation ${rot}`,t:4,cash:100000,rot,z:2,dx:-1,dy:-1,ox:rot/2*3},
    {name:`reverse L path rotation ${rot}`,b:0,line:true,cash:100000,rot,z:2,dx:-1,dy:-1,ox:rot/2*3},
  ]),
  {name:'normal affordability limit',t:2,cash:1000,limit:true},
];
const identityFiles=['build/native/golf.exe','port/src/port/golf/place_drag.c','port/src/port/win32.c','port/src/port/golf/map_save.c','port/src/port/golf/place_drag_shape.h','port/src/port/golf/hd_ui.c','port/src/port/ghidra_prelude.h','port/tools/translate/golf.drag.json','build/gen/golf/golf_01.c'];
if(potTest) cases.splice(9); // dedicated pot pass; affordability refusal stays last
identityFiles.push('port/src/port/hud_frosted.c','port/src/port/hud_frosted.h',
  'port/src/port/ui/ui_kit.c','port/src/port/ui/ui_kit.h','tests/native/drag_placement.mjs');
const identity=Object.fromEntries(identityFiles.map(f=>[f,crypto.createHash('sha256').update(fs.readFileSync(path.join(root,f))).digest('hex')]));
let active;
try {
 for(const mode of [0,1]) {
  const run=[];
  active=(await call('launch',{game_dir:path.join(root,'build/native_run/game'),
    mods:`[ui]\nhud=original\ndrag_placement=${mode}\n[terrain]\njoined_pot_bunkers=${potTest?1:0}\n`,
    env:{SIMGOLF_SEED:'2',SIMGOLF_DISPLAY:'render=1280x720;vsync=0;fps=60',SIMGOLF_DIALOGS:'original',SIMGOLF_DRAG_TRACE:'1'}})).instance;
  await call('new_game',{instance:active,mode:'standard'});
  await call('set_state',{instance:active,name:'paused_in_game',value:1});
  const inst=instances.get(active),b=inst.bridge;
  const state=names=>call('get_state',{instance:active,names});
  const set=(name,value)=>call('set_state',{instance:active,name,value});
  const initial=await state(['camera_tile_x','camera_tile_y','map_width']);
  const x=initial.camera_tile_x,y=initial.camera_tile_y,w=initial.map_width;
  const tile=async(x,y)=>(await call('tile_to_screen',{instance:active,tx:x,ty:y})).screen;
  const snap=async()=>{
    const s=await state(['money','map_tiles','tile_flags']);
    s.tile_flags=s.tile_flags.map(v=>v&0xbfff); // growth animation age is presentation timing
    s.improvements=(await b.request('peek',{addr:0x578338,type:'i32'})).value;
    s.finance=(await b.request('peek',{addr:0x584210,type:'i16',count:1000})).value;
    assert(Array.isArray(s.finance),'finance history must be present');
    return s;
  };
  const select=async c=>{
    if(c.rot!==undefined) {
      await set('tool_terrain',-1);await set('tool_building',-1);await sleep(200);
      await b.request('poke',{addr:0x5685f4,type:'i32',value:c.rot});
      // gameTick temporarily uses zoom 4 while drawing its toolbar. Read
      // its saved course zoom, and use normal keys rather than a mid-frame poke.
      let currentZoom=(await b.request('peek',{addr:0x5a34e8,type:'i32'})).value;
      while(currentZoom!==c.z) {
        await b.request('text',{text:currentZoom>c.z?'x':'z'});
        await sleep(200);
        const next=(await b.request('peek',{addr:0x5a34e8,type:'i32'})).value;
        assert.notEqual(next,currentZoom,'normal zoom input must actually change the course view');
        currentZoom=next;
      }
      await sleep(600);
    }
    await set('dock_mode',c.b===undefined?0:1);
    await set('tool_building',c.b??-1); await set('tool_terrain',c.t??-1);
    await b.request('poke',{addr:0x56a514,type:'i32',value:0});
    if(c.cash!==undefined) await set('money',c.cash);
    if(c.limit) await b.request('poke',{addr:0x5685f0,type:'i32',value:4});
    await sleep(200);
  };
  console.log('START',mode,JSON.stringify(initial));
  for(const c of cases.filter(c=>!process.env.SIMGOLF_DRAG_TEST_CASE || c.name===process.env.SIMGOLF_DRAG_TEST_CASE)) {
    const cx=x+(c.ox??0),cy=y+(c.oy??0);
    await set('camera_tile_x',cx);await set('camera_tile_y',cy);await sleep(200);
    await select(c);
    if(c.rot!==undefined) {
      // The original game always zooms back to 4 when a placement tool is armed.
      assert.equal((await b.request('peek',{addr:0x5a34e8,type:'i32'})).value,4);
      assert.equal((await b.request('peek',{addr:0x5685f4,type:'i32'})).value,c.rot);
    }
    const before=await snap();
    const pts=[],nx=c.wide?5:3,ny=c.wide?4:3,dx=c.dx??1,dy=c.dy??1;
    if(c.line) {for(let i=0;i<3;i++)pts.push([cx+i*dx,cy]);for(let i=1;i<3;i++)pts.push([cx+2*dx,cy+i*dy]);}
    else for(let j=0;j<ny;j++)for(let i=0;i<nx;i++)pts.push([cx+i*dx,cy+j*dy]);
    if(mode) {
      // A hold preview must not spend or mutate the course. Capture its pixels.
      const p0=await tile(cx,cy),p1=await tile(cx+(nx-1)*dx,cy+(ny-1)*dy);
      await b.request('mousedown',{x:p0[0],y:p0[1]});
      await b.request('move',{x:p1[0],y:p1[1]});
      await sleep(200);
      const held=await snap();
      assert.deepEqual(held,before,c.name+' preview must be free of game mutations');
      if(c===cases[0]) await call('screenshot',{instance:active,hd:true,save_as:'build/issue62/preview.png'});
      await b.request('mouseup',{x:p1[0],y:p1[1]});
    } else {
      for(const [xx,yy] of pts) {
        const p=await tile(xx,yy);
        const prior=await state(['money']);
        await call('click',{instance:active,x:p[0],y:p[1]});
        if(c.limit && (await state(['money'])).money===prior.money) break;
      }
    }
    await sleep(650);
    const after=await snap();
    const row={name:c.name,cost:before.money-after.money,improvements:after.improvements-before.improvements,
      before:{ids:pts.map(([xx,yy])=>before.map_tiles[xx*w+yy]),flags:pts.map(([xx,yy])=>before.tile_flags[xx*w+yy])},
      after:{ids:pts.map(([xx,yy])=>after.map_tiles[xx*w+yy]),flags:pts.map(([xx,yy])=>after.tile_flags[xx*w+yy])},
      finance:before.finance&&after.finance?after.finance.map((v,i)=>v-before.finance[i]):null};
    if(c.limit) assert(after.money>=0,'normal money limit cannot be bypassed');
    if(potTest && c.limit) {
      assert(row.cost>0 && row.cost<1500,'pot limit must charge a partial selection');
      assert(row.after.ids.filter(id=>id===9).length<pts.length,'unaffordable pot tiles must remain unbuilt');
    }
    if(c.rot!==undefined && !c.name.startsWith('clear ')) assert(row.cost>0,c.name+' must exercise paid placement');
    run.push(row); console.log('CASE',mode,c.name,'cost',row.cost);
    if(mode) assert.deepEqual(row,controls[run.length-1],c.name+' must match ordinary clicks');
    else controls.push(row);
  }
  if(mode) {
    await b.request('key',{name:'Return'}); // dismiss the affordability refusal before testing capture
    await set('money',100000); await select({t:2});
    const before=await snap(),p0=await tile(x,y),p1=await tile(x+2,y+2);
    for(const cancel of ['Escape','right']) {
      await b.request('mousedown',{x:p0[0],y:p0[1]});
      await b.request('move',{x:p1[0],y:p1[1]});
      if(cancel==='Escape')await b.request('key',{name:'Escape'});
      else await b.request('click',{x:p1[0],y:p1[1],button:'right'});
      await b.request('mouseup',{x:p1[0],y:p1[1]});
      await sleep(300); assert.deepEqual(await snap(),before,cancel+' cancel including release must change nothing');
      console.log('PASS cancel',cancel);
    }
    await call('screenshot',{instance:active,hd:true,save_as:'build/issue62/placed.png'});
  }
  fs.copyFileSync(inst.log,path.join(out,`game-${mode}.log`));
  fs.writeFileSync(path.join(out,`comparison-${mode}.json`),JSON.stringify({identity,initial,run},null,2));
  await call('stop',{instance:active}); active=null;
 }
 const count=cases.filter(c=>!process.env.SIMGOLF_DRAG_TEST_CASE || c.name===process.env.SIMGOLF_DRAG_TEST_CASE).length;
 console.log('PASS '+count+' original-vs-drag comparisons, finance history, preview non-mutation, Escape/right cancel');
} finally {
 if(active) {try{fs.copyFileSync(instances.get(active).log,path.join(out,'failed-game.log'));}catch{} await call('stop',{instance:active});}
 await instances.stopAll();
}

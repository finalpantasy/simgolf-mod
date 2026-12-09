// Native HUD input, exclusions, off/vanilla profiles and blocked ground.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const {makeTools}=await import(process.env.SIMGOLF_TEST_TOOLS||'../../tools/mcp/simgolf/lib/tools.js');
const root=path.resolve(import.meta.dirname,'../..'),out=path.join(root,'build/issue62');
const bellX=1408-(fs.readFileSync(path.join(root,'port/src/port/ui/ui_hud.c'),'utf8').includes('"hud.speedcycle"')?66:0);
const {defs,instances}=makeTools(root);
const call=async(n,a={})=>JSON.parse((await defs[n].run(a)).content.filter(v=>v.type==='text').map(v=>v.text).join('\n'));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let active;
try {
 for(const vanilla of [false,true]) {
  active=(await call('launch',{game_dir:path.join(root,'build/native_run/game'),
    mods:vanilla?'; vanilla profile\n':'[ui]\ndrag_placement=1\n',
    env:{SIMGOLF_SEED:'2',SIMGOLF_DISPLAY:'display=windowed;window=1920x1080;render=1920x1080;vsync=0;fps=60',SIMGOLF_PROFILE:vanilla?'vanilla':'default'}})).instance;
  await call('new_game',{instance:active,mode:'standard'});
  const inst=instances.get(active),b=inst.bridge;
  const set=(name,value)=>call('set_state',{instance:active,name,value});
  const state=()=>call('get_state',{instance:active,names:['money','map_tiles','tile_flags','camera_tile_x','camera_tile_y','map_width']});
  const mod=value=>call('mods_set',{instance:active,key:'ui.drag_placement',value:String(value)});
  await set('paused_in_game',1); await set('money',100000);
  const select=async t=>{await set('dock_mode',0);await set('tool_building',-1);await set('tool_terrain',t);await b.request('poke',{addr:0x56a514,type:'i32',value:0});await sleep(200);};
  await select(2);
  const s=await state(),x=s.camera_tile_x,y=s.camera_tile_y,w=s.map_width;
  const point=async(x,y)=>(await call('tile_to_screen',{instance:active,tx:x,ty:y})).screen;
  const p0=await point(x,y),p1=await point(x+2,y+2);
  const drag=()=>b.request('drag',{path:[...p0,...p1],steps:6});
  const unchanged=(a,z)=>{assert.equal(a.money,z.money);assert.deepEqual(a.map_tiles,z.map_tiles);assert.deepEqual(a.tile_flags.map(v=>v&0xbfff),z.tile_flags.map(v=>v&0xbfff));};
  if(vanilla) {
    await drag();await sleep(500);const z=await state();
    const changed=s.map_tiles.map((v,i)=>v!==z.map_tiles[i]?i:-1).filter(i=>i>=0);
    assert.deepEqual(changed,[(x+2)*w+y+2]); console.log('PASS vanilla: original release-only drag');
  } else {
    // Disabling during an active selection must also swallow its release.
    const before=await state();
    await b.request('mousedown',{x:p0[0],y:p0[1]});await b.request('move',{x:p1[0],y:p1[1]});
    await mod(0);await b.request('mouseup',{x:p1[0],y:p1[1]});await sleep(300);
    unchanged(before,await state()); console.log('PASS disabling while held cancels without spending');
    await mod(1);
    await b.request('mousedown',{x:p0[0],y:p0[1]});await b.request('move',{x:p1[0],y:p1[1]});
    await b.request('mouseup',{x:p1[0],y:1050});await sleep(300);
    unchanged(before,await state());console.log('PASS release over HUD cancels');
    const canvasBefore=await b.request('ping');
    await b.request('mousedown',{x:p0[0],y:p0[1]});
    await b.request('move',{x:canvasBefore.canvas_w-100,y:20});
    await b.request('mouseup',{x:canvasBefore.canvas_w-100,y:20});await sleep(300);
    unchanged(before,await state());console.log('PASS release over top controls cancels');
    // The native history extends into the course, beyond compact controls.
    // Convert its window coordinates to the logical course canvas.
    // Populate it through startMessage (0x0040cb00), rather than relying on
    // incidental first-frame notices or an empty, shorter history panel.
    await b.request('poke',{addr:0x567afc,type:'i32',value:0});
    for(let i=0;i<3;i++) {
      await b.request('poke',{addr:0x51a068,type:'str',value:`Placement boundary test message ${i}`});
      const posted=await b.request('call',{addr:0x40cb00,args:[0x80004010,1,0xffffffff]});
      assert.equal(posted.result,1,'original message producer must accept the fixture');
      await sleep(350);
    }
    const historyMark=fs.readFileSync(inst.log,'utf8').length;
    await b.request('wclick',{x:bellX,y:34});await sleep(500);
    assert(fs.readFileSync(inst.log,'utf8').slice(historyMark).includes('hud: history open'),'history must open before testing its boundary');
    await call('screenshot',{instance:active,hd:true,save_as:'build/issue62/message-boundary.png'});
    await b.request('mousedown',{x:p0[0],y:p0[1]});
    const hx=Math.round(1700*canvasBefore.canvas_w/1920),hy=Math.round(255*canvasBefore.canvas_h/1080);
    await b.request('move',{x:hx,y:hy});
    await b.request('mouseup',{x:hx,y:hy});await sleep(500);
    unchanged(before,await state());console.log('PASS release over native message history cancels');
    await b.request('wclick',{x:bellX,y:34});await sleep(300);
    // Real window coordinates pass through the native UI into single placement.
    const canvas=await b.request('ping');
    await b.request('wclick',{x:Math.round(p0[0]*1920/canvas.canvas_w),y:Math.round(p0[1]*1080/canvas.canvas_h)});await sleep(1200);
    assert.equal((await state()).map_tiles[x*w+y],2);console.log('PASS real window click through native HUD');
    const a=await state();await drag();await sleep(500);const z=await state();
    for(let xx=x;xx<=x+2;xx++)for(let yy=y;yy<=y+2;yy++)assert.equal(z.map_tiles[xx*w+yy],2);
    assert(z.money<a.money);console.log('PASS native HUD area drag');
    await call('screenshot',{instance:active,hd:true,save_as:'build/issue62/native-hud.png'});
    await select(9);const potBefore=await state();await drag();await sleep(500);const potAfter=await state();
    const changed=potBefore.map_tiles.map((v,i)=>v!==potAfter.map_tiles[i]?i:-1).filter(i=>i>=0);
    assert.deepEqual(changed,[(x+2)*w+y+2]);assert.equal(potAfter.map_tiles[(x+2)*w+y+2],9);
    console.log('PASS pot bunker keeps original single placement');
    // Pick a rectangle straddling the ownership border. The normal handler
    // must leave every unowned tile untouched while owned terrain can change.
    await select(2);await set('money',100000);
    const map=(await state()).map_tiles;
    let boundary;
    for(let r=1;r<48&&!boundary;r++)for(let c=1;c<48&&!boundary;c++) {
      const ids=[];for(let rr=r;rr<r+3;rr++)for(let cc=c;cc<c+3;cc++)ids.push(map[rr*w+cc]);
      if(ids.includes(20)&&ids.includes(4)&&ids.every(v=>v===20||v===4))boundary=[r,c];
    }
    assert(boundary,'fixture needs an owned/unowned border');
    const [bx,by]=boundary;
    await call('tile_to_screen',{instance:active,tx:bx+1,ty:by+1,move_camera:true});await sleep(800);
    const q0=await point(bx,by),q1=await point(bx+2,by+2),pre=await state();
    await b.request('drag',{path:[...q0,...q1],steps:6});await sleep(600);const post=await state();
    let rejected=0,placed=0;
    for(let xx=bx;xx<=bx+2;xx++)for(let yy=by;yy<=by+2;yy++) {
      const i=xx*w+yy;if(pre.map_tiles[i]===20){assert.equal(post.map_tiles[i],20);rejected++;}
      else if(post.map_tiles[i]===2)placed++;
    }
    assert(placed>0&&rejected>0);console.log('PASS ownership border',JSON.stringify({placed,rejected}));
  }
  fs.copyFileSync(inst.log,path.join(out,vanilla?'vanilla.log':'native-hud.log'));
  await call('stop',{instance:active});active=null;
 }
 console.log('PASS native HUD, blocked ground, pot bunker exclusion, switch and vanilla');
} finally {
 if(active){try{fs.copyFileSync(instances.get(active).log,path.join(out,'edges-failure.log'));}catch{}await call('stop',{instance:active});}
 await instances.stopAll();
}

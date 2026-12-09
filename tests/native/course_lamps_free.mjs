import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';import {UI} from '../../tools/mcp/simgolf/lib/ui.js';import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
const root=process.cwd(),out=path.join(root,'build/course-lights/free-native');fs.mkdirSync(out,{recursive:true});
const games=new Instances(root),symbols=new Symbols(path.join(root,'data/symbols.json')),wait=ms=>new Promise(r=>setTimeout(r,ms));let game;
const receipt={binarySha256:createHash('sha256').update(fs.readFileSync('build/native/golf.exe')).digest('hex'),checks:[],result:'RUNNING'};
const mods='[course_lights]\nenabled=1\n[environment]\nenabled=1\nday_night=0\nhour=14\nweather=clear\nblack_background=1\n[ui]\nhud=frosted_mint\n[art]\nlook=original\ntrees=upscaled\nbuildings=upscaled\npeople=upscaled\n';
const note=name=>{receipt.checks.push(name);fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2));};
async function launch(){game=await games.launch({waitMs:90000,gameDir:path.join(root,'build/runtime-game'),mods,env:{SIMGOLF_FRONTEND:'original',SIMGOLF_DIALOGS:'original',SIMGOLF_SEED:'2',SIMGOLF_ART_DIR:'F:/dev/simgolf/art_local/upscaled',SIMGOLF_DISPLAY:'render=1920x1080;canvas=auto;window=1280x720;vsync=0;fps=30'}});await games.waitTitle(game);return new UI(game,symbols);}
const request=(cmd,args={})=>game.bridge.request(cmd,args),probe=(x,y)=>request('lamp_probe',{x,y});
const pk=addr=>request('peek',{addr,type:'u32'}).then(r=>r.value);
const click=async(x,y)=>{await request('wclick',{x,y});await wait(500);};
const shot=async name=>{await request('wmove',{x:180,y:650});await wait(350);await games.screenshot(game,path.join(out,name+'.png'),3,true);};
async function stop(name){await request('quit',{code:0});await wait(700);assert.equal((await games.stop(game.id)).exit,0);fs.copyFileSync(game.log,path.join(out,name+'.log'));}
async function snapshotGrid(g){const hashes=[];for(const a of g.arrays){const size=a.elem*(g.w+a.corner)*(g.h+a.corner),hash=createHash('sha256');for(let off=0;off<size;off+=60000){const p=await request('peek',{addr:a.base+off,type:'bytes',len:Math.min(60000,size-off)});hash.update(Buffer.from(p.value,'hex'));}hashes.push(hash.digest('hex'));}return hashes;}
async function transformedPlacement(label){
 await click(32,654);let target;
 for(const [x,y] of [[650,350],[700,320],[800,400],[500,300]]){const p=await probe(x,y);if(p.allowed&&p.occupied<0){target={x,y,p};break;}}
 assert.ok(target,'Visible course cursor must remain placeable '+label);
 const money=await pk(0x571fd4);await click(target.x,target.y);assert.equal((await probe(target.x,target.y)).count,5);assert.equal(await pk(0x571fd4),money-5);
 await click(254,654);await click(target.x,target.y);assert.equal((await probe(target.x,target.y)).count,4);
 await request('keydown',{name:'Escape'});await request('keyup',{name:'Escape'});note('Actual free placement and nearest removal '+label);
}
try{
 let ui=await launch();await ui.load(path.join(root,'build/course-lights/modeled-native/Modeled Lights Check.sve'));await wait(1200);
 assert.equal((await probe(650,350)).count,2);note('Real legacy v1 save loads both modeled lamps');
 const flags=await pk(0x59e7b8);await request('poke',{addr:0x59e7b8,type:'u32',value:(flags|4)&~0x1000000});await request('poke',{addr:0x571fd4,type:'i32',value:1000});
 await shot('loaded');await click(24,696);await click(50,696);await click(322,626);await click(32,654);
 assert.equal((await probe(650,350)).selected,0);note('Actual Course Lights menu arms traditional lamp');
 // Find two independent cursor positions in one tile, each clear of old lamps.
 let pair;const seen=new Map();
 for(const [sx,sy] of [[650,350],[770,425],[600,340]]){for(let dy=0;dy<=12&&!pair;dy+=4)for(let dx=0;dx<=24&&!pair;dx+=4){
   const x=sx+dx,y=sy+dy,p=await probe(x,y);if(!p.allowed||p.occupied>=0)continue;
   const key=p.row+','+p.col,others=seen.get(key)||[];
   const other=others.find(o=>Math.hypot(o.p.world_row-p.world_row,o.p.world_col-p.world_col)>320);
   if(other){pair=[other,{x,y,p}];break;}others.push({x,y,p});seen.set(key,others);
 }if(pair)break;}
 assert.ok(pair,'Two cursor positions sharing one tile must be placeable');receipt.positions=pair;
 const grid=await request('grid'),before=await snapshotGrid(grid);
 for(const p of pair)await click(p.x,p.y);
 assert.equal((await probe(pair[0].x,pair[0].y)).count,4);assert.equal(await pk(0x571fd4),990);
 note('Two actual clicks place separate lamps inside the same tile for exactly $500 each');
 await click(pair[0].x,pair[0].y);assert.equal(await pk(0x571fd4),990);assert.equal((await probe(pair[0].x,pair[0].y)).count,4);note('Near-duplicate click refuses a second purchase');
 const after=await snapshotGrid(grid);assert.deepEqual(after,before,'No terrain, building, collision or navigation grid may change');note('Every original course grid stays byte-identical after free placement');
 // Locate real occupied scenery using the game's original type/flag arrays.
 let occupied;const type=grid.arrays.find(a=>a.addr===0x5722e8),occupancy=grid.arrays[9];
 for(const [x,y] of [[832,414],[834,400],[650,360],[590,360],[440,300],[980,340],[320,300]]){
   const p=await probe(x,y);if(!p.allowed||p.occupied>=0)continue;const i=p.row*grid.w+p.col;
   const t=(await request('peek',{addr:type.base+i,type:'u8'})).value,fl=(await request('peek',{addr:occupancy.base+i*occupancy.elem,type:'u16'})).value;
   if((fl&0x700)||![2,3,4,5,11].includes(t)){occupied={x,y,p,type:t,flags:fl};break;}
 }
 assert.ok(occupied,'Fixture must include original occupied or excluded scenery');receipt.noClipPosition=occupied;
 await click(occupied.x,occupied.y);assert.equal((await probe(occupied.x,occupied.y)).count,5);assert.equal(await pk(0x571fd4),985);
 assert.deepEqual(await snapshotGrid(grid),before);note('No-clip lamp builds on occupied scenery while all original grids remain unchanged');await shot('occupied-no-clip');
 await click(254,654);await click(occupied.x,occupied.y);assert.equal((await probe(occupied.x,occupied.y)).count,4);assert.equal(await pk(0x571fd4),985);note('Nearby removal removes only the chosen decoration without refund');
 await request('keydown',{name:'Escape'});await request('keyup',{name:'Escape'});
 const saved=await ui.save('Free Placement Lights');const target=path.join(out,'Free Placement Lights.sve');
 for(const suffix of ['', '.mods.toml','.camera-tiles','.course-lights'])if(fs.existsSync(saved.saved+suffix))fs.copyFileSync(saved.saved+suffix,target+suffix);
 const bytes=fs.readFileSync(target+'.course-lights');assert.equal(bytes.readUInt32LE(8),2);assert.equal(bytes.readUInt32LE(24),12);assert.equal(bytes.readUInt32LE(20),4);
 const stored=[];for(let i=0;i<4;i++){const p=40+i*12;stored.push({r:bytes.readUInt16LE(p)*1024+512+bytes.readInt16LE(p+8),c:bytes.readUInt16LE(p+2)*1024+512+bytes.readInt16LE(p+10)});}
 for(const p of pair)assert.ok(stored.some(o=>o.r===p.p.world_row&&o.c===p.p.world_col));note('Actual Save stores the exact between-tile cursor positions in version 2');
 for(let v=0;v<4;v++){await transformedPlacement('at rotation '+(await pk(0x5685f4)));await request('mods_set',{key:'environment.hour',value:'14'});await wait(600);await shot('day-v'+v);await request('mods_set',{key:'environment.hour',value:'0'});await wait(600);await shot('night-v'+v);await click(1236,698);}note('Four actual rotations preserve continuous anchors and day/night lighting');
 await request('text',{text:'x'});await wait(900);await transformedPlacement('at zoom '+await pk(0x4c2844));await shot('zoom-out');await request('text',{text:'z'});await wait(900);await transformedPlacement('after zoom-in '+await pk(0x4c2844));await shot('zoom-in');
 await stop('first');
 ui=await launch();await ui.load(target);await wait(1000);assert.equal((await probe(650,350)).count,4);assert.match(fs.readFileSync(game.log,'utf8'),/course lights: load 1 count 4/);note('Fresh native process reloads all four free positions');await shot('fresh-load');
 await request('mods_set',{key:'course_lights.enabled',value:'0'});await wait(500);const disabled=await ui.save('Free Lights Disabled');assert.equal(fs.readFileSync(disabled.saved+'.course-lights').readUInt32LE(20),4);note('Saving with the optional mod disabled retains exact positions');await stop('second');
 receipt.result='PASS';console.log('PASS freely placed lamps:',receipt.checks.length,'native checks');
}catch(e){receipt.result='FAIL';receipt.error=String(e);if(game&&fs.existsSync(game.log))fs.copyFileSync(game.log,path.join(out,'failure.log'));throw e;}
finally{fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2));await games.stopAll();}

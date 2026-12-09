import fs from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const instances=new Instances(root),sym=new Symbols(root+'/data/symbols.json');
const save=process.env.CAMERA_SAVE||path.join(root,'game/Saved Games/Christmas Pines Safe Test.sve');
const label=process.env.CAMERA_LABEL||'largest', enabled=process.env.CAMERA_FIX!=='0';
const hash=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const sourceHash=hash(save);
fs.mkdirSync(root+'/evidence/save-camera',{recursive:true});
try{
 const inst=await instances.launch({exe:process.env.CAMERA_EXE,gameDir:process.env.SIMGOLF_QA_GAME||path.join(root,'build/native_run/game'),waitMs:180000,
 mods:`[ui]\nfrontend=original\nhud=original\n[gameplay]\nspeed=1\n[mods]\ncut_content=1\n[fixes]\nload_camera=${enabled?1:0}\n`,
 env:{SIMGOLF_MAP_SCALE:'10',SIMGOLF_MUTE:'1',SIMGOLF_ART_DEFAULT:'original',SIMGOLF_DISPLAY:'fps=60;vsync=0;render=800x600'}});
 const b=inst.bridge,ui=new UI(inst,sym);
 const read=async(addr,type='i32',args={})=>(await b.request('peek',{addr,type,...args})).value;
 await instances.waitTitle(inst);
 const previous=[await sym.read(b,'camera_tile_x'),await sym.read(b,'camera_tile_y')];
 await ui.load(save);await b.request('pause');
 const camera=[await sym.read(b,'camera_tile_x'),await sym.read(b,'camera_tile_y')];
 const clubhouse=await read(0x58bcba,'i16',{count:2});
 assert.deepEqual(camera,enabled?clubhouse:previous);
 // Preserve the actual initial loaded view, before any camera input or poke.
 await instances.screenshot(inst,`evidence/save-camera/${label}-initial.png`,0);
 const golfers=await sym.read(b,'golfers');const clothes=[];
 for(const g of golfers)if(g.profile>=0&&g.profile<76){const raw=await read(0x4d6088+560*g.profile+0x21,'u8',{count:6});clothes.push({slot:g.slot,profile:g.profile,appearance:raw[0],head:raw[1],bodyHat:raw[2],shirt:raw[3],pants:raw[4],skin:raw[5]});}
 let roundtrip=null;
 if(enabled&&process.env.CAMERA_RESAVE==='1'){
  await b.request('poke',{addr:0x59e7b8,type:'u32',value:(await read(0x59e7b8,'u32'))|4});await b.request('resume');
  roundtrip=await ui.save('Camera Roundtrip');
  fs.mkdirSync(root+'/build/camera-load/roundtrip',{recursive:true});
  for(const suffix of ['', '.camera-tiles','.mods.toml'])fs.copyFileSync(roundtrip.saved+suffix,root+'/build/camera-load/roundtrip/Camera Roundtrip.sve'+suffix);
 }
 assert.equal(hash(save),sourceHash);
 const result={passed:true,save,sourceHash,exeHash:hash(root+'/build/native/golf.exe'),enabled,camera,clubhouse,previous,map:await sym.gridInfo(b),clothes,roundtrip};
 fs.copyFileSync(inst.log,root+`/evidence/save-camera/${label}.log`);
 fs.writeFileSync(root+`/evidence/save-camera/${label}.json`,JSON.stringify(result,null,2));
 console.log('PASS actual initial load camera',label,JSON.stringify(camera),'clubhouse',JSON.stringify(clubhouse));
 console.log('CLOTHES',JSON.stringify(clothes));
}finally{await instances.stopAll();}

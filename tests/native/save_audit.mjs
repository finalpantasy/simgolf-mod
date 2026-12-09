// Combined-source qualification. Every game is hidden, muted and disposable.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
const root=path.resolve(import.meta.dirname,'../..');
if(!process.env.GAMELOCK_SLOT)throw Error('A shared game lease is required');
const ev=path.join(root,'evidence/save-audit-native',new Date().toISOString().replaceAll(':','-'));
fs.mkdirSync(ev,{recursive:true});
const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const testSha=hash(import.meta.filename);
// serializeCourse (0x0040afa0) writes cash 53 bytes into its common fields,
// after the 100-byte header and any explicit map/staff extension prefixes.
const serializedCash=file=>{
  const b=fs.readFileSync(file);let off=100;
  if(b.toString('ascii',off,off+4)==='SGMP')off+=16;
  if(b.toString('ascii',off,off+4)==='SGST')off+=24+b.readUInt32LE(off+16);
  return b.readInt32LE(off+53);
};
const I=new Instances(root),S=new Symbols(path.join(root,'data/symbols.json'));
const rows=[];let failures=0,inst;
const check=(ok,message)=>{rows.push({ok:!!ok,message});console.log((ok?'PASS ':'FAIL ')+message);if(!ok)failures++;};
const source=Object.fromEntries(['port/src/port/crt.c','port/src/port/fs_native.c','port/src/port/fs.c',
  'port/src/port/golf/grid.c','port/src/mods/semver.c','port/src/mods/json.c','port/src/mods/saverec.c']
  .map(file=>[file,hash(path.join(root,file))]));
const exe=hash(path.join(root,'build/native/golf.exe'));
const gameDir=process.env.SIMGOLF_AUDIT_GAME || path.join(root,'build/audit-game');
const fixture=path.join(gameDir,'Saved Games/Showcase Resort.sve');
const protectedHash=hash(fixture);
const originalFixture=process.env.SIMGOLF_AUDIT_SOURCE_SAVE || 'F:/dev/simgolf/game/Saved Games/Showcase Resort.sve';
const originalFixtureHash=hash(originalFixture);
const timer=setTimeout(async()=>{await I.stopAll();process.exit(1)},480000);
const start=async(extra={})=>{
  inst=await I.launch({gameDir,env:{
    SIMGOLF_MUTE:'1',SIMGOLF_FRONTEND:'original',SIMGOLF_DIALOGS:'original',
    SIMGOLF_PRO_SETUP:'original',SIMGOLF_ART_DEFAULT:'original',
    SIMGOLF_DISPLAY:'display=windowed;window=1920x1080',...extra}});
  await I.waitTitle(inst);check(true,'fresh process reaches the original title');
  return new UI(inst,S);
};
const stop=async()=>{const result=await I.stop(inst.id);check(result.exit===0,'owned game quits cleanly');inst=null;};
try{
  let ui=await start();await ui.load(fixture);
  check(Number(await S.read(inst.bridge,'tick'))>0,'copied course runs after loading');
  await I.screenshot(inst,path.join(ev,'loaded.png'),3,true);
  let saved=await ui.save('Audit Save');
  check(saved.bytes>10000,'real menu and typed name create a complete save');
  check(!fs.existsSync(saved.saved+'.tmp'),'completed save leaves no temporary file');
  check(fs.existsSync(saved.saved+'.mods.toml') && fs.existsSync(saved.saved+'.camera-tiles'),'both bound companions exist');
  const good=path.join(ev,'Audit Save.sve');fs.copyFileSync(saved.saved,good);
  for(const suffix of ['.mods.toml','.camera-tiles'])fs.copyFileSync(saved.saved+suffix,good+suffix);
  await stop();

  ui=await start({SIMGOLF_TEST_SAVE_FAIL_AFTER:'4096'});await ui.load(good);
  const target=path.join(ui.savesDir(),'Audit Save.sve');
  const before=Object.fromEntries(['','.mods.toml','.camera-tiles'].map(s=>[s,hash(target+s)]));
  // Name buffer and function address come from the cached original saveGame.
  // This failure probe isolates its return propagation; the positive saves use input.
  await inst.bridge.request('poke',{addr:0x51a068,type:'str',value:'Audit Save',len:120});
  const failed=await inst.bridge.request('call',{addr:0x0040b4a0,args:[0x51a068]},60000);
  check((failed.result|0)===-1,'actual game save caller reports the injected short-write failure');
  check(['','.mods.toml','.camera-tiles'].every(s=>hash(target+s)===before[s]),'failed replacement preserves save and both companions');
  check((await inst.bridge.request('ping')).ok,'game remains responsive after failed save');
  check(fs.readFileSync(inst.log,'utf8').includes('save: could not finish'),'native log records the failed replacement');
  await stop();

  ui=await start();await ui.load(good);
  const recovered=await ui.save('Audit Retry');
  check(recovered.bytes>10000 && !fs.existsSync(recovered.saved+'.tmp'),'real input saves successfully after restarting without the fault');
  const retry=path.join(ev,'Audit Retry.sve');fs.copyFileSync(recovered.saved,retry);
  for(const suffix of ['.mods.toml','.camera-tiles'])fs.copyFileSync(recovered.saved+suffix,retry+suffix);
  await I.screenshot(inst,path.join(ev,'saved.png'),3,true);await stop();

  ui=await start();await ui.load(retry);
  const serialized=serializedCash(retry);
  check(Number(await S.read(inst.bridge,'money_raw'))===serialized,'fresh process reloads the serialized cash');
  await I.screenshot(inst,path.join(ev,'reloaded.png'),3,true);await stop();
  check(hash(fixture)===protectedHash,'source fixture remains byte-identical');
  check(hash(originalFixture)===originalFixtureHash,'original source save remains byte-identical');
  check(hash(path.join(root,'build/native/golf.exe'))===exe,'all runs used the same executable');
}catch(error){check(false,error.stack||String(error));}
finally{
  await I.stopAll();clearTimeout(timer);
  fs.writeFileSync(path.join(ev,'receipt.json'),JSON.stringify({source,exe,testSha,rows,failures},null,2));
}
console.log(`Native save audit: ${rows.length} assertions, ${failures} failures; ${ev}`);
process.exit(failures?1:0);

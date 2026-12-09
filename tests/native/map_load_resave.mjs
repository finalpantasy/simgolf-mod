// Keep the map-roundtrip assertions in the shell driver; use verified UI name entry.
import fs from 'node:fs';import path from 'node:path';import {pathToFileURL} from 'node:url';
const root=path.resolve(import.meta.dirname,'../..');
const [scale,folder,label]=process.argv.slice(2);
if(!['1','4'].includes(scale)||!['big','orig'].includes(folder)||!['big-load','orig-load','big-save','orig-save'].includes(label))throw Error('Bounded map fixture arguments required');
if(!process.env.GAMELOCK_SLOT)throw Error('Machine game lock required');
const lib=f=>import(pathToFileURL(path.join(root,'tools/mcp/simgolf/lib',f)).href);
const {Instances}=await lib('instances.js'),{Symbols}=await lib('symbols.js'),{UI}=await lib('ui.js');
const mirror=path.join(root,'build/native_rt',folder),saves=path.join(mirror,'Saved Games');
const names=fs.readdirSync(saves).filter(n=>n.endsWith('Roundtrip.sve'));
const create=label.endsWith('-save');
if(!create&&names.length!==1)throw Error('Exactly one original native roundtrip save required');
const instances=new Instances(root);let inst;
const watchdog=setTimeout(async()=>{await instances.stopAll();process.exit(1)},150000);
try{
 inst=await instances.launch({gameDir:mirror,env:{SIMGOLF_MAP_SCALE:scale,SIMGOLF_SEED:'2'}});
 await instances.waitTitle(inst);const symbols=new Symbols(path.join(root,'data/symbols.json')),ui=new UI(inst,symbols);
 if(create)await ui.newGame('sandbox');else await ui.load(path.join(saves,names[0]));
 const name=create?'Native Roundtrip':'Native Reload';
 const saved=await ui.save(name);
 if(path.basename(saved.saved)!==name+'.sve')throw Error('Original save dialog did not keep the exact filename');
 for(const suffix of ['','.camera-tiles','.mods.toml'])if(fs.existsSync(saved.saved+suffix))fs.copyFileSync(saved.saved+suffix,path.join(saves,name+'.sve'+suffix));
 const shots=path.join(root,'build/shots','map-rt-'+label);fs.mkdirSync(shots,{recursive:true});
 await instances.screenshot(inst,path.join(shots,'loaded.png'),3,true);
 console.log('PASS verified original '+(create?'New Game':'Load')+'/Save controls and exact '+name+' filename');
}finally{
 clearTimeout(watchdog);
 try {
  if(inst)fs.copyFileSync(inst.log,path.join(root,'build/logs','map-rt-'+label+'.log'));
 } finally { await instances.stopAll(); }
}

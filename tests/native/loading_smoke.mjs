// Final clean build, real save/load/save round trip and a 4K capture.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Instances } from '../../tools/mcp/simgolf/lib/instances.js';
import { Symbols } from '../../tools/mcp/simgolf/lib/symbols.js';
import { UI } from '../../tools/mcp/simgolf/lib/ui.js';
const root=path.resolve(import.meta.dirname,'../..');
const out=path.join(root,'build/loading-smoke'); fs.mkdirSync(out,{recursive:true});
const game='F:/dev/simgolf/game';
const save=path.join(game,'Saved Games','Christmas Pines 21 May 2001.sve');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const sourceHash=sha(save);
const exe=path.join(root,'build/final/golf.exe');
const exeHash=sha(exe);
const instances=new Instances(root);
const symbols=new Symbols(path.join(root,'data/symbols.json'));
let saved,firstMoney,savedTick;
const receipts=[];
try {
  for(const phase of ['load-save','reload']) {
    const inst=await instances.launch({exe,gameDir:game,mods:'[performance]\nfast_loading=1\n',env:{
      SIMGOLF_SEED:'12345',SIMGOLF_FRONTEND:'original',SIMGOLF_DIALOGS:'original',SIMGOLF_ART_DEFAULT:'upscaled',
      SIMGOLF_OPTIONS_FILE:path.join(root,'build/final/options.ini'),
      SIMGOLF_DISPLAY:'render=3840x2160;canvas=auto;ui_scale=auto;vsync=0;fps=60'
    }});
    try {
      await instances.waitTitle(inst);
      const ui=new UI(inst,symbols);
      if(phase==='reload') {
        // Loading clears the game's pause. Stop at its first real course tick
        // instead of assuming that the saved pause survives loading.
        await inst.bridge.request('pause_at',{addr:0x834170,value:savedTick+1});
        ui.waitCourse=async(timeoutMs=60000)=>{
          const t0=Date.now();
          while(Date.now()-t0<timeoutMs) {
            const tick=await symbols.read(inst.bridge,'tick');
            const ping=await inst.bridge.request('ping');
            // hud reports which interface style is enabled, not load readiness.
            if(tick===savedTick+1 && !ping.modal) return Date.now()-t0;
            await new Promise(r=>setTimeout(r,100));
          }
          const ping=await inst.bridge.request('ping');
          throw Error(`saved course did not settle: tick ${await symbols.read(inst.bridge,'tick')}, expected ${savedTick+1}, modal ${ping.modal}`);
        };
      }
      const loaded=await ui.load(phase==='load-save'?save:saved);
      // Keep menus and keyboard input live while freezing simulation.
      await symbols.write(inst.bridge,'paused_in_game',1);
      await symbols.write(inst.bridge,'fast_mode_flag',0);
      // This authored 158x158 course has its holes around (89,67); its old
      // saved camera opens over empty land at (25,25).
      await symbols.write(inst.bridge,'camera_tile_x',89);
      await symbols.write(inst.bridge,'camera_tile_y',67);
      await inst.bridge.request('resume');
      await new Promise(r=>setTimeout(r,1000));
      await instances.screenshot(inst,path.join(out,`${phase}-4k.png`),2,true);
      const money=await symbols.read(inst.bridge,'money');
      const width=await symbols.read(inst.bridge,'map_width');
      if(width!==158) throw Error(`expected player scale 158, got ${width}`);
      if(phase==='load-save') {
        firstMoney=money;
        await ui.save('Faster Loading Test');
        savedTick=await symbols.read(inst.bridge,'tick');
        saved=path.join(inst.dir,'user','Saved Games','Faster Loading Test.sve');
        if(!fs.existsSync(saved)||!fs.existsSync(saved+'.camera-tiles')||!fs.existsSync(saved+'.mods.toml')) throw Error('save or verified companions missing');
        // Keep it outside instance cleanup for the fresh-process reload.
        const fixed=path.join(out,'Faster Loading Test.sve');
        for(const suffix of ['', '.camera-tiles','.mods.toml']) fs.copyFileSync(saved+suffix,fixed+suffix);
        saved=fixed;
      } else if(money!==firstMoney) throw Error(`money changed ${firstMoney} -> ${money}`);
      receipts.push({phase,width,money,loaded,instance:inst.dir});
    } finally {
      await instances.stop(inst.id);
      if(fs.existsSync(inst.log)) fs.copyFileSync(inst.log,path.join(out,`${phase}.log`));
      if(inst.exited!==0) throw Error(`owned game exit ${inst.exited}`);
    }
  }
  if(sha(save)!==sourceHash||sha(exe)!==exeHash) throw Error('source save or clean binary changed');
  fs.writeFileSync(path.join(out,'result.json'),JSON.stringify({pass:true,sourceHash,exeHash,receipts},null,2));
  console.log('PASS clean-build 4K: 158x158 source course load, real save and companions, fresh-process reload, money equal, source save and exe unchanged, owned exits0');
} finally { await instances.stopAll(); }

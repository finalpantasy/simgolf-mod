// Fresh optimized 158x158 course, real UI save, and a fresh-process reload.
import fs from 'node:fs';
import path from 'node:path';
import { Instances } from '../../tools/mcp/simgolf/lib/instances.js';
import { Symbols } from '../../tools/mcp/simgolf/lib/symbols.js';
import { UI } from '../../tools/mcp/simgolf/lib/ui.js';
const root=path.resolve(import.meta.dirname,'../..'),out=path.join(root,'build/course-loading-roundtrip');
fs.mkdirSync(out,{recursive:true});
const instances=new Instances(root),symbols=new Symbols(path.join(root,'data/symbols.json'));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let saved,savedTick,money,camera;
const results=[];
try {
  for(const phase of ['new-save','reload']) {
    const inst=await instances.launch({exe:'build/final/golf.exe',gameDir:'F:/dev/simgolf/game',
      mods:'[performance]\nfast_loading=1\nfast_course_loading=1\n',env:{
        SIMGOLF_FRONTEND:'frosted_mint',SIMGOLF_DIALOGS:'original',SIMGOLF_ART_DEFAULT:'upscaled',
        SIMGOLF_MAP_SCALE:'10',SIMGOLF_SEED:'12345',
        SIMGOLF_DISPLAY:'render=3840x2160;canvas=auto;ui_scale=auto;vsync=0;fps=60',
        SIMGOLF_TERRAIN_VERIFY:'1',
      }});
    try {
      await instances.waitTitle(inst);
      const ui=new UI(inst,symbols),b=inst.bridge;
      if(phase==='new-save') await ui.newGame('sandbox');
      else {
        await b.request('pause_at',{addr:0x834170,value:savedTick+1});
        ui.waitCourse=async()=>{
          const end=Date.now()+60000;
          while(await symbols.read(b,'tick')!==savedTick+1) {
            if(Date.now()>end)throw Error('reloaded course did not reach its first tick');
            await sleep(100);
          }
        };
        await ui.load(saved);
      }
      await symbols.write(b,'paused_in_game',1);
      if(phase==='new-save') camera={x:await symbols.read(b,'camera_tile_x'),y:await symbols.read(b,'camera_tile_y')};
      else {
        // The original loader opens this new save at25,25. Frame the same
        // authored location for visual comparison; this is not a camera fix.
        await symbols.write(b,'camera_tile_x',camera.x);
        await symbols.write(b,'camera_tile_y',camera.y);
      }
      await b.request('resume');await sleep(500);
      const width=await symbols.read(b,'map_width'),cash=await symbols.read(b,'money');
      if(width!==158)throw Error('wrong map size after creation/reload');
      await instances.screenshot(inst,path.join(out,phase+'-4k.png'),2,true);
      if(phase==='new-save') {
        money=cash;
        await ui.save('Course Loading Check');
        savedTick=await symbols.read(b,'tick');
        const from=path.join(inst.dir,'user/Saved Games/Course Loading Check.sve');
        saved=path.join(out,'Course Loading Check.sve');
        for(const suffix of ['','.camera-tiles','.mods.toml']) {
          if(!fs.existsSync(from+suffix))throw Error('save or companion missing');
          fs.copyFileSync(from+suffix,saved+suffix);
        }
      } else if(cash!==money)throw Error('money changed during save/reload');
      results.push({phase,width,cash,camera,tick:await symbols.read(b,'tick')});
    } finally {
      await instances.stop(inst.id);fs.copyFileSync(inst.log,path.join(out,phase+'.log'));
      if(inst.exited!==0)throw Error(`owned game exit ${inst.exited}`);
    }
  }
  fs.writeFileSync(path.join(out,'result.json'),JSON.stringify({pass:true,results},null,2));
  console.log('PASS fresh optimized158course: real UI save+companions, fresh-process reload, money equal, 4K captures');
} finally {await instances.stopAll();}

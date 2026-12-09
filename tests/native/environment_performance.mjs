// Timed, uncaptured steady sections. Presentation timings are distinct from simulation FPS.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
import {readBmp} from '../../tools/mcp/simgolf/lib/png.js';
const root=process.cwd(), games=new Instances(root);
const out=path.join(root,process.env.SIMGOLF_PERF_OUT || 'build/environment-performance');
fs.mkdirSync(out,{recursive:true});
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const hash=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const source=process.env.SIMGOLF_PERF_SAVE ? path.resolve(process.env.SIMGOLF_PERF_SAVE) : null;
const selected=process.env.SIMGOLF_PERF_PROFILES ? new Set(process.env.SIMGOLF_PERF_PROFILES.split(',')) : null;
const zoom=Number(process.env.SIMGOLF_PERF_ZOOM||4);
const casts=process.env.SIMGOLF_PERF_CAST_SHADOWS;
assert.ok(casts===undefined||['0','1'].includes(casts),'Optional cast-shadow fixture switch');
const wetReview=process.env.SIMGOLF_PERF_WET_REVIEW==='1';
assert.ok([1,2,4].includes(zoom),'Original zoom range');
const receipt={binarySha256:hash('build/native/golf.exe'),runs:[],
  harnessSha256:hash('tests/native/environment_performance.mjs'),selectedProfiles:selected?[...selected]:null,
  sourceSave:source,sourceSaveSha256:source ? hash(source) : null,castShadowsOverride:casts??null,wetReview,
  limitations:'One seeded fresh or explicitly selected saved course, active simulation, actual zoom recorded, 60fps cap, RelWithDebInfo native build. Actual map size/population recorded; no largest-map certification. No captures inside timed sections.'};
const save=()=>fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2));
try {
  for(const size of (process.env.SIMGOLF_PERF_SIZES || '1920x1080,3840x2160').split(',')) {
    const dir=path.join(out,size);fs.mkdirSync(dir,{recursive:true});
    const game=await games.launch({waitMs:90000,gameDir:path.join(root,'build/runtime-game'),
      mods:'[environment]\nenabled=0\n'+(casts===undefined?'':`cast_shadows=${casts}\n`)+(wetReview?'black_background=1\nreduced_flashes=0\nrain_strength=1\nwet_surfaces=1\nsplashes=1\n':'')+'[art]\nlook=original\ntrees=upscaled\nbuildings=upscaled\npeople=upscaled\n',
      env:{SIMGOLF_DIALOGS:'original',SIMGOLF_FRONTEND:'original',SIMGOLF_SEED:'2',SIMGOLF_ART_DEFAULT:'upscaled',SIMGOLF_ART_DIR:'F:/dev/simgolf/art_local/upscaled',SIMGOLF_DISPLAY:`render=${size};canvas=auto;window=1280x720;vsync=0;fps=60;fpslog=${path.join(dir,'frames.csv').replaceAll('\\','/')}`}});
    const b=game.bridge;
    await games.waitTitle(game);
    const symbols=new Symbols(path.join(root,'data/symbols.json'));
    const ui=new UI(game,symbols);
    if(source)await ui.load(source);else await ui.newGame('sandbox');
    const width=await symbols.read(b,'map_width');
    if(process.env.SIMGOLF_PERF_ATMOSPHERE){
      let region=-1;for(let i=0;i<17;i++){const value=(await b.request('peek',{addr:0x571fd8+i*46,type:'str',len:24})).value;if(/scotland/i.test(value))region=i;}
      assert.ok(region>=0);await b.request('poke',{addr:0x59bf90,type:'i32',value:region});receipt.airRegionFixture=region;
    }
    if(process.env.SIMGOLF_PERF_CENTER==='1'){
      // Camera-only fixture, outside all timing sections; never alter the save.
      await symbols.write(b,'camera_tile_x',Math.floor(width/2));
      await symbols.write(b,'camera_tile_y',Math.floor(width/2));
    }
    await b.request('move',{x:600,y:400});await wait(4000);
    assert.equal((await b.request('peek',{addr:0x4c2844,type:'u32'})).value,4);
    for(let current=4;current>zoom;current/=2){
      await b.request('text',{text:'x'});await wait(450);
    }
    assert.equal((await b.request('peek',{addr:0x4c2844,type:'u32'})).value,zoom,'Requested real camera zoom');
    const run={size,instance:game.dir,mapWidth:await symbols.read(b,'map_width'),
      golfersOnCourse:await symbols.read(b,'golfers_on_course'),zoom,
      camera:[await symbols.read(b,'camera_tile_x'),await symbols.read(b,'camera_tile_y')],segments:[]};
    receipt.runs.push(run);save();
    const preflight=path.join(dir,'preflight.bmp');
    await b.request('hdshot',{path:path.resolve(preflight).replaceAll('\\','/'),fresh:2});
    const image=readBmp(fs.readFileSync(preflight));let visible=0,total=0;
    for(let y=Math.floor(image.height*.2);y<image.height*.85;y+=8)
      for(let x=Math.floor(image.width*.1);x<image.width*.9;x+=8){
        const p=(y*image.width+x)*3;total++;
        if(Math.max(image.rgb[p],image.rgb[p+1],image.rgb[p+2])>24)visible++;
      }
    run.preflightVisibleFraction=visible/total;save();
    assert.ok(run.preflightVisibleFraction>.1,'Course terrain must be visible before timing');
    for(const [name,config] of [
      ['original',{enabled:'0'}],
      ['day',{enabled:'1',hour:'14',weather:'clear',day_night:'0',cloud_strength:'0.65'}],
      ...(process.env.SIMGOLF_PERF_ATMOSPHERE ? [
        ['golden',{hour:'17.2',weather:'clear',shader:'1'}],
        ['mist',{hour:'7',weather:'cloudy',cloud_strength:'.5'}],
      ]:[]),
      ['rain',{weather:'rain'}],
      ['cycle',{weather:'clear',day_night:'1',cycle_minutes:'1'}],
      ...(process.env.SIMGOLF_PERF_STORM ? [
        ['storm',{weather:'storm',day_night:'0',hour:'14',shader:'1'}],
        ['night',{weather:'clear',hour:'0'}],
        ...(process.env.SIMGOLF_PERF_MOON ? [
          ['moonlight-off',{moon_strength:'0'}],
          ['moonlight-on',{moon_strength:'.18'}],
        ]:[]),
        ['fallback',{shader:'0'}],
        ['shader-restored',{shader:'1'}],
      ] : []),
      ...(process.env.SIMGOLF_PERF_ATMOSPHERE ? [
        ['storm-fallback',{enabled:'1',weather:'storm',rain_strength:'1',hour:'14',shader:'0'}],
        ['mist-fallback',{weather:'cloudy',cloud_strength:'.5',hour:'7',shader:'0'}],
      ]:[]),
      ...(process.env.SIMGOLF_PERF_DIAGNOSE ? [
        ['day-no-cast',{day_night:'0',hour:'14',cast_shadows:'0'}],
        ['day-no-terrain',{cast_shadows:'1',lighting:'0'}],
        ['day-repeat',{lighting:'1'}],
      ] : []),
    ]) {
      for(const [key,value] of Object.entries(config))await b.request('mods_set',{key:`environment.${key}`,value});
      // Apply the normal cumulative configuration even when only selected
      // stages are timed, so selecting storm still enables the environment.
      if(selected&&!selected.has(name))continue;
      await wait(Number(process.env.SIMGOLF_PERF_WARMUP_MS || 2500));
      const start=await b.request('perf');start.simulationTick=await symbols.read(b,'tick');
      await wait(Number(process.env.SIMGOLF_PERF_SAMPLE_MS || 6000));
      const end=await b.request('perf');end.simulationTick=await symbols.read(b,'tick');
      assert.ok(end.simulationTick>start.simulationTick,`${size}/${name}: original game tick advances`);
      assert.ok(end.ticks>start.ticks,`${size}/${name}: real simulation must advance`);
      assert.ok(end.real_ms-start.real_ms>=5900,'Timed section length');
      run.segments.push({name,start,end});
      await games.screenshot(game,path.join(dir,`${name}.png`),2,true);
      save();
    }
    assert.ok(run.segments.length>0,'At least one timed profile');
    if(selected)assert.equal(run.segments.length,selected.size,'Every requested profile is available');
    // Let asynchronous frame logging advance beyond the final sample before shutdown.
    await wait(2500);
    await b.request('quit',{code:0});if(game.exited===null)await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('Shutdown timeout')),30000);game.ps.once('exit',()=>{clearTimeout(timer);resolve();});});const stop=await games.stop(game.id);assert.equal(stop.exit,0);run.stop=stop;
    fs.copyFileSync(game.log,path.join(dir,'game.log'));
    const rawLog=fs.readFileSync(path.join(dir,'frames.csv'),'utf8');
    const lines=rawLog.split(/\r?\n/);
    if(rawLog.endsWith('\n'))lines.pop();
    else run.incompleteTailOutsideMeasurements=lines.pop();
    const keys=lines.shift().split(',');
    const rows=lines.map(line=>Object.fromEntries(line.split(',').map((v,i)=>[keys[i],Number(v)])));
    assert.ok(rows.every(r=>Number.isFinite(r.t_ms)&&Number.isFinite(r.frame_ms)&&r.frame_ms>0),'Valid timing columns');
    assert.ok(rows.every((r,i)=>i===0||r.t_ms>rows[i-1].t_ms),'Monotonic frame clock');
    assert.ok(rows.at(-1).t_ms>Math.max(...run.segments.map(s=>s.end.real_ms)),
      'Complete frame log covers every measurement before any truncated shutdown tail');
    for(const s of run.segments) {
      const samples=rows.filter(r=>r.t_ms>s.start.real_ms+100 && r.t_ms<s.end.real_ms).map(r=>r.frame_ms).sort((a,b)=>a-b);
      assert.ok(samples.length>=60,'At least 60 fresh presented frames per section');
      const q=p=>samples[Math.floor((samples.length-1)*p)];
      s.presentation={frames:samples.length,medianMs:q(.5),p95Ms:q(.95),p99Ms:q(.99),maxMs:samples.at(-1),over33:samples.filter(v=>v>33.333).length};
      console.log(`${size} ${s.name}: ${JSON.stringify(s.presentation)}`);
    }
    save();
  }
  if(source)assert.equal(hash(source),receipt.sourceSaveSha256,'Source save remains unchanged');
  receipt.result='PASS environment performance: timed sections, real simulation advance, clean exits';save();
  console.log('PASS environment performance: timed sections, real simulation advance, clean exits');
} catch(e){receipt.error=String(e);save();throw e;} finally {await games.stopAll();}

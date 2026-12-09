// Actual hidden, muted pointer-input coverage of transport speed and pause.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const lib = f => import(pathToFileURL(path.join(root, 'tools/mcp/simgolf/lib', f)).href);
const {Instances} = await lib('instances.js'), {Symbols} = await lib('symbols.js'), {UI} = await lib('ui.js');
if (!process.env.GAMELOCK_SLOT) throw Error('Machine game lease required');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const out = path.join(root, 'build/toolbar-speed');
fs.mkdirSync(out, {recursive:true});
const optionsFile = path.join(out, `options-${process.pid}.ini`);
const instances = new Instances(root);
let inst, n = 0;
const check = (ok, label) => { console.log(`${ok ? 'PASS' : 'FAIL'}: ${label}`); if (!ok) throw Error(label); n++; };
const watchdog = setTimeout(async () => { await instances.stopAll(); process.exit(1); }, 360000);
try {
  for (const render of [1080, 2160]) {
    inst = await instances.launch({env:{
      SIMGOLF_DISPLAY:`display=windowed;window=1920x1080;render=${render*16/9}x${render};vsync=0;fps=60`,
      SIMGOLF_FRONTEND:'original', SIMGOLF_DIALOGS:'frosted_mint', SIMGOLF_OPTIONS_LOG:'1',
      SIMGOLF_OPTIONS_FILE:optionsFile,
    }});
    const B = inst.bridge, S = new Symbols(path.join(root, 'data/symbols.json')), ui = new UI(inst, S);
    await instances.waitTitle(inst);
    await ui.load(path.join(root, 'game/Saved Games/Showcase Resort.sve'));
    const click = async (x,y=34) => {
      await B.request('wmove',{x,y}); await sleep(150);
      await B.request('wclick',{x,y}); await sleep(700);
    };
    const tick = () => S.read(B, 'tick');
    const paused = async () => Number((await B.request('peek',{addr:'0x59e7b8',type:'u32'})).value) & 4;
    const clock = () => B.request('speed',{});
    const shot = name => instances.screenshot(inst,path.join(out,`${render}-${name}.png`),3,true);
    check((await clock()).game_speed === (render===1080 ? 1 : 4), `${render}: profile restores selected speed`);
    if (render===2160) await click(1868); // restored 4x -> 1x
    if (await paused()) await click(1764);
    for (const expected of [2,3,4,1]) {
      await click(1868);
      const a = await clock(); await sleep(1100); const b = await clock();
      check(b.game_speed===expected && b.effective_speed===expected, `${render}: pointer selects ${expected}x`);
      const rate = (b.clock_ms-a.clock_ms)/(b.real_ms-a.real_ms);
      check(Math.abs(rate-expected)<0.08, `${render}: actual clock rate ${rate.toFixed(3)}x`);
      await B.request('wmove',{x:1200,y:300}); await shot(`${expected}x`);
      await click(1808);
      check(!!(await paused()), `${render}: pause button at ${expected}x`);
      const t = await tick(); await sleep(1100);
      check(await tick()===t, `${render}: simulation stops at ${expected}x`);
      await click(1764);
      const r = await tick(); await sleep(1100);
      check(!(await paused()) && await tick()>r, `${render}: play resumes at ${expected}x`);
    }
    await click(1808); await click(1868);
    check(!!(await paused()) && (await clock()).game_speed===2, `${render}: changing speed preserves pause`);
    const t = await tick(); await sleep(1000); check(await tick()===t, `${render}: speed click cannot restart simulation`);
    await click(1868); await click(1868); // 4x
    check(/^speed=4$/m.test(fs.readFileSync(optionsFile,'utf8')), `${render}: selected 4x persists in isolated options`);
    await B.request('key',{name:'F12'}); await sleep(900);
    // Options layout logging exposes actual tab and segment centres in render pixels.
    const layout = tab => {
      const lines=fs.readFileSync(inst.log,'utf8').split(/\r?\n/);
      const line=lines.filter(l=>l.includes(`options: layout tab ${tab} `)&&l.endsWith(' end')).at(-1);
      if(!line) throw Error(`Missing Options tab ${tab} layout`);
      const scale=1920/Number(/target (\d+)x/.exec(line)[1]), result={};
      for(const m of line.matchAll(/ ([a-z]+\d*(?:s\d+)?) (-?\d+),(-?\d+)/g)) result[m[1]]=[Math.round(m[2]*scale),Math.round(m[3]*scale)];
      return result;
    };
    await click(...layout(0).tab1); await sleep(900);
    const G=layout(1); check(!!G.row0s5, `${render}: Options retains six speed choices including 4x`);
    await shot('options-4x');
    await click(...G.row0s1); await B.request('key',{name:'Escape'}); await sleep(800);
    check((await clock()).game_speed===2, `${render}: Options changes toolbar speed to 2x`);
    await click(1868); check((await clock()).game_speed===3, `${render}: toolbar continues from Options selection`);
    await click(1868); await shot('paused-4x');
    await B.request('mods_set',{key:'ui.speed_button',value:'0'}); await sleep(800); await shot('original-controls');
    await click(1830); check(!(await paused()), `${render}: old-layout switch restores original play position`);
    check(!/FATAL|access violation|unhandled exception/i.test(fs.readFileSync(inst.log,'utf8')), `${render}: no runtime crash`);
    fs.copyFileSync(inst.log,path.join(out,`${render}-runtime.log`));
    await instances.stop(inst.id); inst=null;
  }
  console.log(`PASS: ${n} toolbar speed input, timing, pause, Options and persistence checks`);
} catch(e) { console.log('FAIL: '+e.stack); process.exitCode=1; }
finally { clearTimeout(watchdog); if(inst) fs.copyFileSync(inst.log,path.join(out,'failed-runtime.log')); await instances.stopAll(); }

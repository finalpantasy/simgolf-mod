// task-112 bugs 1 and 2: Esc order and the tray staying open while a tool places. Showcase Resort, hidden
// desktop, muted, window 1920x1080. For each toolbar layout:
//   - arm the Sand tool in the Course tray (dock mode 0, tool 7), click the course twice (it places sand):
//     the tray must NOT tuck ("hud: tray tucked") and the dock stays on the Course tray,
//   - press Esc step by step: "hud: esc" must log bar (jwe only), tray (folding layouts) or close (regular),
//     then tool (the tool is cancelled, the dock closes), then menu (the Menu opens, Esc closes it).
//   node tests/native/hud_bugs.mjs <label> <shots-dir> [exe]
// Exit 0 pass, 1 fail, 3 cannot run.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const lib = (f) => import(pathToFileURL(path.join(root, 'tools/mcp/simgolf/lib', f)).href);
const { Instances } = await lib('instances.js');
const { Symbols } = await lib('symbols.js');
const { UI } = await lib('ui.js');
const { bmpToPng } = await lib('png.js');
const [label, shotsDir, exe] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}: ${what}`); if (!ok) fails++; };
const save = path.join(root, 'game', 'Saved Games', 'Showcase Resort.sve');
if (!fs.existsSync(save)) { console.log('skip: Showcase Resort.sve missing'); process.exit(3); }
fs.mkdirSync(shotsDir, { recursive: true });
const ART = process.env.SIMGOLF_ART_DIR || 'F:/dev/simgolf/art_local/upscaled';
const display = `display=windowed;window=1920x1080;art_dir=${ART};art=upscaled`;
const instances = new Instances(root);
const inst = await instances.launch({ exe, env: { SIMGOLF_DISPLAY: display } });
const B = inst.bridge;
const DOCK = 0x567afc, TERRAIN = 0x4c2848;
try {
  await instances.waitTitle(inst);
  const ui = new UI(inst, new Symbols(path.join(root, 'data', 'symbols.json')));
  await ui.load(save);
  await sleep(6000);
  const lines = () => fs.readFileSync(inst.log, 'utf8').split(/\r?\n/);
  const mark = () => lines().length;
  const since = (m, re) => lines().slice(m).filter((l) => re.test(l));
  const peek = (a) => B.request('peek', { addr: a, type: 'i32' }).then((r) => r.value);
  const poke = (a, v) => B.request('poke', { addr: a, type: 'i32', value: v });
  const shot = async (name) => {
    const bmp = path.resolve(shotsDir, name + '.bmp').replaceAll('\\', '/');
    await B.request('hdshot', { path: bmp });
    fs.writeFileSync(path.join(shotsDir, name + '.png'), bmpToPng(fs.readFileSync(bmp)));
    fs.rmSync(bmp);
  };
  const esc = async () => {
    const m = mark();
    await B.request('key', { name: 'Escape' });
    await sleep(2500);   // the game needs a moment to close the dock
    const t0 = Date.now();
    let l;
    while (!(l = since(m, /hud: esc /).pop()) && Date.now() - t0 < 6000) await sleep(200);   // golf.log trails the game by a moment
    return l ? /hud: esc (\w+)/.exec(l)[1] : '(none: the game got it)';
  };
  for (const layout of ['jwe', 'regular', 'compact', 'minimal']) {
    await B.request('mods_set', { key: 'ui.hud_density', value: layout });
    await sleep(1500);
    await poke(DOCK, 0);
    await poke(TERRAIN, 7);
    await sleep(800);
    if (layout === 'jwe') { await B.request('wclick', { x: 36, y: 1044 }); await sleep(1200); await B.request('wclick', { x: 76, y: 1044 }); await sleep(1500); await poke(DOCK, 0); await poke(TERRAIN, 7); await sleep(1500); }
    await shot(`${label}_${layout}_1_tray`);
    // placing: two clicks on the course
    const m = mark();
    await B.request('wclick', { x: 900, y: 450 });
    await sleep(1500);
    await B.request('wclick', { x: 960, y: 480 });
    await sleep(4000);
    await shot(`${label}_${layout}_2_after_placing`);
    check(since(m, /hud: (tray tucked|bar collapsed)/).length === 0, `${layout}: placing terrain does not tuck the tray`);
    check((await peek(DOCK)) === 0, `${layout}: the Course tray (dock 0) is still the open tool after placing`);
    // Esc in order
    const steps = [];
    for (let i = 0; i < 4; i++) {
      const w = await esc();
      steps.push(w);
      if (w === 'menu') break;
    }
    const want = layout === 'jwe' ? ['bar', 'tool', 'menu'] : layout === 'regular' ? ['close', 'menu'] : ['tray', 'tool', 'menu'];
    if (process.env.HUD_DEBUG) console.log(lines().filter((l) => /hud: (esc|state|click|tray|bar)/.test(l)).slice(-14).join(String.fromCharCode(10)));
    check(JSON.stringify(steps) === JSON.stringify(want), `${layout}: Esc steps ${steps.join(' > ')} (want ${want.join(' > ')})`);
    if (steps[steps.length - 1] === 'menu') {
      await sleep(1500);
      await shot(`${label}_${layout}_3_menu`);
      await B.request('key', { name: 'Escape' });   // the Menu closes with Esc
      await sleep(1500);
      check((await peek(DOCK)) > 4 || (await peek(DOCK)) < 0, `${layout}: the dock is closed after the Esc steps`);
    }
  }
} catch (e) {
  console.log('error: ' + (e.stack || e));
  fails++;
} finally {
  await instances.stopAll();
}
process.exit(fails ? 1 : 0);

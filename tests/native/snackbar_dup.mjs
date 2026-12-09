// tests/native/snackbar_dup.mjs (card task-48): a snack bar is already built. Hidden
// desktop, muted, through the game bridge, on the Showcase Resort save (11 snack bars).
// Run by tests/native/snackbar_dup.sh; not for hand use.
//
//   node tests/native/snackbar_dup.mjs <label> <jwe|scripted|original> <fix 1|0> <SIMGOLF_DISPLAY|default> <shots-dir>
//
//   jwe       the default Frosted Mint HUD, real window clicks (wclick): toolbar Buildings, then the tile
//   scripted  the same HUD on the 800x600 canvas, scripted clicks on the old wheel and tray (what the
//             bridge, tools/showcase and the card's first report used)
//   original  ui.hud=original: the original wheel and tray
//   fix       [fixes] building_overlap: 1 (default) or 0 (the original rule)
//
// Steps and checks:
//   1. click the Snack Bar tile of the Buildings tray: only the build tool is picked (tool 7), no
//      building is added and no money is spent (this never placed anything, in any layout)
//   2. with the tool armed, click the course ON an existing snack bar's tile: the cause of the
//      overlapping duplicate. fix=1: nothing placed, no money spent, tool still armed.
//      fix=0 (the original game's rule): a second snack bar is placed on top and its price taken
//   3. click free ground: a snack bar is placed (+1 building, price taken), the tool resets
//   4. click the tile again with the pointer resting on a snack bar: nothing placed
// Prints "ok" / "FAIL" lines; exit 0 when none failed, 1 otherwise, 3 when it cannot run.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const lib = (f) => import(pathToFileURL(path.join(root, 'tools/mcp/simgolf/lib', f)).href);
const { Instances } = await lib('instances.js');
const { Symbols } = await lib('symbols.js');
const { UI } = await lib('ui.js');
const { bmpToPng } = await lib('png.js');
const { tileToScreen } = await lib('tiles.js');

const [label, mode, fixArg, display, shotsDir] = process.argv.slice(2);
const fix = fixArg !== '0';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}: ${what}`); if (!ok) fails++; };

const save = path.join(root, 'game', 'Saved Games', 'Showcase Resort.sve');
if (!fs.existsSync(save)) { console.log(`skip: ${save} missing`); process.exit(3); }
fs.mkdirSync(shotsDir, { recursive: true });

const iniLines = [];
if (mode === 'original') iniLines.push('[ui]', 'hud=original');
iniLines.push('[fixes]', `building_overlap=${fix ? 1 : 0}`);
const instances = new Instances(root);
const inst = await instances.launch({
  mods: iniLines.join('\n') + '\n',
  env: display === 'default' ? {} : { SIMGOLF_DISPLAY: display },
});
const B = inst.bridge;
try {
  await instances.waitTitle(inst);
  const symbols = new Symbols(path.join(root, 'data', 'symbols.json'));
  const ui = new UI(inst, symbols);
  await ui.load(save);
  const logLines = () => fs.existsSync(inst.log) ? fs.readFileSync(inst.log, 'utf8').split(/\r?\n/) : [];

  const canvas = /hd: game canvas (\d+)x(\d+)/.exec(logLines().join('\n'));
  const cw = canvas ? +canvas[1] : 800, ch = canvas ? +canvas[2] : 600;
  const win = /window=(\d+)x(\d+)/.exec(display);
  const winW = win ? +win[1] : cw;
  const k = winW / cw;   // window px per canvas px
  const dy = ch - 600;   // the original 800x600 layout sits at the bottom of a taller canvas
  const real = mode === 'jwe';   // real window clicks; the others click in canvas pixels
  console.log(`${label}: ${mode}, fix ${fix ? 'on' : 'off'}, canvas ${cw}x${ch}, window ${winW}`);

  const i32 = async (a) => (await B.request('peek', { addr: a, type: 'i32' })).value;
  const buildings = async () => {
    const v = [];
    for (let c = 0; c < 256; c += 128) v.push(...(await B.request('peek', { addr: 0x58bcb8 + c * 16, type: 'u8', count: 16 * 128 })).value);
    const out = [];
    for (let i = 0; i < 256; i++) {
      const o = i * 16, type = v[o] | (v[o + 1] << 8);
      if (type !== 0xffff && type) out.push({ i, type, x: v[o + 2] | (v[o + 3] << 8), y: v[o + 4] | (v[o + 5] << 8) });
    }
    return out;
  };
  const snap = async (tag) => {
    const b = await buildings();
    const s = { n: b.length, snacks: b.filter((x) => x.type === 7).length, money: await i32('0x571fd4'), tool: await i32('0x4c2854'), dock: await i32('0x567afc') };
    console.log(`${label}: ${tag}: ${JSON.stringify(s)}`);
    return { ...s, b };
  };
  const shot = async (name) => {
    try {
      const bmp = path.resolve(shotsDir, name + '.bmp').replaceAll('\\', '/');
      await B.request(real ? 'hdshot' : 'screenshot', { path: bmp, fresh: 3 });
      fs.writeFileSync(path.join(shotsDir, name + '.png'), bmpToPng(fs.readFileSync(bmp)));
      fs.rmSync(bmp);
    } catch (e) { console.log(`${label}: (shot ${name} failed: ${e.message})`); }
  };
  // clicks: window pixels for the real mouse, canvas pixels (scripted) for the others
  const course = async (cx, cy, move = false) => {   // a point of the course view, in canvas pixels
    if (real) return B.request(move ? 'wmove' : 'wclick', { x: Math.round(cx * k), y: Math.round(cy * k) });
    return B.request(move ? 'move' : 'click', { x: Math.round(cx), y: Math.round(cy) });
  };
  const old = async (x, y) => B.request('click', { x, y: y + dy });   // a point of the original 800x600 layout
  const tileOnScreen = async (e) => {
    await B.request('poke', { addr: '0x4c2ba0', type: 'i32', value: e.x });
    await B.request('poke', { addr: '0x4c2ba4', type: 'i32', value: e.y });
    await sleep(1500);
    const t = await tileToScreen(symbols, B, e.x, e.y);
    if (!t.screen) throw new Error(`tile ${e.x},${e.y} is not in view`);
    return t.screen;
  };
  // Open the actual bar/tray state. Escape on an already collapsed bar can open
  // the Menu, so it cannot establish the starting state for these clicks.
  const hudValue = (kind) => {
    const re = new RegExp('^hud: ' + kind + ' (open|collapsed|shown|tucked)$');
    const match = logLines().map((line) => re.exec(line)).filter(Boolean).pop();
    return match ? match[1] : null;
  };
  const waitHud = async (test, what) => {
    const end = Date.now() + 10000;
    while (Date.now() < end) {
      if (await test()) return;
      await sleep(100);
    }
    throw new Error('HUD did not become ready: ' + what);
  };
  const jweBuildings = async () => {
    if ((await B.request('ping')).modal) {
      await B.request('key', { name: 'Escape' });
      await waitHud(async () => !(await B.request('ping')).modal, 'close the active popup');
    }
    await waitHud(() => hudValue('bar') !== null, 'published bar state');
    await waitHud(() => hudValue('tray') !== null, 'published tray state');
    if (hudValue('bar') !== 'open') {
      await B.request('wclick', { x: 36, y: 1044 });
      await waitHud(() => hudValue('bar') === 'open', 'open bar');
    }
    if ((await i32('0x567afc')) !== 1 || hudValue('tray') !== 'shown') {
      await B.request('wclick', { x: 116, y: 1044 });
      await waitHud(async () => (await i32('0x567afc')) === 1 && hudValue('tray') === 'shown', 'Buildings tray');
    }
  };
  const pickTile = async () => {   // the Snack Bar tile of the Buildings tray (open already)
    if (real) await B.request('wclick', { x: 104, y: 980 });   // jwe tray (task-57 slim layout), y 980, x 49 + 55 * 1 (hud_click_jwe.txt)
    else await old(463, 531);   // original tray: x 383 + 80 * 1, y 531
  };

  // the tool is Snack Bar (7): the tile, after the toolbar's Buildings button when the tray is tucked away or closed
  const arm = async () => {
    for (let i = 0; i < 4 && (await i32('0x4c2854')) !== 7; i++) {
      await pickTile();
      await sleep(1500);
      if ((await i32('0x4c2854')) === 7) break;
      if (real) await jweBuildings();
      else await old(117, 496);
      await sleep(1500);
    }
  };

  await symbols.write(B, 'paused_in_game', 1);
  await sleep(1500);
  if (!real) await B.request('key', { name: 'Escape' });
  await sleep(800);
  const s0 = await snap('start');
  check(s0.snacks >= 1, `a snack bar is already built (${s0.snacks})`);
  const snack = s0.b.filter((x) => x.type === 7).pop();

  // 1. the dock: Buildings, then the Snack Bar tile
  if (real) await jweBuildings();   // jwe toolbar: the bar button, then Buildings (hud_click_jwe.txt)
  else await old(117, 496);   // the wheel's Add Buildings
  await sleep(1800);
  await pickTile();
  await sleep(2200);
  await shot('after_tile');
  const s1 = await snap('after the Snack Bar tile');
  check(s1.dock === 1 && s1.tool === 7, `the Snack Bar build tool is picked (tool ${s1.tool}, tray ${s1.dock})`);
  check(s1.n === s0.n, `the dock click placed no building (${s0.n} -> ${s1.n})`);
  check(s1.money === s0.money, `the dock click spent no money (${s0.money} -> ${s1.money})`);

  // 2. a click on the course ON an existing snack bar
  const centered = (await B.request('mods_get', {key:'ui.place_center'})).value === '1';
  const size = (await B.request('peek', {addr:0x4c26c0 + 7*0x14,type:'i8'})).value + await i32(0x5a8c38 + 7*4);
  const offset = centered && size >= 2 && size <= 8 ? Math.floor(size/2) : 0;
  console.log(`${label}: existing origin ${snack.x},${snack.y}, footprint ${size}, cursor offset ${offset}`);
  const [sx, sy] = await tileOnScreen({x:snack.x+offset,y:snack.y+offset});
  await course(sx, sy, true);
  await sleep(1200);
  await shot('hover_on_snack');
  await course(sx, sy);
  await sleep(2200);
  await shot('click_on_snack');
  const s2 = await snap('after a course click on an existing snack bar');
  if (fix) {
    check(s2.n === s1.n && s2.money === s1.money, `no overlapping duplicate (buildings ${s1.n} -> ${s2.n}, money ${s1.money} -> ${s2.money})`);
    check(s2.tool === 7, `the tool stays armed after the refused click (tool ${s2.tool})`);
  } else {
    check(s2.n === s1.n + 1 && s2.money < s1.money, `fix off: the original rule, a duplicate lands on the snack bar (buildings ${s1.n} -> ${s2.n}, money ${s1.money} -> ${s2.money})`);
    const dup = s2.b.filter((x) => x.type === 7 && x.x === snack.x && x.y === snack.y);
    check(dup.length === 2, `fix off: two snack bars stand on tile ${snack.x},${snack.y} (${dup.length})`);
  }

  // 3. free ground still takes a snack bar
  let cur = s2;
  if (cur.tool !== 7) {   // the fix-off click spent the tool: arm it again
    await arm();
    cur = await snap('tool armed again');
  }
  const spots = [[0.552, 0.278], [0.78, 0.278], [0.365, 0.305], [0.52, 0.305], [0.57, 0.185], [0.47, 0.167], [0.78, 0.417], [0.68, 0.23], [0.3, 0.25], [0.9, 0.5]];
  let placed = null;
  for (const [fx, fy] of spots) {
    const x = Math.round(cw * fx), y = Math.round(ch * fy);
    await course(x, y, true);
    await sleep(500);
    await course(x, y);
    await sleep(1500);
    const t = await snap(`course click at canvas ${x},${y}`);
    if (t.n > cur.n) { placed = { before: cur, after: t, x, y }; break; }
    await arm();
  }
  check(!!placed, 'free ground takes a snack bar');
  if (placed) {
    check(placed.after.money < placed.before.money, `the price was taken (${placed.before.money} -> ${placed.after.money})`);
    check(placed.after.tool === -1, `the tool resets after placing (tool ${placed.after.tool})`);
    await shot('placed');
  }

  // 4. the tool armed, the pointer resting on a snack bar, the tile clicked again
  await arm();
  const b4 = await snap('before the second tile click');
  const [rx, ry] = await tileOnScreen(snack);
  await course(rx, ry, true);
  await sleep(1200);
  await pickTile();
  await sleep(2200);
  const a4 = await snap('after the second tile click');
  check(a4.n === b4.n && a4.money === b4.money, `the tile clicked again over a snack bar placed nothing (${b4.n} -> ${a4.n})`);
  check(logLines().filter((l) => /crash|exception|FATAL/i.test(l)).length === 0, 'no crash in golf.log');
} catch (e) {
  console.log(`FAIL ${label}: ${e.stack || e.message}`);
  fails++;
} finally {
  try { await instances.stop(inst.id); } catch { /* gone */ }
  if (fs.existsSync(inst.log)) fs.copyFileSync(inst.log, path.join(shotsDir, 'runtime.log'));
}
process.exit(fails ? 1 : 0);

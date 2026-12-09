// tests/native/paths.mjs (card task-53): cart path help in game, hidden desktop, muted, through the game bridge,
// on "Ocean's Edge 12 June 2001" with the difficulty raised to Moderate (the save is Easy, where golf opens
// every building). Run by tests/native/paths.sh; not for hand use.
//
//   node tests/native/paths.mjs <label> <window WxH> <render WxH|-> <shots-dir> [original]
//   original: ui.paths=original, a short run that checks no cart path layer, note or key exists
//
// Steps and checks:
//   1. path view off: the course is unchanged (log: view 0)
//   2. a snack bar is placed away from every path: golf itself marks it unjoined (record flag 0x40 clear),
//      the cart path layer reports it (log "1 not joined"); the path view turned itself on while the tool was armed
//   3. the Y key shows and hides the path view
//   4. path tiles lay a path from the clubhouse to the snack bar: golf's flood marks the record joined
//      (0x40 set), the layer reports "0 not joined": the marker is gone
//   5. a second snack bar stays unjoined; golf's own monthly warning (tick pushed to the next 1024) is seen by
//      the HUD as a message about a building; the card's "Show the building" moves the camera there
//   6. no crash in golf.log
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

const [label, windowSize, renderSize, shotsDir, modeArg] = process.argv.slice(2);
const original = modeArg === 'original';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}: ${what}`); if (!ok) fails++; };

const save = path.join(root, 'game', 'Saved Games', "Ocean's Edge 12 June 2001.sve");
if (!fs.existsSync(save)) { console.log(`skip: ${save} missing`); process.exit(3); }
fs.mkdirSync(shotsDir, { recursive: true });

const disp = `display=windowed;window=${windowSize}` + (renderSize && renderSize !== '-' ? `;render=${renderSize}` : '');
const instances = new Instances(root);
const inst = await instances.launch({ mods: '[ui]\nfrontend=original\nplace_center=1\n' + (original ? 'paths=original\n' : ''), env: { SIMGOLF_PATHS_LOG: '1', SIMGOLF_DISPLAY: disp } });
const B = inst.bridge;
const [ww] = windowSize.split('x').map(Number);
const k = ww / 1920;   // window px per 1080p px (the HUD's 1920x1080 click points)
let canvasK = 1;       // window px per canvas px (read from the log once the game runs)
const short = (l) => l.replace(/^paths: /, '');
try {
  await instances.waitTitle(inst);
  const symbols = new Symbols(path.join(root, 'data', 'symbols.json'));
  const ui = new UI(inst, symbols);
  await ui.load(save);
  await sleep(2500);
  await B.request('key', { name: 'Escape' });
  await sleep(1000);
  const logLines = () => fs.readFileSync(inst.log, 'utf8').split(/\r?\n/);
  const pathLines = () => logLines().filter((l) => /^paths: frame/.test(l));
  const lastPaths = () => { const l = pathLines(); return l.length ? l[l.length - 1] : ''; };
  const i32 = async (a) => (await B.request('peek', { addr: a, type: 'i32' })).value;
  const poke32 = (a, v) => B.request('poke', { addr: a, type: 'i32', value: v });
  const shot = async (name) => {
    const bmp = path.resolve(shotsDir, name + '.bmp').replaceAll('\\', '/');
    await B.request('hdshot', { path: bmp, fresh: 3 });
    fs.writeFileSync(path.join(shotsDir, name + '.png'), bmpToPng(fs.readFileSync(bmp)));
    fs.rmSync(bmp);
  };
  const records = async () => {
    const v = (await B.request('peek', { addr: 0x58bcb8, type: 'u8', count: 16 * 256 })).value;
    const out = [];
    for (let i = 0; i < 256; i++) {
      const o = i * 16, kind = v[o] | (v[o + 1] << 8);
      if (kind && kind !== 0xffff) out.push({ i, kind, row: v[o + 2] | (v[o + 3] << 8), col: v[o + 4] | (v[o + 5] << 8), flag: v[o + 7] });
    }
    return out;
  };
  // golf resets the build tool to none every frame unless the matching tray is open (dock 1 and the elevation tools off for
  // buildings, dock 0 with the amenities tray for the pathway), so arming a tool opens its tray too
  const arm = async (tool) => {
    if (tool < 0) { await poke32(0x4c2854, -1); return; }
    if (tool === 0) { await poke32(0x567afc, 0); await poke32(0x55e924, 1); }
    else { await poke32(0x567afc, 1); await poke32(0x55e928, 0); }
    await poke32(0x4c2854, tool);
  };
  const centreOn = async (row, col) => { await poke32(0x4c2ba0, row); await poke32(0x4c2ba4, col); await sleep(1500); };
  const tilePoint = async (row, col) => { const t = await tileToScreen(symbols, B, row, col); return t.clickable ? t.screen : null; };
  const waitLog = async (re, ms = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (logLines().some((l) => re.test(l))) return true; await sleep(250); } return false; };

  if (original) {   // ui.paths=original: nothing of the cart path help exists
    await sleep(3000);
    await B.request('key', { name: 'y' });
    await sleep(1000);
    check(!logLines().some((l) => /ui: Frosted Mint cart path|^paths:/.test(l)), 'ui.paths=original: no cart path layer, note or log line (and the Y key does nothing)');
    await shot('00_original');
    check(logLines().filter((l) => /crash|exception|FATAL/i.test(l)).length === 0, 'no crash in golf.log');
    throw new Error('done');
  }
  check(!!(await waitLog(/ui: Frosted Mint cart path top layer on/, 8000)), 'the cart path layers are up');
  const cm = /hd: game canvas (\d+)x(\d+)/.exec(logLines().join(' '));
  canvasK = cm ? ww / +cm[1] : 1;
  const cv = ([x, y]) => [Math.round(x / (canvasK / k)), Math.round(y / (canvasK / k))];   // a 1080p window pixel -> canvas px
  await symbols.write(B, 'paused_in_game', 1);
  await poke32(0x571fd4, 50000);   // cash for the buildings (a snack bar costs about $15,000 here)
  await poke32(0x822c88, 1);   // Moderate: golf's connectivity rule is on
  const base = await records();
  const club = base.find((r) => r.kind === 15);
  check(!!club, `the clubhouse record is there (tile ${club ? club.row + ',' + club.col : '?'})`);
  await centreOn(club.row, club.col);
  await sleep(800);
  check(/view 0 /.test(lastPaths()), `path view off at the start: ${short(lastPaths())}`);
  await shot('01_view_off');

  // 2. a snack bar (2 x 2 tiles) two tiles from the clubhouse (4 x 4 at 23,23): east, south or west, with one free tile
  //    between them where the path will go
  const flagsAt = async (r, c) => (await B.request('peek', { addr: 0x53caf0 + (r * 50 + c) * 2, type: 'u16' })).value;
  const spots = [{ snack: [25, 28], path: [25, 27] }, { snack: [28, 24], path: [27, 24] }, { snack: [25, 20], path: [25, 22] }, { snack: [28, 27], path: [27, 27] }];
  const placeSnack = async (list) => {
    for (const sp of list) {
      await centreOn(club.row, club.col);
      const before = await records();
      await arm(7);
      await sleep(700);
      // A 2x2 lot is centred under the pointer; click one tile beyond its intended top-left.
      const p = await tilePoint(sp.snack[0] + 1, sp.snack[1] + 1);
      if (!p) continue;
      await B.request('move', { x: p[0], y: p[1] });
      await sleep(600);
      await B.request('click', { x: p[0], y: p[1] });
      await sleep(1500);
      const after = await records();
      const fresh = after.filter((r) => !before.some((b2) => b2.i === r.i));
      if (fresh.length) {
        check(fresh[0].row === sp.snack[0] && fresh[0].col === sp.snack[1],
          `centred placement leaves the planned path gap (actual ${fresh[0].row},${fresh[0].col}; expected ${sp.snack.join(',')})`);
        return { ...fresh[0], sp };
      }
      await arm(-1);
    }
    return null;
  };
  await arm(7);
  await sleep(1500);
  check(/placing 1/.test(lastPaths()) && /view 1/.test(lastPaths()), `the path view turns itself on while a building is placed: ${short(lastPaths())}`);
  await shot('02_view_while_placing');
  await arm(-1);
  const snack = await placeSnack(spots);
  check(!!snack, `a snack bar was placed (record ${snack ? snack.i : '?'} at ${snack ? snack.row + ',' + snack.col : '?'})`);
  await arm(-1);
  await sleep(1500);
  const rec1 = (await records()).find((r) => snack && r.i === snack.i);
  check(rec1 && (rec1.flag & 0x40) === 0, `golf marks the snack bar unjoined (record flag ${rec1 ? rec1.flag.toString(16) : '?'})`);
  check(/ 1 not joined/.test(lastPaths()), `the layer reports it: ${short(lastPaths())}`);
  check(/view 0 /.test(lastPaths()), 'the view went off again with the tool put away');
  await shot('03_unjoined_marker');
  // hover the marker for the card (the log says where the building is, in canvas px)
  const bl = logLines().filter((l) => snack && new RegExp(`^paths:   building ${snack.i} `).test(l)).pop();
  const bm = bl && /at (-?\d+),(-?\d+)/.exec(bl);
  if (bm) {
    await B.request('wmove', { x: Math.round(+bm[1] * canvasK), y: Math.round(+bm[2] * canvasK - 30 * k) });
    await sleep(900);
    await shot('04_marker_hover_card');
    await B.request('wmove', { x: 5, y: 5 });
  }

  // 3. the Y key
  await B.request('key', { name: 'y' });
  await sleep(1500);
  check(/view 1 \(user 1/.test(lastPaths()), `Y shows the path view: ${short(lastPaths())}`);
  await shot('05_path_view_on');
  await B.request('key', { name: 'y' });
  await sleep(1200);
  check(/view 0 /.test(lastPaths()), 'Y hides it again');

  // 4. one path tile between the clubhouse and the snack bar
  if (snack) {
    const [tr, tc] = snack.sp.path;
    await centreOn(club.row, club.col);
    await arm(0);
    await sleep(900);
    const p = await tilePoint(tr, tc);
    check(!!p, `the path tile ${tr},${tc} is on screen`);
    if (p) {
      await B.request('click', { x: p[0], y: p[1] });
      await sleep(1500);
    }
    check(((await flagsAt(tr, tc)) & 0x20) !== 0, `the path tile ${tr},${tc} was laid (flags ${(await flagsAt(tr, tc)).toString(16)})`);
    await shot('06_path_laid_view');
    await arm(-1);
    await sleep(1500);
    const rec2 = (await records()).find((x) => x.i === snack.i);
    check(rec2 && (rec2.flag & 0x40) !== 0, `golf marks the snack bar joined after the path (record flag ${rec2 ? rec2.flag.toString(16) : '?'})`);
    check(/ 0 not joined/.test(lastPaths()), `the marker is gone: ${short(lastPaths())}`);
    await shot('07_joined_no_marker');
  }

  // 5. a second snack bar, unjoined, and golf's monthly warning about it
  const snack2 = await placeSnack(spots.filter((x) => !snack || x !== snack.sp));
  check(!!snack2, `a second snack bar was placed (record ${snack2 ? snack2.i : '?'} at ${snack2 ? snack2.row + ',' + snack2.col : '?'})`);
  await arm(-1);
  if (snack2) {
    await centreOn(club.row, club.col);
    const tick = await i32(0x834170);
    await poke32(0x834170, (Math.floor(tick / 1024) + 1) * 1024 - 2);
    await symbols.write(B, 'paused_in_game', 0);
    check(!!(await waitLog(/hud: message \d+ \(building \d+\): WARNING: Your Snack Bar/, 20000)), "the HUD saw golf's monthly WARNING as a message about a building");
    await symbols.write(B, 'paused_in_game', 1);
    await sleep(1200);
    await shot('08_warning_card');
    await B.request('wclick', { x: Math.round(1700 * k), y: Math.round(100 * k) });
    await sleep(1500);
    await shot('09_warning_open');
    await B.request('wclick', { x: Math.round(1593 * k), y: Math.round(159 * k) });
    await sleep(2000);
    const cx = await i32(0x4c2ba0), cy = await i32(0x4c2ba4);
    const target = logLines().filter((l) => /^paths: show building/.test(l)).pop();
    check(!!target, `"Show the building" ran: ${target || 'no log line'} (camera now ${cx},${cy})`);
    check(/view 1 /.test(lastPaths()), 'and turned the path view on');
    await shot('10_show_building');
  }
  check(logLines().filter((l) => /crash|exception|FATAL/i.test(l)).length === 0, 'no crash in golf.log');
} catch (e) {
  if (e.message !== 'done') {
    console.log(`FAIL ${label}: ${e.stack || e.message}`);
    fails++;
  }
} finally {
  try { await instances.stop(inst.id); } catch { /* gone */ }
}
process.exit(fails ? 1 : 0);

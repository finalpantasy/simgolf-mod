// tests/native/startup_flash.mjs (card task-106): no frame of the ORIGINAL front end may show while the
// Frosted Mint front end is on. Every presented frame is logged by the presenter (SIMGOLF_FRAMELOG:
// n, ms, course view, the front-end screen covering the frame or -1, game frame serial). A frame that
// has game content (serial > 0), is not a course and has no native cover is the old menu, the old
// loading screen or a mid-switch picture: the run fails if there is one.
//
//   node tests/native/startup_flash.mjs <startup|new|load|champ> <SIMGOLF_DISPLAY> <out-dir> [mods text]
//
//   startup  launch, watch the first seconds up to the title and 3 s more
//   new      title -> New game -> Easy -> property -> Build here -> the course runs
//   load     title -> Continue -> pick the Showcase Resort -> Load game -> the course runs
//   champ    title -> Championship -> Easy -> course list -> first course -> Load -> the course runs
// Exit 0 pass, 1 an old frame was presented (or a step failed), 3 cannot run.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const lib = (f) => import(pathToFileURL(path.join(root, 'tools/mcp/simgolf/lib', f)).href);
const { Instances } = await lib('instances.js');
const { Symbols } = await lib('symbols.js');
const { UI } = await lib('ui.js');

const [mode, display, outDir, modsText] = process.argv.slice(2);
const label = `${mode} ${display}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}: ${what}`); if (!ok) fails++; };
fs.mkdirSync(outDir, { recursive: true });
const frameLog = path.resolve(outDir, 'frames.csv');
const winW = +(/window=(\d+)x/.exec(display) || [0, 1920])[1];

const instances = new Instances(root);
const inst = await instances.launch({
  mods: modsText || undefined,
  env: {
    SIMGOLF_DISPLAY: display, SIMGOLF_FRONTEND_LOG: '1', SIMGOLF_FRAMELOG: frameLog,
    SIMGOLF_FRAMELOG_SHOTS: path.resolve(outDir, 'old_').replaceAll('\\', '/'),
    SIMGOLF_FRONTEND: 'frosted_mint',
  },
});
const B = inst.bridge;
class Done extends Error {}
const logLines = () => fs.readFileSync(inst.log, 'utf8').split(/\r?\n/);
const mark = () => logLines().length;
async function waitLog(from, re, ms = 15000) {
  const t0 = Date.now();
  for (;;) {
    const hit = logLines().slice(from).filter((l) => re.test(l));
    if (hit.length) return hit[hit.length - 1];
    if (Date.now() - t0 > ms) return null;
    await sleep(150);
  }
}
function layout(screen, from = 0) {
  const l = logLines().slice(from).filter((x) => new RegExp(`frontend: layout screen ${screen} `).test(x)).pop();
  if (!l) return null;
  const t = /target (\d+)x(\d+)/.exec(l);
  const k = winW / +t[1];
  const out = {};
  for (const m of l.matchAll(/ ([a-z]+\d*) (-?\d+),(-?\d+)/g)) out[m[1]] = [Math.round(+m[2] * k), Math.round(+m[3] * k)];
  return out;
}
async function waitLayout(screen, from = 0, ms = 20000) {
  const t0 = Date.now();
  for (;;) {
    const L = layout(screen, from);
    if (L) return L;
    if (Date.now() - t0 > ms) return null;
    await sleep(200);
  }
}
const click = async (p) => {
  await B.request('wmove', { x: p[0], y: p[1] });
  await sleep(500);
  await B.request('wclick', { x: p[0], y: p[1] });
};

let exitCode = 0;
try {
  const symbols = new Symbols(path.join(root, 'data', 'symbols.json'));
  const ui = new UI(inst, symbols);
  let T = await waitLayout(1, 0, 60000);
  check(!!T, 'the native start menu shows');
  if (!T) throw new Done();
  await sleep(3000);
  if (mode === 'new') {
    let m = mark();
    await click(T.btn1);
    const D = await waitLayout(2, m);
    m = mark();
    check(!!D && !!D.btn0, 'the difficulty buttons are ready');
    if (!D || !D.btn0) throw new Done();
    await click(D.btn0);
    const W = await waitLayout(3, m, 60000);
    check(!!W && !!W.row0, 'the property screen lists the properties');
    if (!W || !W.row0) throw new Done();
    await sleep(1500);
    m = mark();
    await click(W.row0);   // capture/log output can exceed the old 30-line lookback
    await sleep(2000);
    const Wb = layout(3, m);
    check(!!Wb && !!Wb.ok, 'Build here is offered');
    m = mark();
    await click(Wb.ok);
    check(!!(await ui.waitCourse(120000).catch(() => 0)), 'the course starts');
    await sleep(2500);
  } else if (mode === 'load') {
    const dir = ui.savesDir();
    const src = path.join(root, 'game', 'Saved Games', 'Showcase Resort.sve');
    if (!fs.existsSync(src)) { console.log(`skip: ${src} missing`); exitCode = 3; throw new Done(); }
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(src, path.join(dir, 'Showcase Resort.sve'));
    let m = mark();
    await click(T.btn0);
    const Lh = await waitLayout(4, m);
    check(!!Lh && !!Lh.row0 && !!Lh.ok, 'the saved games list shows');
    let found = false;
    for (let i = 0; i < 16 && !found; i++) {
      const L2 = layout(4, mark() - 30) || Lh;
      if (!L2['row' + i]) break;
      m = mark();
      await click(L2['row' + i]);
      found = !!(await waitLog(m, /frontend: state list championship 0 .* holes 18 "Flamingo Shores/, 4500));
    }
    check(found, 'the Showcase Resort is selected');
    m = mark();
    await click(layout(4, mark() - 40).ok);
    check(!!(await ui.waitCourse(120000).catch(() => 0)), 'the saved game loads and the course runs');
    await sleep(2500);
  } else if (mode === 'quit') {   // the closing screens: Quit on the start menu, then watch (the frames nothing covers are saved)
    await click(T.btn5);
    await sleep(8000);
  } else if (mode === 'champ') {
    let m = mark();
    await click(T.btn3);
    const D = await waitLayout(2, m);
    m = mark();
    check(!!D && !!D.btn0, 'the difficulty buttons are ready');
    if (!D || !D.btn0) throw new Done();
    await click(D.btn0);
    const Lc = await waitLayout(4, m, 30000);
    check(!!Lc && !!Lc.back, 'the championship course list shows');
    await sleep(1500);
    if (Lc && Lc.row0) {   // this game folder has championship saves: load the first one
      m = mark();
      await click(Lc.row0);
      await sleep(1500);
      m = mark();
      await click(layout(4, mark() - 40).ok);
      check(!!(await ui.waitCourse(120000).catch(() => 0)), 'the championship course runs');
      await sleep(2500);
    } else {   // an empty list (no championship courses here): the screens and the way back are what is watched
      m = mark();
      await click(Lc.back);
      check(!!(await waitLayout(1, m, 15000)), 'back returns to the start menu');
      await sleep(1500);
    }
  }
  throw new Done();
} catch (e) {
  if (!(e instanceof Done)) { console.log(`FAIL ${label}: ${e.message}`); fails++; }
} finally {
  try { await instances.screenshot(inst, path.join(outDir, 'final.png'), true, true); } catch { /* capture unavailable */ }
  try { fs.copyFileSync(inst.log, path.join(outDir, 'golf.log')); } catch { /* log unavailable */ }
  try { await instances.stop(inst.id); } catch { /* gone */ }
}

// ---- the frame log
let rows = [];
try {
  rows = fs.readFileSync(frameLog, 'utf8').split(/\r?\n/).filter(Boolean).map((l) => l.split(',').map(Number));
} catch { /* none */ }
const withGame = rows.filter((r) => r[4] > 0);
const old = withGame.filter((r) => r[2] === 0 && r[3] < 0);
const covered = withGame.filter((r) => r[3] >= 0).length;
const course = withGame.filter((r) => r[2] === 1).length;
console.log(`frames ${label}: presented ${rows.length}, with game content ${withGame.length}, native cover ${covered}, course ${course}, OLD (no cover, no course) ${old.length}`);
if (old.length) {
  const runs = [];
  for (const r of old) {
    const last = runs[runs.length - 1];
    if (last && r[0] === last.end + 1) last.end = r[0], last.ms2 = r[1];
    else runs.push({ start: r[0], end: r[0], ms: r[1], ms2: r[1] });
  }
  for (const r of runs) console.log(`  old frames ${r.start}-${r.end} at ${r.ms.toFixed(0)}-${r.ms2.toFixed(0)} ms`);
}
check(rows.length > 20, 'the presenter logged frames');
if (mode !== 'quit') check(old.length === 0, 'no old front-end frame was presented');
const gaps = withGame.filter((r) => r[5] || r[6]).length;
console.log(`frames ${label}: native dialog or report up in the game but not drawn ${gaps}`);
check(gaps === 0, 'no dialog or report frame went out as the original');
const over = withGame.filter((r) => r[2] === 1 && r[3] >= 0).length;
console.log(`frames ${label}: native cover left over a running course ${over}`);
check(over <= 12, 'the loading card does not stay over the running course');
process.exit(fails ? 1 : exitCode);

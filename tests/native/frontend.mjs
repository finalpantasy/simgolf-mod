// tests/native/frontend.mjs (card task-32): the Frosted Mint front end, driven through the
// game bridge on a hidden desktop (muted). Run by tests/native/frontend.sh; not for hand use.
//
//   node tests/native/frontend.mjs <label> <new|load|champ|original> <SIMGOLF_DISPLAY> <shots-dir>
//
// The native screens are clicked with real window events (bridge wclick: window pixels, mapped by
// the presenter like a real mouse). Where the pieces are comes from golf.log ("frontend: layout"
// lines, target pixels, SIMGOLF_FRONTEND_LOG=1), what each screen shows from "frontend: state"
// lines. Every click goes through the native button to the ORIGINAL control ("frontend: click at
// the original's x,y") and the original handlers run.
//   new:      title, themes (pick a pack, OK), difficulty and back, new game (Easy), property screen
//             (pick the cheapest property that can be afforded, Build here) -> a running course
//             with the money taken; sandbox: property screen with unlimited money, back to the title
//   load:     title, Continue: the saved games list (more than 16 rows: scroll), pick the Showcase
//             Resort, its details (18 holes), Load game -> the course runs with its money
//   champ:    title, Championship, difficulty (championship flag), the course list, back to the title
//   original: ui.frontend=original: the original title and screens (no native layer), a new game
//             through the original controls
// Prints "ok" / "FAIL" lines; exit 0 when none failed, 1 otherwise, 3 cannot run.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const lib = (f) => import(pathToFileURL(path.join(root, 'tools/mcp/simgolf/lib', f)).href);
const { Instances } = await lib('instances.js');
const { Symbols } = await lib('symbols.js');
const { UI } = await lib('ui.js');
const { bmpToPng } = await lib('png.js');

const [label, mode, display, shotsDir] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}: ${what}`); if (!ok) fails++; };
fs.mkdirSync(shotsDir, { recursive: true });

const win = /window=(\d+)x(\d+)/.exec(display);
const winW = win ? +win[1] : 1920;

const instances = new Instances(root);
const inst = await instances.launch({
  mods: mode === 'original' ? '[ui]\nfrontend=original\n' : undefined,
  env: { SIMGOLF_DISPLAY: display, SIMGOLF_FRONTEND_LOG: '1' },
});
const B = inst.bridge;
let exitCode = 0;
class Done extends Error {}
try {
  await instances.waitTitle(inst);
  const symbols = new Symbols(path.join(root, 'data', 'symbols.json'));
  const ui = new UI(inst, symbols);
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
  const shot = async (name) => {
    const bmp = path.resolve(shotsDir, name + '.bmp').replaceAll('\\', '/');
    await B.request('hdshot', { path: bmp });
    fs.writeFileSync(path.join(shotsDir, name + '.png'), bmpToPng(fs.readFileSync(bmp)));
    fs.rmSync(bmp);
  };
  // the latest layout of the screen with that number: name -> [window x, window y]
  function layout(screen, from = 0) {
    const l = logLines().slice(from).filter((x) => new RegExp(`frontend: layout screen ${screen} `).test(x)).pop();
    if (!l) return null;
    const t = /target (\d+)x(\d+)/.exec(l);
    const k = winW / +t[1];
    const out = {};
    for (const m of l.matchAll(/ ([a-z]+\d*) (-?\d+),(-?\d+)/g)) out[m[1]] = [Math.round(+m[2] * k), Math.round(+m[3] * k)];
    return out;
  }
  async function waitLayout(screen, from = 0, ms = 15000) {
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
  const stateOf = (from, re) => { const l = logLines().slice(from).filter((x) => /frontend: state /.test(x) && re.test(x)).pop(); return l || null; };
  async function goTitle() {
    const L = await waitLayout(1, mark() - 3);
    return L;
  }

  const logAll = () => logLines().join('\n');
  if (mode === 'original') {
    await sleep(3000);
    const log = logAll();
    check(!/Frosted Mint front end layer on/.test(log), 'ui.frontend=original: no native front end layer');
    check(!/frontend: screen/.test(log), 'ui.frontend=original: the hooks stay quiet');
    check(await ui.onTitle(), 'the original title menu is up');
    await shot('title_original');
    const r = await ui.newGame('standard');
    check(!!r.course_after_ms, `a new game through the original controls reaches a running course (${r.course_after_ms} ms)`);
    check(!/frontend: click/.test(logAll()), 'no native click was injected');
    throw new Done();
  }

  // ------------------------------------------------------------------ the start menu
  let m = mark();
  let T = await waitLayout(1);
  check(/Frosted Mint front end layer on/.test(logAll()), 'the native front end layer is on');
  check(!!T && T.btn0 && T.btn1 && T.btn2 && T.btn3 && T.btn4 && T.btn5, 'the start menu has its six buttons (continue, new game, theme, championship, sandbox, quit)');
  if (!T) throw new Done();
  check(!!stateOf(0, /title theme "/), 'the title reads the theme the original will use');
  await shot('title');

  if (mode === 'champ') {
    m = mark();
    await click(T.btn3);
    check(!!(await waitLog(m, /frontend: click at the original's 415,531/, 8000)), 'Championship clicks the original championship button');
    let D = await waitLayout(2, m);
    check(!!D && D.btn0 && D.btn3 && D.back, 'the difficulty screen has four levels and a back button');
    check(!!stateOf(m, /difficulty championship 1/), 'the difficulty screen knows it belongs to the championship');
    await shot('champ_difficulty');
    m = mark();
    await click(D.btn0);
    check(!!(await waitLog(m, /frontend: state list championship 1 /, 20000)), 'Easy leads to the list of championship courses (golf\'s own list screen)');
    await sleep(1500);
    await shot('champ_list');
    const Lc = layout(4, m);
    check(!!Lc && !!Lc.back, 'the course list has a back button');
    m = mark();
    await click(Lc.back);
    check(!!(await waitLayout(1, m, 12000)), "back from the course list returns to the start menu (golf's own flow)");
    throw new Done();
  }

  if (mode === 'load') {
    // more saves than the list shows: 20 copies of a save
    const dir = ui.savesDir();
    const src = path.join(root, 'game', 'Saved Games', 'Showcase Resort.sve');
    if (!fs.existsSync(src)) { console.log(`skip: ${src} missing`); exitCode = 3; throw new Done(); }
    fs.mkdirSync(dir, { recursive: true });
    for (let i = 1; i <= 20; i++) fs.copyFileSync(src, path.join(dir, `Extra ${String(i).padStart(2, '0')}.sve`));
    fs.copyFileSync(src, path.join(dir, 'Showcase Resort.sve'));
    m = mark();
    await click(T.btn0);
    check(!!(await waitLog(m, /frontend: click at the original's 182,72/, 8000)), 'Continue clicks the original Continue Saved Game button');
    let Lh = await waitLayout(4, m);
    check(!!Lh && Lh.row0 && Lh.back && Lh.ok, 'the saved games list has rows, a back button and a Load game button');
    const st = await waitLog(m, /frontend: state list championship 0 rows 16 total (\d+)/, 15000);
    check(!!st, `the list shows 16 rows of ${st ? /total (\d+)/.exec(st)[1] : '?'} saves`);
    await shot('load_list');
    // scroll down one step (golf's arrow: 4 rows), then back up
    m = mark();
    check(!!Lh.btn7, 'a "Later" button is offered when there are more saves than rows');
    await click(Lh.btn7);
    check(!!(await waitLog(m, /frontend: state list championship 0 rows \d+ total \d+ scroll 4 /, 8000)), 'the scroll button scrolls golf\'s own list by 4 rows');
    await shot('load_scrolled');
    // Scrolling updates rows, not geometry: the presenter need not log the same layout again.
    const Lscroll = layout(4, m) || Lh;
    check(!!Lscroll.btn6, 'Earlier remains available after scrolling');
    m = mark();
    await click(Lscroll.btn6);
    check(!!(await waitLog(m, /frontend: state list championship 0 rows \d+ total \d+ scroll 0 /, 8000)),
      'Earlier returns the original save list to its first page');
    await sleep(1500);
    // find the Showcase Resort by clicking rows until the details show its course
    let found = false;
    for (let i = 0; i < 16 && !found; i++) {
      const L2 = layout(4, mark() - 30) || Lh;
      if (!L2['row' + i]) break;
      m = mark();
      await click(L2['row' + i]);
      found = !!(await waitLog(m, /frontend: state list championship 0 .* holes 18 "Flamingo Shores/, 4500));
    }
    check(found, 'a click on a row selects that save and its details (course, 18 holes) appear');
    await shot('load_details');
    const Lo = layout(4, mark() - 40) || Lh;
    m = mark();
    await click(Lo.ok);
    check(!!(await waitLog(m, /frontend: click at the original's 633,555/, 8000)), 'Load game clicks the original check button');
    const ms = await ui.waitCourse(90000).catch(() => 0);
    check(!!ms, 'the saved game loads and the course runs');
    const money = Number(await symbols.read(B, 'money'));
    check(money === 47816700 || money > 1000000, `the loaded course has the saved money ($${money.toLocaleString('en-US')})`);
    await sleep(2000);
    await shot('load_course');
    throw new Done();
  }

  // ------------------------------------------------------------------ mode new
  // themes
  m = mark();
  await click(T.btn2);
  const TH = await waitLayout(6, m);
  check(!!TH && TH.row0 && TH.ok && TH.back, 'Themes opens the theme pack screen (rows, Use this theme, back)');
  await shot('themes');
  const thSt = await waitLog(m, /frontend: state theme rows (\d+) sel (-?\d+) "(.*)"/, 8000);
  const rows = thSt ? +/rows (\d+)/.exec(thSt)[1] : 0;
  check(rows >= 2, `the theme packs of the game are listed (${rows})`);
  const was = thSt ? /"(.*)"/.exec(thSt)[1] : '';
  m = mark();
  await click(TH.row0);
  const picked = await waitLog(m, /frontend: state theme rows \d+ sel 0 "(.*)"/, 8000);
  check(!!picked, `a click on a theme row selects it in golf (${picked ? /"(.*)"/.exec(picked)[1] : 'nothing'})`);
  m = mark();
  await click(layout(6, m - 20).ok);
  const T2 = await waitLayout(1, m, 10000);
  check(!!T2, 'Use this theme returns to the start menu');
  check(!!stateOf(m, new RegExp(`title theme "${(picked ? /"(.*)"/.exec(picked)[1] : 'x')}"`)), 'the start menu shows the theme that was picked');
  // back to the theme the game started with
  if (was) {
    m = mark();
    await click(T.btn2);
    const TH2 = await waitLayout(6, m);
    const names = [];
    for (let i = 0; i < rows; i++) {
      m = mark();
      await click(TH2['row' + i]);
      const s = await waitLog(m, /frontend: state theme rows \d+ sel \d+ "(.*)"/, 5000);
      if (s && /"(.*)"/.exec(s)[1] === was) break;
    }
    await click(layout(6, mark() - 20).ok);
    await waitLayout(1, m, 10000);
  }

  // difficulty and back
  m = mark();
  await click(T.btn1);
  check(!!(await waitLog(m, /frontend: click at the original's 573,94/, 8000)), 'New game clicks the original Start New Game button');
  let D = await waitLayout(2, m);
  check(!!D && D.btn0 && D.btn1 && D.btn2 && D.btn3 && D.back, 'the difficulty screen has four levels and a back button');
  check(!!stateOf(m, /difficulty championship 0 wages 2 3 4 5/), 'each level shows its wages from the difficulty table');
  await shot('difficulty');
  m = mark();
  await click(D.back);
  check(!!(await waitLog(m, /frontend: click at the original's 767,557/, 8000)), 'back clicks the original back button');
  check(!!(await waitLayout(1, m, 10000)), 'back returns to the start menu');

  // new game, Easy, the property screen
  m = mark();
  await click(T.btn1);
  D = await waitLayout(2, m);
  m = mark();
  await click(D.btn0);
  check(!!(await waitLog(m, /frontend: click at the original's 390,119/, 8000)), 'Easy clicks the original Easy button');
  const W = await waitLayout(3, m, 20000);
  check(!!W && W.row0 && W.back, 'the property screen lists the properties (rows, back)');
  const ws = await waitLog(m, /frontend: state world tags 16 available (\d+)/, 15000);
  const avail = ws ? +/available (\d+)/.exec(ws)[1] : 0;
  check(avail > 0, `golf offers properties that can be afforded (${avail} of 16)`);
  await sleep(1500);
  await shot('world');
  // pick the first (cheapest affordable) property: golf highlights it, its description shows
  m = mark();
  await click(W.row0);   // fixed viewport: retain the row already validated before capture/log output
  check(!!(await waitLog(m, /frontend: click at the original's \d+,\d+/, 8000)), 'a click on a property moves the original pointer onto it');
  check(!!(await waitLog(m, /frontend: state world tags 16 available \d+ hover (\d+)/, 8000)), 'golf highlights that property (hover)');
  await sleep(2000);
  await shot('world_selected');
  const Wb = layout(3, m);
  check(!!Wb && !!Wb.ok, 'the selected property offers Build here');
  // refresh: the original's refresh disc
  m = mark();
  await click(Wb.ok);
  check(!!(await waitLog(m, /frontend: click at the original's \d+,\d+/, 8000)), 'Build here clicks the original property');
  const course = await ui.waitCourse(90000).catch(() => 0);
  check(!!course, 'the course starts');
  const money = Number(await symbols.read(B, 'money'));
  check(money > 0 && money < 100000, `the property was paid for ($${money.toLocaleString('en-US')} left of $100,000)`);
  await sleep(1500);
  await shot('course');
  check(logLines().filter((l) => /crash|exception|FATAL/i.test(l)).length === 0, 'no crash in golf.log');
  throw new Done();
} catch (e) {
  if (!(e instanceof Done)) { console.log(`FAIL ${label}: ${e.message}`); fails++; }
} finally {
  try { await instances.stop(inst.id); } catch { /* gone */ }
}
process.exit(fails ? 1 : exitCode);

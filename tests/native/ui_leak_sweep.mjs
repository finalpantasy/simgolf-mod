// tests/native/ui_leak_sweep.mjs (card task-107): plays the game hidden and muted through the real Frosted Mint UI and
// checks every picture for the original (2002) UI's colours with tools/ui_leak_detect.py. Parts, each under 10 minutes:
//   node tests/native/ui_leak_sweep.mjs frontend    title, Options, Themes, Continue, Championship, Sandbox, New game screens
//   node tests/native/ui_leak_sweep.mjs career      Easy career: pro pages, dock trays, reports, people, menus, save/load
//   node tests/native/ui_leak_sweep.mjs hard        Hard career: pro pages, first course screens
//   node tests/native/ui_leak_sweep.mjs sandbox     Sandbox: property map, Build here, course, Esc menu, quit
//   node tests/native/ui_leak_sweep.mjs control     everything original: the detector must see the old UI (control)
// Pictures: build/shots/ui-leak-sweep/<part>/ with contact-sheet.png of every hit. Exit 0 clean, 1 leak, 3 cannot run.
import { runPart, sleep } from './ui_sweep_lib.mjs';

const part = process.argv[2] || 'frontend';
// frames owned by other cards: task-106 the loading screens, task-102c the pro creation and skill points pages
const KNOWN = []; // No legacy screen is exempt in the completed remaster.

const screenNo = (c) => { const l = c.lastLog(/^frontend: layout screen \d+/); return l ? +/screen (\d+)/.exec(l)[1] : -1; };
// the front end logs its layout once a second: wait for a fresh line of this screen
async function fresh(c, screen) {
  return c.waitFor(() => screenNo(c) === screen ? c.layout(screen) : null, 8000);
}
async function back(c, to = 1) {
  for (let i = 0; i < 6 && screenNo(c) !== to; i++) {
    const L = await fresh(c, screenNo(c));
    if (L && L.back) await c.click(...L.back, 1300); else await c.key('Escape', 1300);
  }
}

// every tile of the open dock tray: click, picture, Esc (cancels the armed tool, the tray stays)
async function trayTiles(c, label, xs = TILE_XS, y = 980) {
  for (const x of xs) {
    await c.click(x, y, 800); await c.shot(`${label}-${x}`);
    await c.key('Escape', 500);
  }
}
const TILE_XS = Array.from({ length: 10 }, (_, i) => 49 + 55 * i);
const DOCK = { course: 76, buildings: 116, terrain: 156, people: 196, reports: 236, menu: 276 };
// trays with tabs (x on the tab row y 939): the tab, then its tiles
const TABS = { course: [141, 207, 285, 354, 417], people: [145, 222, 300] };

const parts = {
  async frontend(c) {
    const T = await c.waitFor(() => c.layout(1), 40000);
    await c.shot('title');
    await c.move(...T.btn1); await c.shot('title-hover');
    // Options: every page
    await c.click(...T.btn6, 1200); await c.burst('options-graphics', 3, 200);
    for (const [name, x] of [['gameplay', 656], ['controls', 806], ['audio', 943]]) { await c.click(x, 200, 900); await c.burst('options-' + name, 2, 250); }
    await c.click(1468, 141, 1000); await c.shot('options-closed');
    // Themes
    await c.click(...T.btn2, 1100); await c.burst('themes', 3, 250);
    await back(c); await c.shot('after-themes');
    // Continue (the load list, empty in a fresh folder)
    await c.click(...T.btn0, 1100); await c.burst('continue', 3, 250);
    await back(c); await c.shot('after-continue');
    // Championship: every screen it goes through
    await c.click(...T.btn3, 1100); await c.burst('champ1', 3, 250);
    for (let step = 2; step <= 5; step++) {
      const s = screenNo(c);
      const L = await fresh(c, s);
      if (!L) break;
      const pick = L.row0 || L.btn0 || L.ok;
      if (!pick) break;
      await c.click(...pick, 1000); await c.burst('champ' + step, 3, 250);
    }
    await back(c); await c.shot('after-champ');
    // Sandbox: the property map
    await c.click(...T.btn4, 1200); await c.burst('sandbox-map', 3, 300);
    const W = await fresh(c, 3);
    if (W) { await c.click(...W.row0, 900); await c.shot('sandbox-map-selected'); await c.click(...W.row3, 900); await c.shot('sandbox-map-selected3'); }
    await back(c); await c.shot('after-sandbox');
    // New game: difficulty cards, Easy
    await c.click(...T.btn1, 1100); await c.burst('diff', 3, 250);
    for (const [n, x] of [['moderate', 825], ['difficult', 1095], ['impossible', 1365]]) { await c.move(x, 560); await c.shot('diff-hover-' + n); }
    await c.click(555, 560, 900); await c.burst('career-map', 3, 250);
    const M = await fresh(c, 3);
    if (M) { await c.click(...M.row0, 900); await c.shot('career-map-selected'); await c.click(...M.row8, 900); await c.shot('career-map-selected-dear'); }
    await back(c); await c.shot('after-newgame');
    // Quit
    await c.click(...T.btn5, 600); await c.shot('quit-click');
  },
};

async function startAndPro(c) { await c.startCareer(555); await c.finishPro(); }
// one dock tray with its tabs and tiles: open it fresh for every tile (Esc after a tile also closes the tray)
async function tray(c, name, nTiles = 9) {
  await c.openDock(DOCK[name]); await c.burst(`dock-${name}`, 2, 300);
  const ntabs = c.trayLayout() ? Object.keys(c.trayLayout()).filter(k=>/^t\d+$/.test(k)).length : 0;
  if (!c.trayLayout()) throw Error('Native tray layout was not recorded for '+name);
  for (let tab = 0; tab < Math.max(1,ntabs); tab++) {
    let count=nTiles;
    for (let i = 0; i < count; i++) {
      await c.openDock(DOCK[name], 800);
      if (ntabs) {
        await c.click(...c.trayLayout()['t'+tab], 700);
        if (!await c.waitFor(()=>c.trayLayout()?.tab===tab,5000)) throw Error(`Tray ${name} tab ${tab} did not change`);
      }
      const L=c.trayLayout();count=L.count;
      if (i>=count) {await c.shot(`tile-${name}-tab${tab}-empty`);break;}
      if (!L['i'+i]) throw Error(`Missing ${name} tile ${i} in tab ${tab}`);
      await c.click(...L['i'+i],800);
      await c.shot(`tile-${name}-tab${tab}-${i}`);
    }
  }
}
parts.career = async (c) => { await startAndPro(c); await tray(c, 'course'); await tray(c, 'buildings'); };
parts.career2 = async (c) => { await startAndPro(c); await tray(c, 'terrain'); await tray(c, 'people'); };

// the reports: the keys and every entry of the Information list
parts.reports = async (c) => {
  await startAndPro(c);
  for (const k of ['F1', 'F2', 'F3', 'F4', 'F7', 'F8', 'F9', 'F10', 'F6']) {
    await c.key(k, 1200); await c.burst('report-' + k, 2, 400);
    await c.key('Escape', 1000);
    if (k === 'F6') { await c.shot('after-F6-esc'); }
  }
  for (let i = 0; i < 12; i++) {
    const from = await c.openDock(DOCK.reports, 900);
    await c.menuItem(i, from); await c.burst(`info-${i}`, 2, 400);
    await c.key('Escape', 900);
  }
};
// Menu entries (Options list) and the people panels
parts.menu = async (c) => {
  await startAndPro(c);
  const YS = [333, 390, 447, 501, 558, 615, 669, 726];
  for (let i = 0; i < YS.length; i++) {
    if (i === 7) break;   // Exit the Game: last, at the end of the part
    const from = await c.openDock(DOCK.menu, 900);
    await c.menuItem(i, from); await c.burst(`menu-${i}`, 3, 350);
    await c.key('Escape', 900); await c.shot(`menu-${i}-esc`);
    if (i === 5) { await c.key('Escape', 900); }   // Options page: Esc again
  }
  const from = await c.openDock(DOCK.menu, 900);
  await c.menuItem(7, from); await c.burst('menu-exit', 3, 350);
  await c.key('Escape', 1000); await c.shot('menu-exit-esc');
  // Esc on the bare course: the game's menu
  await c.key('Escape', 1000); await c.key('Escape', 1000); await c.shot('esc-on-course');
};
parts.people = async (c) => {
  await startAndPro(c);
  await c.openDock(DOCK.people, 1100);
  await c.click(...c.trayLayout().t2, 1000); await c.burst('people-staff', 3, 300);
  await c.click(...c.trayLayout().t1, 1000); await c.burst('people-pro', 3, 300);
  await c.click(...c.trayLayout().t0, 1000); await c.burst('people-golfers', 2, 300);
};

parts.hard = async (c) => {
  await c.startCareer(1095); await c.finishPro();
  await c.openDock(DOCK.course, 1000); await c.shot('hard-course-tray');
  await c.key('F1', 1200); await c.burst('hard-F1', 2, 400); await c.key('Escape', 1000);
};
parts.sandbox = async (c) => {
  const T = await c.waitFor(() => c.layout(1), 40000);
  await c.shot('title');
  await c.click(...T.btn4, 1200);
  const W = await c.waitFor(() => c.layout(3), 20000);
  await c.burst('sandbox-map', 2, 300);
  let L = null;
  for (let i = 0; i < 16 && !(L && L.ok); i++) { const m = c.mark(); await c.click(...W[`row${i}`], 600); L = await c.waitFor(() => c.layout(3, m), 4000); }
  await c.shot('sandbox-selected');
  await c.click(...L.ok, 300); await c.burst('loading', 8, 400);
  await sleep(4000); await c.shot('course');
  await c.key('Escape', 1000); await c.shot('esc-1'); await c.key('Escape', 1000); await c.shot('esc-2');
  await tray(c, 'terrain', 4);
  await c.openDock(DOCK.menu, 1000); await c.shot('menu');
};

parts.control = async (c) => {
  // everything original: front end screens and course, so the detector has old UI to find
  await sleep(4000); await c.shot('title');
  await c.ui.newGame('standard', 'easy');
  await c.shot('course');
};

if (!parts[part]) { console.log('usage: node tests/native/ui_leak_sweep.mjs ' + Object.keys(parts).join('|')); process.exit(2); }
await runPart({ name: part, original: part === 'control', known: KNOWN, minutes: 9 }, parts[part]);

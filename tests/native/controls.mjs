// tests/native/controls.mjs (card task-24): Options > Controls, driven through the game bridge on a hidden desktop
// (muted). Run by tests/native/options.sh; not for hand use.
//
//   node tests/native/controls.mjs <label> <SIMGOLF_DISPLAY> <shots-dir>
//
// A saved game on the course view; the page is opened with F12 and its Controls tab is used with real window
// clicks and key presses (the bridge's key events carry the Shift, Ctrl and Alt the script holds):
//   - the camera pans on W (the modern key set); pan up is rebound to I: I pans, W does not
//   - water is rebound to I too: the page warns, Swap gives pan up the old water key and water the key I
//   - a build shortcut (fairway) is rebound to J: J picks the fairway tool and F no longer does
//   - hole 10 gets a second key, Ctrl+K: it takes the camera to hole 10 as the game's own Shift+1 does
//   - everything survives a restart (options.ini); Original keys puts the 2002 keys back exactly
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

const [label, display, shotsDir] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}: ${what}`); if (!ok) fails++; };
fs.mkdirSync(shotsDir, { recursive: true });
const win = /window=(\d+)x(\d+)/.exec(display);
const winW = win ? +win[1] : 1920;
const optionsFile = path.resolve(root, 'build', 'tmp', `options-${label}.ini`).split(path.sep).join('/');
fs.mkdirSync(path.dirname(optionsFile), { recursive: true });
fs.rmSync(optionsFile, { force: true });
const save = process.env.SIMGOLF_TEST_SAVE || path.resolve(root, 'game', 'Saved Games', 'Showcase Resort.sve');
if (!fs.existsSync(save)) { console.log(`skip: ${save} missing`); process.exit(3); }

const instances = new Instances(root);
const launch = () => instances.launch({
  env: { SIMGOLF_DISPLAY: display, SIMGOLF_FRONTEND_LOG: '1', SIMGOLF_OPTIONS_LOG: '1', SIMGOLF_OPTIONS_FILE: optionsFile, SIMGOLF_ART_DEFAULT: 'original', SIMGOLF_FRONTEND: 'original' },
});
let inst = await launch();
let B = inst.bridge;
let exitCode = 0;
class Done extends Error {}
try {
  await instances.waitTitle(inst);
  const symbols = new Symbols(path.join(root, 'data', 'symbols.json'));
  let ui = new UI(inst, symbols);
  const logLines = () => fs.readFileSync(inst.log, 'utf8').split(/\r?\n/);
  const shot = async (name) => {
    const bmp = path.resolve(shotsDir, name + '.bmp').split(path.sep).join('/');
    await B.request('hdshot', { path: bmp });
    fs.writeFileSync(path.join(shotsDir, name + '.png'), bmpToPng(fs.readFileSync(bmp)));
    fs.rmSync(bmp);
  };
  const iniText = () => (fs.existsSync(optionsFile) ? fs.readFileSync(optionsFile, 'utf8') : '');
  async function waitIni(re, ms = 30000) {
    const t0 = Date.now();
    for (;;) {
      if (re.test(iniText())) return true;
      if (Date.now() - t0 > ms) return false;
      await sleep(150);
    }
  }
  // the page's own layout lines: tokens "name/slot/value x,y" (the key boxes in view) and "name x,y"
  function lastLine(re) {
    const l = logLines().filter((x) => re.test(x) && / end$/.test(x)).pop();
    return l || null;
  }
  function boxes() {
    const l = lastLine(/options: keys target /);
    if (!l) return null;
    const t = /target (\d+)x(\d+)/.exec(l);
    const k = winW / +t[1];
    const out = {};
    for (const m of l.matchAll(/ ([a-z_0-9]+)\/(\d)\/(\S+) (-?\d+),(-?\d+)/g)) out[`${m[1]}/${m[2]}`] = { v: m[3], p: [Math.round(+m[4] * k), Math.round(+m[5] * k)] };
    return out;
  }
  function tabs() {
    const l = lastLine(/options: layout tab /);
    if (!l) return null;
    const t = /target (\d+)x(\d+)/.exec(l);
    const k = winW / +t[1];
    const out = {};
    for (const m of l.matchAll(/ ([a-z]+\d*(?:s\d+)?) (-?\d+),(-?\d+)/g)) out[m[1]] = [Math.round(+m[2] * k), Math.round(+m[3] * k)];
    return out;
  }
  const click = async (p) => {
    await B.request('wmove', { x: p[0], y: p[1] });
    await sleep(500);
    await B.request('wclick', { x: p[0], y: p[1] });
  };
  const key = (name) => B.request('key', { name });
  // a letter or digit as the keyboard types it: the key press and its text
  const typeKey = async (name) => { await key(name); await B.request('text', { text: name }); };
  const hold = async (name, ms = 1300) => {
    await B.request('keydown', { name });
    await sleep(ms);
    await B.request('keyup', { name });
    await sleep(700);
  };
  const peek = async (addr) => Number((await B.request('peek', { addr, type: 'i32' })).value);
  const cam = async () => [await peek('0x4c2ba0'), await peek('0x4c2ba4')];
  const tool = () => peek('0x4c2848');
  const moved = (a, b) => a[0] !== b[0] || a[1] !== b[1];
  async function waitBoxes(want, ms = 20000) {
    const t0 = Date.now();
    for (;;) {
      const b = boxes();
      if (b && b[want]) return b;
      if (Date.now() - t0 > ms) return null;
      await sleep(250);
    }
  }
  // scroll the list with the page-down and down keys until the key box shows
  // The key boxes in view, once the list has stopped moving (the layout log is written once a second).
  async function settled() {
    await sleep(2600);
    return boxes();
  }
  async function reach(want) {
    await key('Home');
    let bx = await settled();
    for (let i = 0; i < 30; i++) {
      if (bx && bx[want] && bx[want].p[1] > 300 && bx[want].p[1] < 840) return bx;
      await key('PageDown');
      bx = await settled();
    }
    return null;
  }
  async function openControls() {
    await key('F12');
    let t = null;
    for (let i = 0; i < 40 && !(t && t.tab2); i++) { await sleep(500); t = tabs(); }
    await click(t.tab2);
    await sleep(2500);
    return t;
  }
  async function bind(want, name, hold_mods = []) {
    const b = await reach(want);
    if (!b) return null;
    await click(b[want].p);
    await sleep(1200);
    await shot('bind_' + want.replace('/', '_'));
    for (const m of hold_mods) await B.request('keydown', { name: m });
    await key(name);
    for (const m of hold_mods.slice().reverse()) await B.request('keyup', { name: m });
    await sleep(1200);
    console.log(`info ${want} <- ${name}: ${iniText().replace(/\s+/g, ' ')}`);
    return b;
  }

  async function playing() {
    await ui.load(save);
    await sleep(6000);
  }

  // ------------------------------------------------------------------ first run: rebind
  await playing();
  let c0 = await cam();
  await hold('W');
  let c1 = await cam();
  check(moved(c0, c1), `W pans the course with the modern key set (${c0} -> ${c1})`);
  check(/camera: .*wasd=1/.test(logLines().join('\n')), 'the camera runs with camera.wasd=1');

  await openControls();
  await shot('controls_top');
  check(!!(await reach('pan_up/0')), 'the Controls tab lists the key boxes (two per action)');
  let b = await reach('pan_up/0');
  check(!!b && b['pan_up/0'].v === 'W' && b['pan_up/1'], `pan up shows W in its first box and has a second box (${b && b['pan_up/0'] && b['pan_up/0'].v})`);
  await shot('controls_keys');

  // pan up -> I
  await bind('pan_up/0', 'i');
  check(await waitIni(/pan_up=I \| none/), 'pan up is rebound to I and kept in options.ini');
  // water -> I: the page warns; Swap
  b = await bind('tool_water/0', 'i');
  let conf = null;
  for (let i = 0; i < 20 && !conf; i++) {
    await sleep(500);
    const bb = boxes();
    if (bb && bb['conf_swap/0']) conf = bb;
  }
  check(!!conf, 'a key another action has shows a warning with Swap, Replace and Cancel');
  await shot('controls_conflict');
  check(/options: key I for tool_water is used by pan_up/.test(logLines().join('\n')), 'the warning names the other action (pan up)');
  if (conf) await click(conf['conf_swap/0'].p);
  check(await waitIni(/pan_up=Q \| none/) && await waitIni(/tool_water=I \| none/), 'Swap: pan up got the old water key (Q), water got I');
  // fairway -> J
  await bind('tool_fairway/0', 'j');
  check(await waitIni(/tool_fairway=J \| none/), 'the fairway shortcut is rebound to J');
  // hole 10 second key: Ctrl+K
  await bind('hole_10/1', 'k', ['Left Ctrl']);
  check(await waitIni(/hole_10=Shift\+1 \| Ctrl\+K/), 'hole 10 gets Ctrl+K as its second key');
  await shot('controls_after');
  await key('Escape');
  await sleep(2500);

  async function checkKeys(tag) {
    await typeKey('0');   // the clubhouse
    await sleep(1500);
    let a = await cam();
    await hold('Q');
    let a2 = await cam();
    check(moved(a, a2), `${tag}: Q pans the course (pan up's new key)`);
    a = await cam();
    await hold('W');
    check(!moved(a, await cam()), `${tag}: W no longer pans`);
    a = await cam();
    await hold('I');
    check(!moved(a, await cam()), `${tag}: I does not pan any more (it is the water key now)`);
    await typeKey('g');
    await sleep(800);
    const green = await tool();
    await typeKey('f');
    await sleep(800);
    check((await tool()) === green, `${tag}: F no longer picks the fairway tool`);
    await typeKey('j');
    await sleep(800);
    const fairway = await tool();
    check(fairway !== green, `${tag}: J picks the fairway tool (${green} -> ${fairway})`);
    await typeKey('i');
    await sleep(800);
    check((await tool()) !== fairway, `${tag}: I picks the water tool`);
    await typeKey('1');
    await sleep(1500);
    // Exercise the actual original chord, including modifier/key events.
    // A text-only exclamation mark is not a physical Shift+1 shortcut.
    await B.request('keydown', { name: 'Left Shift' });
    await key('1');
    await B.request('text', { text: '!' });
    await B.request('keyup', { name: 'Left Shift' });
    await sleep(2000);
    const h10 = await cam();
    await typeKey('1');
    await sleep(1500);
    check(moved(await cam(), h10), `${tag}: the camera is at hole 1 before the Ctrl+K test`);
    await B.request('keydown', { name: 'Left Ctrl' });
    await key('k');
    await B.request('keyup', { name: 'Left Ctrl' });
    await sleep(2000);
    const ck = await cam();
    check(!moved(h10, ck), `${tag}: Ctrl+K takes the camera to hole 10 as the game's own Shift+1 does (${h10} vs ${ck})`);
  }
  await checkKeys('same run');

  // ------------------------------------------------------------------ a restart: the bindings are kept
  const kept = iniText();
  check(/\[keys\]/.test(kept) && /pan_up=Q \| none/.test(kept), 'options.ini keeps the key bindings');
  await instances.stop(inst.id);
  inst = await launch();
  B = inst.bridge;
  await instances.waitTitle(inst);
  ui = new UI(inst, symbols);
  await playing();
  await checkKeys('after a restart');

  // ------------------------------------------------------------------ Original keys
  await openControls();
  let t = tabs();
  await sleep(1500);
  const lay = lastLine(/options: layout tab 2 /);
  const m1 = lay && / row0s0 (\d+),(\d+)/.exec(lay);
  const k1 = lay ? winW / +/target (\d+)x/.exec(lay)[1] : 1;
  check(!!m1, 'the Controls tab has its Key set choice');
  if (m1) await click([Math.round(+m1[1] * k1), Math.round(+m1[2] * k1)]);
  check(await waitIni(/wasd=0/), 'Original keys: camera.wasd=0 in options.ini');
  await sleep(1500);
  await shot('controls_original');
  await key('Escape');
  await sleep(2500);
  let o0 = await cam();
  await hold('W');
  check(!moved(o0, await cam()), 'Original keys: W no longer pans');
  await typeKey('g');
  await sleep(800);
  const gr = await tool();
  await typeKey('f');
  await sleep(800);
  check((await tool()) !== gr, 'Original keys: F picks the fairway tool again');
  await typeKey('w');
  await sleep(800);
  check((await tool()) !== gr, 'Original keys: W picks the water tool (the 2002 key)');
  throw new Done();
} catch (e) {
  if (!(e instanceof Done)) { console.log(`FAIL ${label}: ${e.stack || e}`); fails++; }
} finally {
  try { await instances.stop(inst.id); } catch { /* gone */ }
  try { fs.copyFileSync(inst.log, path.join(shotsDir, 'golf.log')); } catch { /* none */ }
  process.exit(exitCode || (fails ? 1 : 0));
}

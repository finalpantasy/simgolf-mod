// tests/native/debug_overlay.mjs (card task-113): the in-game debug overlay on the hidden desktop, muted, one game.
// Run by tests/native/debug_overlay.sh; not for hand use.
//
//   node tests/native/debug_overlay.mjs <label> <SIMGOLF_DISPLAY> <shots-dir>
//
// A saved game on the course view:
//   - off by default: no overlay line in the log, nothing registered
//   - [debug] overlay=1 set live (mods_set) puts the panel up; Shift+F12 hides and shows it again
//   - every tab is photographed (State, Golf, Staff, Cursor, Watch, Trace, Report)
//   - the watch list and the call tracer take names from the RE database (the symbol list)
//   - the cursor tab names the tile, and the sprite under the pointer when the art pack is on
//   - the bug report (debug.report_now) saves screenshot.png, state.json and golf.log in one folder,
//     and state.json agrees with the game (money, date, a golfer's field, the traced calls)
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
const symbolsTsv = path.join(root, 'build', 're', 'symbols.tsv');
if (!fs.existsSync(symbolsTsv)) { console.log(`skip: ${symbolsTsv} missing (tools/re/build.sh)`); process.exit(3); }
const save = path.resolve(root, 'game', 'Saved Games', 'Showcase Resort.sve');
if (!fs.existsSync(save)) { console.log(`skip: ${save} missing`); process.exit(3); }
const reportRoot = path.resolve(root, 'build', 'tmp', `debug-reports-${label}`).split(path.sep).join('/');
fs.rmSync(reportRoot, { recursive: true, force: true });
fs.mkdirSync(reportRoot, { recursive: true });
const artDir = path.resolve(root, '..', '..', '..', 'art_local', 'upscaled');
const env = { SIMGOLF_DISPLAY: display, SIMGOLF_RE_SYMBOLS: symbolsTsv.split(path.sep).join('/') };
if (fs.existsSync(path.join(artDir, 'index.tsv'))) env.SIMGOLF_ART_DIR = artDir;
const mods = `[debug]\nreport_dir=${reportRoot}\n`;   // the overlay itself is NOT switched on: off by default

const instances = new Instances(root);
const inst = await instances.launch({ env, mods });
const B = inst.bridge;
let exitCode = 0;
try {
  await instances.waitTitle(inst);
  const symbols = new Symbols(path.join(root, 'data', 'symbols.json'));
  const ui = new UI(inst, symbols);
  const log = () => fs.readFileSync(inst.log, 'utf8');
  const shot = async (name) => {
    const bmp = path.resolve(shotsDir, name + '.bmp').split(path.sep).join('/');
    await B.request('hdshot', { path: bmp });
    fs.writeFileSync(path.join(shotsDir, name + '.png'), bmpToPng(fs.readFileSync(bmp)));
    fs.rmSync(bmp);
  };
  const setMod = (key, value) => B.request('mods_set', { key, value: String(value), persist: 0 });
  const peek = async (addr, type = 'i32') => Number((await B.request('peek', { addr, type })).value);
  async function waitLog(re, ms = 30000) {
    const t0 = Date.now();
    for (;;) {
      const m = re.exec(log());
      if (m) return m;
      if (Date.now() - t0 > ms) return null;
      await sleep(200);
    }
  }

  await ui.load(save);
  await sleep(6000);
  await shot('0_course_overlay_off');
  check(!/debug: overlay/.test(log()), 'off by default: the log has no overlay line after a loaded course');

  // ------------------------------------------------------------------ switch it on live
  await setMod('debug.overlay', 1);
  check(!!(await waitLog(/debug: overlay layer on/)), 'debug.overlay=1 (live) draws the panel (layer created)');
  check(/debug: overlay shown/.test(log()), 'the log says the overlay is shown');
  const sy = /debug: (\d+) symbols \((\d+) globals, (\d+) functions\)/.exec(log());
  await setMod('debug.tab', 0);
  await sleep(1500);
  check(!!sy && +sy[1] > 1000, `the RE symbol list loaded (${sy ? sy[0] : 'no line'})`);
  await shot('1_state');

  // watch list and call tracer by symbol name
  await setMod('debug.watch', 'g_money_div100,g_tick,g_holes+0x0:1');
  await setMod('debug.trace', 'gameTick,updateGolfers');
  await sleep(1500);
  await setMod('debug.tab', 1);
  await sleep(1500);
  await shot('2_golfers');
  await setMod('debug.tab', 2);
  await sleep(1200);
  await shot('3_staff');
  await setMod('debug.tab', 4);
  await sleep(1200);
  await shot('5_watch');
  await setMod('debug.tab', 5);
  await sleep(1500);
  await shot('6_trace');

  // the cursor tab: a pointer over the middle of the course
  await B.request('wmove', { x: 760, y: 540 });
  await sleep(600);
  await setMod('debug.tab', 3);
  await sleep(1500);
  await shot('4_cursor');
  await setMod('debug.tab', 6);
  await sleep(800);
  await shot('7_report');

  // ------------------------------------------------------------------ hide and show with the key
  await B.request('keydown', { name: 'Left Shift' });
  await B.request('key', { name: 'F12' });
  await B.request('keyup', { name: 'Left Shift' });
  await sleep(800);
  check(/debug: overlay hidden/.test(log()), 'Shift+F12 hides the panel');
  await B.request('keydown', { name: 'Left Shift' });
  await B.request('key', { name: 'F12' });
  await B.request('keyup', { name: 'Left Shift' });
  await sleep(800);
  check((log().match(/debug: overlay shown/g) || []).length >= 2, 'Shift+F12 shows it again');
  check(!/options: .*open/i.test(log().split('\n').slice(-12).join('\n')), 'the hotkey did not open the Options page');

  // ------------------------------------------------------------------ the bug report
  await B.request('pause');
  await sleep(600);
  const money = await peek('0x571fd4');
  const tick = await peek('0x834170');
  await setMod('debug.report_now', 1);
  const m = await waitLog(/debug: bug report saved to (\S+) \(screenshot (\w+), log (\w+)\)/, 40000);
  check(!!m, 'the report was saved (log line)');
  if (m) {
    const dir = m[1];
    check(m[2] === 'yes', 'the report has a screenshot');
    check(m[3] === 'yes', 'the report has the game log');
    const has = (f) => fs.existsSync(path.join(dir, f)) && fs.statSync(path.join(dir, f)).size > 0;
    check(has('screenshot.png'), 'screenshot.png in the folder');
    check(has('golf.log') && /debug: overlay/.test(fs.readFileSync(path.join(dir, 'golf.log'), 'utf8')), 'golf.log in the folder, with the overlay lines');
    check(has('state.json') && has('README.txt'), 'state.json and README.txt in the folder');
    fs.copyFileSync(path.join(dir, 'screenshot.png'), path.join(shotsDir, '8_report_screenshot.png'));
    fs.copyFileSync(path.join(dir, 'state.json'), path.join(shotsDir, '8_report_state.json'));
    let st = null;
    try { st = JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8')); } catch (e) { console.log('state.json: ' + e.message); }
    check(!!st, 'state.json is valid JSON');
    if (st) {
      check(st.money === money * 100, `state.json money ${st.money} = the game's ${money * 100}`);
      check(Math.abs(st.date.tick - tick) <= 2, `state.json tick ${st.date.tick} is the game's ${tick}`);
      check(Array.isArray(st.golfers) && st.golfers.length > 0 && 'mood' in st.golfers[0].fields && 'x' in st.golfers[0].fields,
        `state.json lists ${st.golfers && st.golfers.length} golfers with decoded fields (mood, x, ...)`);
      check(Array.isArray(st.holes) && st.holes.length >= 9 && st.holes[0].fields.par > 0, `state.json lists ${st.holes && st.holes.length} holes with par`);
      check(st.watch.some((w) => w.name === 'g_money_div100' && w.value === money), 'the watch list holds the money by name, with the right value');
      const tr = Object.fromEntries(st.trace.map((t) => [t.fn, t.calls]));
      check(tr.gameTick > 0, `the call tracer counted gameTick calls (${tr.gameTick})`);
      check(Array.isArray(st.staff), `state.json lists ${st.staff && st.staff.length} staff records`);
      console.log(`info pick: ${JSON.stringify(st.sprite_under_cursor).slice(0, 300)}`);
      check(st.sprite_under_cursor.result === 1 || st.sprite_under_cursor.result === 0 || st.sprite_under_cursor.result === -1,
        'the sprite pick answered (found, none, or art pack off)');
    }
  }
  await B.request('resume');
  check(!/(crash|fatal|exception)/i.test(log().split('\n').filter((l) => l.startsWith('debug')).join('\n')), 'no debug line mentions a crash');
} catch (e) {
  console.log('FAIL ' + label + ': ' + (e && e.stack || e));
  fails++;
  exitCode = 1;
} finally {
  try { await instances.stopAll(); } catch { /* exiting anyway */ }
}
process.exit(fails || exitCode ? 1 : 0);

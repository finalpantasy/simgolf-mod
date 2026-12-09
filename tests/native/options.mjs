// tests/native/options.mjs (cards task-24 and task-71): the Options page, driven through the game bridge on a
// hidden desktop (muted). Run by tests/native/options.sh; not for hand use.
//
//   node tests/native/options.mjs <label> <title|game> <SIMGOLF_DISPLAY> <shots-dir>
//
// The page is clicked with real window events (bridge wclick, window pixels mapped by the presenter like a real
// mouse). Where the pieces are comes from golf.log ("options: layout" lines, target pixels, SIMGOLF_OPTIONS_LOG=1).
//   title: the Frosted Mint start menu, its Options pill, the Graphics tab: Textures (HD, Pixel HD, Original) live,
//          options.ini written, Esc closes, the choice survives a restart; switches and Reset this tab
//   game:  a saved game: the F11 key cycles the Textures look with a note, the page opens from the wrench menu's
//          "Options..." item, the game stands still while it is open, Esc closes
// Prints "ok" / "FAIL" lines; exit 0 when none failed, 1 otherwise, 3 cannot run.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
if(!process.env.GAMELOCK_SLOT)throw Error('Machine lock required');
execFileSync('powershell.exe',['-NoProfile','-Command',`(Get-Process -Id ${process.pid}).PriorityClass='BelowNormal'`],{windowsHide:true});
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
const optionsFile = path.resolve(root, 'build', 'tmp', `options-${label}.ini`).replaceAll('\\', '/');
fs.mkdirSync(path.dirname(optionsFile), { recursive: true });
fs.rmSync(optionsFile, { force: true });

const instances = new Instances(root);
const watchdog=setTimeout(async()=>{console.log('FAIL: 540-second watchdog');await instances.stopAll();process.exit(1);},540000);
const launch = (extraEnv = {}, mods) => instances.launch({
  mods,
  env: { SIMGOLF_DISPLAY: display, SIMGOLF_FRONTEND_LOG: '1', SIMGOLF_OPTIONS_LOG: '1', SIMGOLF_OPTIONS_FILE: optionsFile, SIMGOLF_ART_DEFAULT: 'original', ...extraEnv },
});
const wavFile = path.resolve(root, 'build', 'tmp', `mix-${label}.wav`).split(path.sep).join('/');
let inst = await launch(mode === 'game' ? { SIMGOLF_FRONTEND: 'original' } : mode === 'audio' ? { SIMGOLF_TEST_MIXWAV: wavFile } : {});
let B = inst.bridge;
let exitCode = 0;
class Done extends Error {}
try {
  await instances.waitTitle(inst);
  const symbols = new Symbols(path.join(root, 'data', 'symbols.json'));
  let ui = new UI(inst, symbols);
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
  // the latest layout of a screen line: name -> [window x, window y]
  const layout = (re, from = 0) => {
    const l = logLines().slice(from).filter((x) => re.test(x)).pop();
    if (!l) return null;
    const t = /target (\d+)x(\d+)/.exec(l);
    if (!t || (/options: layout/.test(l) && !/ end$/.test(l))) return null;   // a line still being written
    const k = winW / +t[1];
    const out = {};
    for (const m of l.matchAll(/ ([a-z]+\d*(?:s\d+)?) (-?\d+),(-?\d+)/g)) out[m[1]] = [Math.round(+m[2] * k), Math.round(+m[3] * k)];
    return out;
  };
  async function waitLayout(re, from = 0, ms = 15000) {
    const t0 = Date.now();
    for (;;) {
      const L = layout(re, from);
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
  const optLayout = /options: layout /;
  const iniText = () => (fs.existsSync(optionsFile) ? fs.readFileSync(optionsFile, 'utf8') : '');
  // options.ini is written at once (the game's log is buffered and can lag a quiet game by a long while)
  async function waitIni(re, ms = 30000) {
    const t0 = Date.now();
    for (;;) {
      if (re.test(iniText())) return true;
      if (Date.now() - t0 > ms) return false;
      await sleep(150);
    }
  }
  const logAll = () => logLines().join('\n');

  if (mode === 'title') {
    let T = await waitLayout(/frontend: layout screen 1 /);
    check(!!T && T.btn6, 'the start menu has an Options pill next to Quit');
    if (!T) throw new Done();
    await shot('title');
    let m = mark();
    await click(T.btn6);
    let O = await waitLayout(optLayout, m, 15000);
    check(!!O && O.tab0 && O.row0 && O.row0s0 && O.row0s1 && O.row0s2 && O.close && O.done && O.reset, 'the Options page opens with its Graphics tab: Textures with three choices, Close, Done, Reset');
    check(/ui: Options page layer on/.test(logAll()), 'the Options layer is on');
    await sleep(1200);
    await shot('options_graphics');
    // Textures: Pixel HD
    m = mark();
    await click(O.row0s1);
    check(!!(await waitIni(/textures=pixel_hd/)), 'a click on Pixel HD sets art.textures');
    await sleep(800);
    check(/\[art\]/.test(iniText()) && /textures=pixel_hd/.test(iniText()), 'options.ini holds [art] textures=pixel_hd');
    O = await waitLayout(optLayout, mark() - 2, 4000) || O;
    await shot('options_pixel_hd');
    m = mark();
    await click(O.row0s2);
    check(!!(await waitIni(/textures=original/)), 'Original');
    check(/textures=original/.test(iniText()), 'options.ini holds textures=original');
    m = mark();
    await click(O.row0s0);
    check(!!(await waitIni(/textures=hd/)), 'HD');
    // a switch (smooth scrolling) and Reset this tab
    const rows = Object.keys(O).filter((k) => /^row\d+$/.test(k)).length;
    check(rows >= 6, `the Graphics tab lists its rows (${rows})`);
    m = mark();
    await click(O.row2s0);
    check(!!(await waitIni(/\[display\][^\[]*smooth=/)), 'a switch (smooth scrolling) changes');
    m = mark();
    await click(O.reset);
    check(!!(await waitIni(/textures=hd/)), 'Reset this tab sets Textures back to HD');
    await sleep(500);
    // the Gameplay tab on the start menu: game speed yes, the running game's preferences not
    m = mark();
    await click(O.tab1);
    const G0 = await waitLayout(/options: layout tab 1 /, m, 20000);
    check(!!G0 && G0.row0s0 && G0.row0s4 && G0.row1s0 && G0.row1s1, 'Gameplay tab offers Game speed and both Staff limit slider endpoints');
    await sleep(800);
    await shot('options_gameplay');
    await click(G0.row0s1);
    check(!!(await waitIni(/speed=2/)), 'Game speed 2x is kept in options.ini');
    m = mark();
    await click(G0.reset);
    check(!!(await waitIni(/speed=1/)), 'Reset this tab puts Game speed back to 1x');
    await click(G0.tab0);
    await sleep(1500);
    // Esc closes
    m = mark();
    await B.request('key', { name: 'Escape' });
    await sleep(2500);
    const after = logLines().slice(m).filter((x) => optLayout.test(x)).length;
    const lastOpt = logLines().slice(m).filter((x) => optLayout.test(x));
    check(!lastOpt.length || after <= 1, 'Esc closes the page (no more layout lines)');
    check(!!(await waitLog(m, /frontend: layout screen 1 /, 8000)), 'the start menu is back and takes clicks');
    // choose Pixel HD again, then restart: it comes back
    m = mark();
    await click(T.btn6);
    O = await waitLayout(optLayout, m, 15000);
    await sleep(800);
    await click(O.row0s1);
    await waitIni(/textures=pixel_hd/);
    await sleep(500);
    const keep = iniText();
    check(/textures=pixel_hd/.test(keep), 'Pixel HD saved');
    await instances.stop(inst.id);
    inst = await launch({}, undefined);
    B = inst.bridge;
    await instances.waitTitle(inst);
    await sleep(2500);
    check(/art: \d+ files indexed .*looks: people=locked buildings=locked trees=locked terrain=locked animals=locked ui=locked effects=locked/.test(logAll()) || /art: .*pixel/.test(logAll()),
      'after a restart the art pack starts with the Pixel HD look from options.ini');
    throw new Done();
  }

  if (mode === 'audio') {
    // The start menu plays music. SIMGOLF_MIXWAV records the mix (muted run: nothing is heard); the loudness of the
    // last seconds is read from the file while the Audio tab's sliders and switch are used.
    const rms = (secs = 1.5) => {
      const d = fs.readFileSync(wavFile);
      const n = Math.max(0, (d.length - 44) >> 2);
      const take = Math.min(n, Math.round(secs * 44100));
      let sum = 0;
      for (let i = n - take; i < n; i++) {
        const l = d.readInt16LE(44 + i * 4) / 32768, r = d.readInt16LE(46 + i * 4) / 32768;
        sum += l * l + r * r;
      }
      return Math.sqrt(sum / Math.max(1, take * 2));
    };
    const settle = async (want, ms = 30000) => {   // the loudness once the mixer has taken the setting
      const t0 = Date.now();
      let v = rms();
      while (Date.now() - t0 < ms) {
        await sleep(1500);
        v = rms();
        if (want(v)) return v;
      }
      return v;
    };
    let T = await waitLayout(/frontend: layout screen 1 /);
    check(!!T && T.btn6, 'the start menu is up');
    if (!T) throw new Done();
    const base = await settle((v) => v > 0.005, 40000);
    check(base > 0.005, `the start menu plays music (loudness ${base.toFixed(4)})`);
    let m = mark();
    await click(T.btn6);
    let O = await waitLayout(optLayout, m, 20000);
    check(!!O && O.tab3, 'the Options page has an Audio tab');
    await click(O.tab3);
    const A = await waitLayout(/options: layout tab 3 /, m, 20000);
    await sleep(800);
    check(!!A && A.row0s0 && A.row0s1 && A.row1s1 && A.row2s1 && A.row3s0, 'the Audio tab has Master, Music and Effects sliders and a Mute switch');
    await shot('options_audio');
    const row = (n, end) => A['row' + n + 's' + end];
    // master to 0
    await click(row(0, 0));
    check(await waitIni(/master=0/), 'Master volume 0 is kept in options.ini');
    const quiet = await settle((v) => v < 0.0015);
    check(quiet < 0.0015, `Master volume 0: silence (loudness ${quiet.toFixed(4)})`);
    // and back to full
    await click(row(0, 1));
    check(await waitIni(/master=100/), 'Master volume 100 is kept');
    const loud = await settle((v) => v > 0.005);
    check(loud > 0.005, `Master volume 100: the music is back (loudness ${loud.toFixed(4)})`);
    // music to 0
    await click(row(1, 0));
    check(await waitIni(/music=0/), 'Music volume 0 is kept');
    const nomusic = await settle((v) => v < 0.0015);
    check(nomusic < 0.0015, `Music volume 0: the start menu's music is gone (loudness ${nomusic.toFixed(4)})`);
    await click(row(1, 1));
    await settle((v) => v > 0.005);
    // mute
    await click(row(3, 0));
    check(await waitIni(/mute=1/), 'Mute is kept');
    const muted = await settle((v) => v < 0.0015);
    check(muted < 0.0015, `Mute: silence (loudness ${muted.toFixed(4)})`);
    await shot('options_audio_muted');
    await click(row(3, 0));
    const again = await settle((v) => v > 0.005);
    check(again > 0.005, `Mute off: the music is back (loudness ${again.toFixed(4)})`);
    throw new Done();
  }

  if (mode === 'game') {
    const save = path.resolve(root, 'game', 'Saved Games', 'Showcase Resort.sve');
    if (!fs.existsSync(save)) { console.log(`skip: ${save} missing`); exitCode = 3; throw new Done(); }
    const { canvasInfo } = await lib('tiles.js');
    await ui.load(save);
    await sleep(6000);
    const tick = async () => Number(await symbols.read(B, 'tick'));
    // F11: original -> HD -> Pixel HD -> Original, with a note on screen
    let m = mark();
    await B.request('key', { name: 'F11' });
    check(!!(await waitIni(/textures=hd/)), 'F11 switches the Textures look (Original -> HD)');
    await sleep(500);
    await shot('f11_note');
    await sleep(3500);
    await B.request('key', { name: 'F11' });
    check(!!(await waitIni(/textures=pixel_hd/)), 'F11 again: Pixel HD');
    check(!!(await waitLog(m, /art: looks now .*terrain=locked.* pixel=1 textures=pixel_hd/, 60000)), 'the art pack follows live (every category locked, pixel grid on)');
    await sleep(2500);
    await shot('f11_pixel_hd');
    check(/textures=pixel_hd/.test(iniText()), 'the F11 choice is kept in options.ini');
    await B.request('key', { name: 'F11' });
    check(!!(await waitIni(/textures=original/)), 'F11 again: Original');
    await sleep(2000);
    // the wrench menu: its "Edit Preferences" item is "Options..." and opens the page
    const { dy } = await canvasInfo(B);
    m = mark();
    await ui.click(131, 580 + dy);
    await sleep(2500);
    await shot('wrench_menu');
    await ui.click(220, 367 + dy + 5 * 24);
    const O = await waitLayout(optLayout, m, 12000);
    check(!!O && O.tab0 && O.row0s0, 'the wrench menu item opens the Options page over the course');
    await sleep(500);
    const t0 = await tick();
    await sleep(3000);
    const t1 = await tick();
    check(t1 === t0, `the game stands still while the page is open (tick ${t0} -> ${t1})`);
    await shot('options_in_game');
    m = mark();
    await click(O.row0s1);
    check(!!(await waitIni(/textures=pixel_hd/)), 'a click on Pixel HD in the page, over the course');
    await sleep(2500);
    await shot('options_in_game_pixel_hd');
    // the Gameplay tab: the game's own preferences word and the game speed
    m = mark();
    await click(O.tab1);
    let G = await waitLayout(/options: layout tab 1 /, m, 30000);
    check(!!G && G.row0s0 && G.row0s4 && G.row5s0, 'the Gameplay tab lists the game speed and the preferences of the running game');
    await sleep(800);
    await shot('options_gameplay');
    const word = async () => Number((await B.request('peek', { addr: '0x5a5a00', type: 'u32' })).value);
    await B.request('wmove', {x:1200,y:650}); await B.request('wwheel',{x:1200,y:650,n:-3});
    await sleep(1500); G = layout(/options: layout tab 1 /);
    const w0 = await word();
    await click(G.row7s0);   // Golfer thoughts, after the Staff limit and Career clubhouse controls
    await sleep(1500);
    const w1 = await word();
    check(((w0 ^ w1) & 16) !== 0, `a preference switch flips its bit in the game's word (0x${w0.toString(16)} -> 0x${w1.toString(16)})`);
    await click(G.row7s0);
    await sleep(1500);
    check((await word()) === w0, 'and back');
    await B.request('wwheel',{x:1200,y:650,n:100}); await sleep(1500); G = layout(/options: layout tab 1 /);
    await click(G.row0s2);   // game speed 3x
    check(!!(await waitIni(/speed=3/)), 'Game speed 3x is kept in options.ini');
    await B.request('key', { name: 'Escape' });
    await sleep(2500);
    const c0 = await B.request('speed', {});
    await sleep(4000);
    const c1 = await B.request('speed', {});
    const ratio = (c1.clock_ms - c0.clock_ms) / (c1.real_ms - c0.real_ms);
    check(ratio > 2.6 && ratio < 3.4, `the game clock runs ${ratio.toFixed(2)}x real time at Game speed 3x`);
    const t2 = await tick();
    await sleep(3000);
    const t3 = await tick();
    check(t3 > t2, `the game runs again after Esc (tick ${t2} -> ${t3})`);
    // F12 opens the page too and closes it again
    m = mark();
    await B.request('key', { name: 'F12' });
    check(!!(await waitLayout(optLayout, m, 8000)), 'F12 opens the page');
    await B.request('key', { name: 'F12' });
    await sleep(2500);
    const t4 = await tick();
    await sleep(3000);
    check((await tick()) > t4, 'F12 closes it and the game runs on');
    throw new Done();
  }
} catch (e) {
  if (!(e instanceof Done)) { console.log(`FAIL ${label}: ${e.stack || e}`); fails++; }
} finally {
  try { await instances.stop(inst.id); } catch { /* gone */ }
  fs.copyFileSync(inst.log, path.join(shotsDir, 'golf.log'));
  process.exit(exitCode || (fails ? 1 : 0));
}

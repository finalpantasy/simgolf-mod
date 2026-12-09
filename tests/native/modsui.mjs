// tests/native/modsui.mjs (card task-22): the Mods screen, driven through the game bridge on a hidden desktop
// (muted). Run by tests/native/modsui.sh; not for hand use.
//
//   node tests/native/modsui.mjs <label> <title|game> <SIMGOLF_DISPLAY> <shots-dir>
//
// The game runs on a private copy of the mods folder (build/tmp/modsui-<label>/mods), so load_order.toml can be
// read back. Where the pieces are comes from golf.log ("modsui: layout" lines, target pixels).
//   title: the start menu's Mods pill; search; toggle a mod (the conflict and the dependency show in the shots);
//          make a profile; reorder with the down button; Apply; load_order.toml holds the profile and the order
//   game:  a saved game; Shift+F12 opens the page over the course (the game stands still); the wrench menu's
//          Options... page has a Mods button; closing with an unapplied change asks; Undo changes; Esc closes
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

// a private mods folder: the built-ins and the sample mods, never the examples
const modsDir = path.resolve(root, 'build', 'tmp', `modsui-${label}`, 'mods');
fs.rmSync(path.dirname(modsDir), { recursive: true, force: true });
fs.cpSync(path.join(root, 'mods'), modsDir, { recursive: true, filter: (s) => !/[\\/]examples([\\/]|$)/.test(s) });
const loadOrder = path.join(modsDir, 'load_order.toml');
const optionsFile = path.resolve(root, 'build', 'tmp', `modsui-${label}`, 'options.ini').replaceAll('\\', '/');

const instances = new Instances(root);
const inst0 = await instances.launch({
  env: {
    SIMGOLF_DISPLAY: display, SIMGOLF_FRONTEND_LOG: '1', SIMGOLF_MODS_LOG: '1', SIMGOLF_OPTIONS_LOG: '1',
    SIMGOLF_OPTIONS_FILE: optionsFile, SIMGOLF_MODS_DIR: modsDir, SIMGOLF_NO_SHELL: '1',
    ...(mode === 'game' ? { SIMGOLF_FRONTEND: 'original' } : {}),
  },
});
const inst = inst0;
const B = inst.bridge;
let exitCode = 0;
class Done extends Error {}
try {
  await instances.waitTitle(inst);
  const symbols = new Symbols(path.join(root, 'data', 'symbols.json'));
  const ui = new UI(inst, symbols);
  const logLines = () => fs.readFileSync(inst.log, 'utf8').split(/\r?\n/);
  const mark = () => { const l = logLines(); return l[l.length - 1] === '' ? l.length - 1 : l.length; };   // the first new line must not be skipped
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
  // the newest complete "modsui: layout" line after `from`: names -> [window x, window y], plus the state words
  const modsLayout = (from = 0, pred = () => true) => {
    const ls = logLines().slice(from).filter((x) => /modsui: layout /.test(x) && / end$/.test(x));
    for (let i = ls.length - 1; i >= 0; i--) {
      const l = ls[i];
      const t = /target (\d+)x(\d+)/.exec(l);
      const k = winW / +t[1];
      const out = { _line: l };
      for (const m of l.matchAll(/ ([a-z_0-9]+) (-?\d+),(-?\d+)/g)) out[m[1]] = [Math.round(+m[2] * k), Math.round(+m[3] * k)];
      out.sel = /sel (\S+)/.exec(l)[1];
      out.profile = /profile (\S+)/.exec(l)[1];
      out.dirty = +/dirty (\d)/.exec(l)[1];
      out.restart = +/restart (\d)/.exec(l)[1];
      out.dlg = +/dlg (\d)/.exec(l)[1];
      if (pred(out)) return out;
    }
    return null;
  };
  async function waitMods(from, pred = () => true, ms = 15000) {
    const t0 = Date.now();
    for (;;) {
      const L = modsLayout(from, pred);
      if (L) return L;
      if (Date.now() - t0 > ms) return null;
      await sleep(200);
    }
  }
  const click = async (p) => {
    await B.request('wmove', { x: p[0], y: p[1] });
    await sleep(450);
    await B.request('wclick', { x: p[0], y: p[1] });
  };
  const key = async (name) => { await B.request('key', { name }); await sleep(250); };
  const typeWord = async (w) => { for (const ch of w) await key(ch); };
  const tomlText = () => (fs.existsSync(loadOrder) ? fs.readFileSync(loadOrder, 'utf8') : '');
  const listOf = (name) => {
    const m = new RegExp(`\\[profiles\\.${name}\\]\\s*mods = \\[([^\\]]*)\\]`).exec(tomlText());
    return m ? m[1].split(',').map((s) => s.replace(/["\s]/g, '')).filter(Boolean) : null;
  };
  const logAll = () => logLines().join('\n');

  if (mode === 'title') {
    const T = await waitMods(0, () => false, 1) || null;   // (no page yet)
    // the start menu
    const t0 = Date.now();
    let fe = null;
    while (Date.now() - t0 < 20000 && !fe) {
      const l = logLines().filter((x) => /frontend: layout screen 1 /.test(x)).pop();
      if (l && / btn7 /.test(l)) {
        const t = /target (\d+)x(\d+)/.exec(l);
        const m = / btn7 (-?\d+),(-?\d+)/.exec(l);
        fe = [Math.round(+m[1] * winW / +t[1]), Math.round(+m[2] * winW / +t[1])];
      } else await sleep(300);
    }
    check(!!fe, 'the start menu has a Mods pill (btn7)');
    if (!fe) throw new Done();
    await shot('start_menu');
    let m = mark();
    await click(fe);
    let L = await waitMods(m, (x) => x.close && x.apply && x.profile);
    check(!!L, 'the Mods screen opens from the start menu');
    check(/modsui: opened \(start menu\), \d+ mods installed/.test(logAll()), 'it read the installed mods from the mods folder');
    if (!L) throw new Done();
    check(L.profile === 'default' && L.dirty === 0, 'it starts on the active profile, nothing changed');
    await sleep(800);
    await shot('list');

    // search: only the sample mods
    m = mark();
    await typeWord('sample');
    L = await waitMods(m, (x) => x.row_sample_cheap_bar && x.row_sample_pricey_bar && !x.row_hd_presentation);
    check(!!L, 'typing "sample" filters the list to the sample mods');
    if (!L) throw new Done();

    // a profile of our own
    m = mark();
    await click(L.new);
    L = await waitMods(m, (x) => x.dlg === 1);
    check(!!L, 'New opens the profile dialog');
    await typeWord('testset');
    await key('Return');
    L = await waitMods(m, (x) => x.profile === 'testset' && x.dlg === 0);
    check(!!L, 'a new profile "testset" is made and selected');
    check(/modsui: profile testset created/.test(logAll()), 'the action is logged');
    if (!L) throw new Done();
    check(L.dirty === 1, 'a new profile is a pending change until Apply');

    // turn mods on: the one with a dependency first (the resolver turns the dependency on by itself)
    m = mark();
    await click(L.toggle_sample_bar_tips);
    L = await waitMods(m, (x) => x.dirty === 1 && x.profile === 'testset');
    check(!!(await waitLog(m, /modsui: enabled sample_bar_tips/)), 'toggling Snack Bar Tips turns it on');
    await sleep(900);
    L = await waitMods(m, (x) => x.restart === 1) || L;
    check(L.restart === 1, 'the change needs a restart (the footer says so)');
    m = mark();
    await click(L.toggle_sample_cheap_bar);
    check(!!(await waitLog(m, /modsui: enabled sample_cheap_bar/)), 'Cheap Snack Bar on');
    m = mark();
    L = await waitMods(m, (x) => x.toggle_sample_pricey_bar) || L;
    await click(L.toggle_sample_pricey_bar);
    check(!!(await waitLog(m, /modsui: enabled sample_pricey_bar/)), 'Pricey Snack Bar on: it conflicts with Cheap Snack Bar');
    L = await waitMods(m, (x) => x.row_sample_pricey_bar) || L;
    await click(L.row_sample_pricey_bar);
    await sleep(1200);
    await shot('conflict');

    // reorder: move Pricey Snack Bar earlier with the up button until it is first in the list
    m = mark();
    L = await waitMods(m, (x) => x.up_sample_pricey_bar) || L;
    await click(L.up_sample_pricey_bar);
    check(!!(await waitLog(m, /modsui: moved sample_pricey_bar earlier/)), 'the up button moves a mod earlier in the load order');
    m = mark();
    L = await waitMods(m, (x) => x.up_sample_pricey_bar) || L;
    await click(L.up_sample_pricey_bar);
    await waitLog(m, /modsui: moved sample_pricey_bar earlier/);

    // the profile menu
    m = mark();
    await click(L.pillbtn);
    check(!!(await waitLog(m, /modsui: profile menu opened/)), 'the profile pill opens the list of profiles');
    await sleep(1200);
    await shot('profile_menu');
    m = mark();
    await key('Escape');
    await sleep(600);
    L = await waitMods(m, (x) => x.dlg === 0 && x.apply) || L;
    check(L.dirty === 1 && L.profile === 'testset', 'Esc closes the list only; the page and the draft stay');

    // Apply
    m = mark();
    L = await waitMods(m, (x) => x.apply && x.dirty === 1) || L;
    await click(L.apply);
    check(!!(await waitLog(m, /modsui: applied profile testset, restart needed/)), 'Apply writes the file and says a restart is needed');
    await sleep(1000);
    await shot('applied');
    const ts = listOf('testset');
    check(!!ts && ts.join(',') === 'sample_pricey_bar,sample_bar_tips,sample_cheap_bar', `load_order.toml holds testset in the new order (${ts})`);
    check(/^active = "testset"/m.test(tomlText()), 'load_order.toml makes testset the active profile');
    const def = listOf('default');
    check(!!def && def.includes('hd_presentation') && !def.includes('sample_cheap_bar'), 'the default profile is untouched');
    L = await waitMods(mark() - 40, (x) => x.dirty === 0) || modsLayout(0);
    check(L && L.dirty === 0, 'after Apply nothing is pending');

    // Esc closes (nothing pending)
    m = mark();
    await key('Escape');       // clears the search
    await sleep(500);
    await key('Escape');
    { const hit = await waitLog(m, /modsui: closed/, 20000); if (!hit) { const all = logLines(); console.log('debug: m=' + m + ' lines=' + all.length + ' closedAt=' + all.findIndex((x) => /modsui: closed/.test(x))); } check(!!hit, 'Esc closes the page'); }
    await sleep(800);
    await shot('closed');
    throw new Done();
  }

  if (mode === 'game') {
    const save = path.resolve(root, 'game', 'Saved Games', 'Showcase Resort.sve');
    if (!fs.existsSync(save)) { console.log(`skip: ${save} missing`); exitCode = 3; throw new Done(); }
    const { canvasInfo } = await lib('tiles.js');
    await ui.load(save);
    await sleep(6000);
    const tick = async () => Number(await symbols.read(B, 'tick'));
    let m = mark();
    await B.request('keydown', { name: 'Left Shift' });
    await B.request('key', { name: 'F12' });
    await B.request('keyup', { name: 'Left Shift' });
    let L = await waitMods(m, (x) => x.close && x.apply);
    check(!!L, 'Shift+F12 opens the Mods screen over the running game');
    check(/modsui: opened \(in a game\)/.test(logAll()), 'it knows a game is running');
    if (!L) throw new Done();
    await sleep(800);
    const t0 = await tick();
    await sleep(3000);
    const t1 = await tick();
    check(t1 === t0, `the game stands still while the page is open (tick ${t0} -> ${t1})`);
    await shot('in_game');
    // a change, then closing asks
    m = mark();
    await typeWord('sample');
    L = await waitMods(m, (x) => x.toggle_sample_cheap_bar && !x.row_hd_presentation);
    if (!L) throw new Done();
    await click(L.toggle_sample_cheap_bar);
    check(!!(await waitLog(m, /modsui: enabled sample_cheap_bar/)), 'a mod is turned on in the game');
    await sleep(1000);
    await shot('in_game_changed');
    m = mark();
    await key('Escape');       // clears the search
    await key('Escape');       // asks about the unapplied change
    L = await waitMods(m, (x) => x.dlg === 4);
    check(!!L, 'closing with an unapplied change asks what to do');
    await sleep(800);
    await shot('close_question');
    await key('Escape');       // keep editing
    m = mark();
    L = await waitMods(m, (x) => x.dlg === 0 && x.revert) || L;
    await click(L.revert);
    L = await waitMods(m, (x) => x.dirty === 0);
    check(!!L, 'Undo changes puts the draft back');
    check(!tomlText().includes('sample_cheap_bar'), 'nothing was written to load_order.toml');
    m = mark();
    await key('Escape');
    { const hit = await waitLog(m, /modsui: closed/, 20000); if (!hit) { const all = logLines(); console.log('debug: m=' + m + ' lines=' + all.length + ' closedAt=' + all.findIndex((x) => /modsui: closed/.test(x))); } check(!!hit, 'Esc closes the page'); }
    await sleep(2500);
    const t2 = await tick();
    await sleep(2000);
    check((await tick()) !== t2, 'the game runs again after the page closes');

    // the wrench menu's Options... page has a Mods button
    const { dy } = await canvasInfo(B);
    m = mark();
    await ui.click(131, 580 + dy);
    await sleep(2500);
    await ui.click(220, 367 + dy + 5 * 24);
    const O = await waitLog(m, /options: layout .* mods \d+,\d+/, 15000);
    check(!!O, 'the Options page (wrench menu) has a Mods button');
    if (O) {
      const mm = / mods (\d+),(\d+)/.exec(O), tt = /target (\d+)x/.exec(O);
      const p = [Math.round(+mm[1] * winW / +tt[1]), Math.round(+mm[2] * winW / +tt[1])];
      m = mark();
      await click(p);
      L = await waitMods(m, (x) => x.close && x.apply);
      check(!!L, 'the Mods button opens the Mods screen');
      await sleep(600);
      await shot('from_options');
      await key('Escape');
    }
    throw new Done();
  }
} catch (e) {
  if (!(e instanceof Done)) { console.log(`FAIL ${label}: ${e && e.stack || e}`); fails++; }
} finally {
  try { await instances.stop(inst.id); } catch { /* gone */ }
}
process.exit(exitCode === 3 ? 3 : fails ? 1 : 0);

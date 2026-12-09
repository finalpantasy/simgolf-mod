// tests/native/ui_sweep_lib.mjs (card task-107): shared parts of the old-UI leak sweep. One hidden, muted, BelowNormal
// game per part; the part plays through the real Frosted Mint UI with window-pixel clicks and keys, takes a picture
// at every step and a few pictures during every change (burst), then tools/ui_leak_detect.py scans every picture for
// the original UI's colours. Exit 0: no old UI anywhere (or only in "known" frames owned by another card); 1: a leak;
// 3: cannot run (another golf is running).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { Instances } from '../../tools/mcp/simgolf/lib/instances.js';
import { Symbols } from '../../tools/mcp/simgolf/lib/symbols.js';
import { UI } from '../../tools/mcp/simgolf/lib/ui.js';
import { visibleWindows } from '../../tools/mcp/simgolf/lib/visible.js';
import { bmpToPng } from '../../tools/mcp/simgolf/lib/png.js';

export const root = path.resolve(import.meta.dirname, '../..');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PY = process.env.PYTHON || 'python';
// Screens that keep the original art on purpose (a decision, not a leak). Fractions of the picture: x0 y0 x1 y1.
// prefix of the label -> rectangles ignored by the detector
export const INTENDED = {
  diff: [[0.2, 0.3, 0.8, 0.75]],   // the four difficulty faces are the game's own art, kept in the Frosted cards (new game and championship)
  champ1: [[0.2, 0.3, 0.8, 0.75]],
};

// opts: { name, original: bool (everything original: the control that must show leaks), minutes, known: [label prefixes owned by another card] }
export async function runPart(opts, body) {
  if (!process.env.GAMELOCK_SLOT) throw Error('Run the UI sweep inside the shared game lease');
  const out = path.join(root, 'build', 'shots', 'ui-leak-sweep', opts.name,
    new Date().toISOString().replaceAll(':', '-'));
  fs.mkdirSync(out, { recursive: true });
  const instances = new Instances(root);
  const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const binaryHash = hash(path.join(root, 'build/native/golf.exe'));
  const savePath = path.join(instances.gameDir(), 'Saved Games/Showcase Resort.sve'), sourceSaveHash = hash(savePath);
  const notes = [];
  const say = (s) => { console.log(s); notes.push(s); };
  const limit = (opts.minutes || 9) * 60000;
  const t0 = Date.now();
  const watchdog = setTimeout(async () => { say(`FAIL: ${opts.minutes || 9} minute limit`); await instances.stopAll(); process.exit(1); }, limit);
  const orig = !!opts.original;
  const inst = await instances.launch({
    mods: orig ? '[ui]\nfrontend=original\nhud=original\ndialogs=original\nreports=original\ngolfers=original\nloading=original\n' : undefined,
    env: { SIMGOLF_FRONTEND_LOG: '1', SIMGOLF_REPORTS_LOG: '1', SIMGOLF_DIALOGS_LOG: '1', SIMGOLF_HUD_LOG: '1', SIMGOLF_GOLFERS_LOG: '1', SIMGOLF_PRO_SETUP: orig ? 'original' : 'start', SIMGOLF_SEED: '12345',
      ...(orig ? {} : { SIMGOLF_DIALOGS: 'frosted_mint', SIMGOLF_FRONTEND: 'frosted_mint', SIMGOLF_REPORTS: 'frosted_mint' }),
      SIMGOLF_DISPLAY: 'display=windowed;window=1920x1080',
      ...(orig ? {} : { SIMGOLF_FRAMELOG: path.join(out, 'frames.csv'), SIMGOLF_FRAMELOG_SHOTS: path.join(out, 'uncovered-') }), ...(opts.env || {}) } });
  const B = inst.bridge, symbols = new Symbols(path.join(root, 'data/symbols.json')), ui = new UI(inst, symbols);
  let seq = 0;
  const lines = () => fs.readFileSync(inst.log, 'utf8').split(/\r?\n/);
  const mark = () => Math.max(0, lines().length - 1);
  const ctx = {
    B, inst, ui, symbols, say, out, lines, mark,
    async shot(label) { const f = path.join(out, `${String(++seq).padStart(3, '0')}-${label}.png`); await instances.screenshot(inst, f, 2, true); return f; },
    // n pictures ms apart: a few frames during a change, not only the settled screen
    async burst(label, n = 4, ms = 250) { for (let i = 0; i < n; i++) { await ctx.shot(`${label}~${i}`); if (i < n - 1) await sleep(ms); } },
    async click(x, y, wait = 700) { await B.request('wmove', { x, y }); await sleep(150); await B.request('wclick', { x, y }); await sleep(wait); },
    async move(x, y) { await B.request('wmove', { x, y }); await sleep(250); },
    async key(name, wait = 700, count) { await B.request('key', { name, count }); await sleep(wait); },
    async peek(addr, type = 'i32') { return (await B.request('peek', { addr, type })).value; },
    async waitFor(fn, ms = 15000) { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(200); } return null; },
    waitLog(from, re, ms = 20000) { return ctx.waitFor(() => lines().slice(from).find((l) => re.test(l)), ms); },
    lastLog(re) { return lines().filter((l) => re.test(l)).pop(); },
    // newest "frontend: layout screen N ..." as {name: [x, y]}
    layout(screen, from = 0) {
      const line = lines().slice(from).filter((l) => l.startsWith(`frontend: layout screen ${screen} `)).pop();
      if (!line) return null;
      const o = {};
      for (const m of line.matchAll(/ ([a-z]+\d*) (-?\d+),(-?\d+)/g)) o[m[1]] = [+m[2], +m[3]];
      return o;
    },
    rlayout(kind) {
      const line = lines().filter((l) => l.includes(`reports: layout kind ${kind} `)).pop();
      if (!line) return null;
      const o = {};
      for (const m of line.matchAll(/ ([A-Za-z0-9+\-=]+) (\d+),(\d+)/g)) o[m[1]] = [+m[2], +m[3]];
      return o;
    },
    trayLayout() {
      const line = ctx.lastLog(/^hud: tray .+ target /);
      if (!line) return null;
      const m = /^hud: tray (.+) target (\d+)x(\d+) tab (-?\d+) count (\d+)/.exec(line);
      const o = {name:m[1],tab:+m[4],count:+m[5]};
      for (const p of line.matchAll(/ ([ti]\d+) (\d+),(\d+)/g)) o[p[1]]=[Math.round(+p[2]*1920/+m[2]),Math.round(+p[3]*1080/+m[3])];
      return o;
    },
    elapsed: () => Math.round((Date.now() - t0) / 1000),
    // the HUD's build bar: make sure it is open before a dock click
    async ensureBar() {
      const st = ctx.lastLog(/^hud: bar (open|collapsed)/);
      if (!st || /collapsed/.test(st)) await ctx.click(36, 1044, 900);
    },
    // close whatever is open (Esc closes a modal, then the bar), then open the build bar and one dock tray
    async openDock(x, wait = 1100) {
      for (let i = 0; i < 5 && (await B.request('ping')).modal; i++) {
        const ls=lines(), opened=ls.findLastIndex(l=>/^reports: open 33 native 1/.test(l)), closed=ls.findLastIndex(l=>/^reports: closed 33 /.test(l));
        if (opened>closed && ctx.rlayout(33)?.done) await ctx.click(...ctx.rlayout(33).done,600);
        else await ctx.key('Escape',500);
      }
      if ((await B.request('ping')).modal) throw Error('An existing modal did not close before opening the dock');
      if (/hud: bar open/.test(ctx.lastLog(/^hud: bar /) || '')) await ctx.click(36,1044,500);
      await ctx.ensureBar();
      const from = ctx.mark();
      await ctx.click(x, 1044, wait);
      if (x===236 || x===276) {
        const first=await ctx.waitLog(from,/^dialogs: item 0 /);
        const expected=x===236 ? /Repeat Last Message/ : /Save.*Game/;
        if (!first || !expected.test(first)) throw Error('Wrong dock menu: '+first);
      }
      return from;
    },
    async menuItem(item, from) {
      const line = await ctx.waitLog(from, new RegExp(`^dialogs: item ${item} `));
      if (!line) throw Error(`Menu item ${item} did not open`);
      const m = /at (\d+),(\d+) size (\d+)x(\d+) target (\d+)x(\d+) \[(.*)\]/.exec(line);
      if (!m) throw Error('Invalid menu layout: ' + line);
      ctx.say(`  menu choice ${item}: ${m[7]}`);
      await ctx.click(Math.round((+m[1] + +m[3]/2)*1920/+m[5]), Math.round((+m[2] + +m[4]/2)*1080/+m[6]), 1200);
    },
    hudState: () => (ctx.lastLog(/^hud: state /) || '').replace(/ money.*/, ''),
    async dock(x, label) {
      await ctx.ensureBar(); await ctx.click(x, 1044, 1000); await ctx.shot(label);
      ctx.say(`  ${label}: ${ctx.hudState()}`);
    },
    // a Frosted-career start from the title through the pro pages to the course: Easy (555,560) or Hard (1095,560)
    async startCareer(difficultyX = 555) {
      const L1 = await ctx.waitFor(() => ctx.layout(1), 30000);
      await ctx.shot('title');
      await ctx.click(...L1.btn1, 1000); await ctx.burst('diff', 3, 250);
      await ctx.click(difficultyX, 560, 800);
      const L3 = await ctx.waitFor(() => ctx.layout(3), 20000);
      await ctx.burst('map', 2, 250);
      // the first row golf lets the player buy (the purchase button shows only then)
      let L3b = null;
      for (let i = 0; i < 16 && !(L3b && L3b.ok); i++) { const m = ctx.mark(); await ctx.click(...L3[`row${i}`], 600); L3b = await ctx.waitFor(() => ctx.layout(3, m), 4000); }
      await ctx.shot('map-selected');
      await ctx.click(...L3b.ok, 300);
      await ctx.burst('loading', 8, 400);
    },
    async finishPro() {
      // the pro creation and skill points pages (card task-102c owns their look): through them to the course
      if (await ctx.waitFor(() => ctx.lastLog(/reports: layout kind 30 /), 60000)) {
        await sleep(1500); await ctx.shot('pro-create');
        await ctx.click(1427, 987, 2500); await ctx.shot('pro-skills');
        const L = ctx.rlayout(33);
        if (L) { for (let i = 0; i < 10; i++) await ctx.click(...L[`sk${i}+`], 450); await ctx.click(...L.done, 300); await ctx.burst('pro-done', 4, 400); }
      }
      await sleep(2500); await ctx.shot('course');
    },
  };
  let ok = true, err = null;
  try {
    if (visibleWindows([inst.pid]).length) throw new Error('game window visible on the normal desktop');
    await body(ctx);
  } catch (e) { ok = false; err = e; say(`FAIL: ${e.stack || e}`); }
  clearTimeout(watchdog);
  await instances.stopAll();
  fs.copyFileSync(inst.log, path.join(out, 'golf.log'));
  for (const name of fs.readdirSync(out).filter(n => /^uncovered-.*\.bmp$/.test(n)))
    fs.writeFileSync(path.join(out, name.replace(/\.bmp$/, '.png')), bmpToPng(fs.readFileSync(path.join(out, name))));
  // ---- frame log (task-106): every presented frame; gap frames = a dialog or report was up and our layer drew none
  let gaps = [], frameCount = 0;
  if (!orig) {
    try {
      const rows = fs.readFileSync(path.join(out, 'frames.csv'), 'utf8').split(/\r?\n/).filter(Boolean).map((l) => l.split(',').map(Number));
      frameCount = rows.length;
      if (!frameCount || rows.some(r=>r.length<7||r.some(v=>!Number.isFinite(v)))) throw Error('empty or malformed frame log');
      gaps = rows.filter((r) => r[5] || r[6]);
      say(`frame log: ${rows.length} frames, ${gaps.length} gap frames (dialog_gap/report_gap)` + (gaps.length ? ': ' + gaps.slice(0, 20).map((r) => r[0]).join(',') : ''));
    } catch (e) { ok = false; say('FAIL frame log unreadable: ' + e.message); }
  }
  // ---- detector
  fs.writeFileSync(path.join(out, 'ignore.json'), JSON.stringify(INTENDED));
  let rc = 0, report = '';
  try {
    report = execFileSync(PY, [path.join(root, 'tools/ui_leak_detect.py'), '--dir', out, '--ignore', path.join(out, 'ignore.json'),
      '--known', (opts.known || []).join(','), '--json', path.join(out, 'result.json'), '--sheet', path.join(out, 'contact-sheet.png'), '--quiet'], { encoding: 'utf8' });
  } catch (e) { rc = e.status; report = (e.stdout || '') + (e.stderr || ''); }
  say(report.trim());
  say(`part ${opts.name}: ${ctx.elapsed()} s, ${seq} pictures, detector exit ${rc}${ok ? '' : ', script FAILED'}`);
  fs.writeFileSync(path.join(out, 'result.txt'), notes.join('\n') + '\n');
  const saveUnchanged = hash(savePath) === sourceSaveHash;
  if (!saveUnchanged) { ok = false; say('FAIL source save changed'); }
  fs.writeFileSync(path.join(out, 'receipt.json'), JSON.stringify({part:opts.name,exe_sha256:binaryHash,pictures:seq,
    frames:frameCount,gaps:gaps.length,detector_exit:rc,source_save_unchanged:saveUnchanged,
    ok:orig ? rc===1&&ok : ok&&rc===0&&!gaps.length},null,2));
  if (orig) { say(rc === 1 ? 'PASS control: the detector sees the old UI with everything original' : 'FAIL control: no old UI found with everything original'); process.exit(rc === 1 && ok ? 0 : 1); }
  process.exit(ok && rc === 0 && !gaps.length ? 0 : 1);
}

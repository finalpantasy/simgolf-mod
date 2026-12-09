// tests/native/golfers_look.mjs (card task-60): the golfer names, thought bubbles and mood
// faces in the game, hidden desktop, muted. One game, the Showcase Resort save, paused on a
// frame with thoughts; each variant of the settings is switched live (mods_set) and shot with
// hdshot at the render size. Writes PNGs, the share of the screen each variant changes against
// a baseline with names and bubbles off (coverage), and golf.log checks.
//
//   node tests/native/golfers_look.mjs <out-dir> <SIMGOLF_DISPLAY> [label]
//
// e.g. node tests/native/golfers_look.mjs evidence/task-60/4k "display=windowed;window=1920x1080;render=3840x2160" 4k
// Exit 0 when every check passed, 1 otherwise, 3 cannot run.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const lib = (f) => import(pathToFileURL(path.join(root, 'tools/mcp/simgolf/lib', f)).href);
const { Instances } = await lib('instances.js');
const { Symbols } = await lib('symbols.js');
const { UI } = await lib('ui.js');
const { readBmp, encodePng } = await lib('png.js');

const [outDir, display, label = 'run'] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}: ${what}`); if (!ok) fails++; };
const save = path.join(root, 'game', 'Saved Games', 'Showcase Resort.sve');
if (!fs.existsSync(save)) { console.log(`skip: ${save} missing`); process.exit(3); }
fs.mkdirSync(path.join(outDir, 'faces'), { recursive: true });

const instances = new Instances(root);
const inst = await instances.launch({
  mods: '[ui]\nfrontend=original\n',
  env: { SIMGOLF_DISPLAY: display, SIMGOLF_GOLFERS_LOG: '1', SIMGOLF_FACES_DUMP: path.resolve(outDir, 'faces') },
});
const B = inst.bridge;
const coverage = {};
try {
  await instances.waitTitle(inst);
  const symbols = new Symbols(path.join(root, 'data', 'symbols.json'));
  const ui = new UI(inst, symbols);
  await ui.load(save);
  const logLines = () => fs.readFileSync(inst.log, 'utf8').split(/\r?\n/);
  const canvas = /hd: game canvas (\d+)x(\d+)/.exec(logLines().join('\n'));
  const cw = canvas ? +canvas[1] : 1280;
  const win = /window=(\d+)x(\d+)/.exec(display);
  const winW = win ? +win[1] : 1920;
  const k = winW / cw;   // window px per canvas px
  const frames = () => {
    const ls = logLines();
    const at = ls.map((l, i) => (/golfers: frame \d+:/.test(l) ? i : -1)).filter((i) => i >= 0);
    return at.map((i, n) => {
      const end = n + 1 < at.length ? at[n + 1] : ls.length;
      const sl = ls.slice(i, end);
      return {
        tags: sl.filter((l) => /tag slot/.test(l)).map((l) => /slot (-?\d+) "(.*)" at (-?\d+),(-?\d+)/.exec(l)).filter(Boolean).map((m) => ({ slot: +m[1], name: m[2], x: +m[3], y: +m[4] })),
        bubbles: sl.filter((l) => /bubble slot/.test(l)).map((l) => /slot (-?\d+) tone (-?\d+) kind (\d+) at (-?\d+),(-?\d+) "(.*)"/.exec(l)).filter(Boolean).map((m) => ({ slot: +m[1], tone: +m[2], kind: +m[3], x: +m[4], y: +m[5], text: m[6] })),
      };
    });
  };
  const set = async (key, value) => { await B.request('mods_set', { key, value: String(value) }); };
  const paused = async (on) => symbols.write(B, 'paused_in_game', on ? 1 : 0);

  // the settings the card ships as defaults
  const DEF = { 'ui.tags': 'hover', 'ui.bubbles': 'brief', 'ui.tag_style': 'plain', 'ui.tag_scale': '0.7', 'ui.tag_opacity': '0.85', 'ui.faces': 'frosted_mint' };
  const BEFORE = { 'ui.tags': 'always', 'ui.bubbles': 'full', 'ui.tag_style': 'pill', 'ui.tag_scale': '1', 'ui.tag_opacity': '1', 'ui.faces': 'original' };
  const apply = async (o) => { for (const [a, b] of Object.entries({ ...DEF, ...o })) await set(a, b); await sleep(700); };

  await sleep(12000);
  // pause on a frame with a good or bad thought (a big one), golfers in the open, and a golfer to point at
  let cand = null, pausedOk = false;
  for (let attempt = 0; attempt < 80 && !pausedOk; attempt++) {
    const f = frames().pop();
    const big = f && f.bubbles.some((b) => b.tone !== 0 && b.slot < 152) && f.bubbles.length >= (attempt < 25 ? 3 : 2) && f.tags.length >= (attempt < 25 ? 7 : 5);
    if (big) {
      await paused(true);
      await sleep(1600);
      const g = frames().pop();
      if (g && g.bubbles.some((b) => b.tone !== 0)) {
        pausedOk = true;
        const tags = g.tags;
        cand = tags.filter((t) => t.slot < 152 && t.x > 80 && t.x < 1100 && t.y > 130 && t.y < 460 && !tags.some((o) => o !== t && Math.hypot(o.x - t.x, o.y - t.y) < 26));
        break;
      }
      await paused(false);
    }
    await sleep(400);
  }
  check(pausedOk, 'paused on a frame with a good or bad thought');
  const fr = frames().pop();
  console.log(`${label}: frame holds ${fr.tags.length} tags, ${fr.bubbles.length} bubbles (${fr.bubbles.filter((b) => b.tone !== 0).length} big), ${cand ? cand.length : 0} golfers to point at`);

  async function shot(name) {
    const bmp = path.resolve(outDir, name + '.bmp').replaceAll('\\', '/');
    await B.request('hdshot', { path: bmp });
    const raw = fs.readFileSync(bmp);
    if (name === 'base_none') { fs.mkdirSync(path.join(root, 'build', 'shots'), { recursive: true }); fs.writeFileSync(path.join(root, 'build', 'shots', `golfers_backdrop_${label}.bmp`), raw); }
    const im = readBmp(raw);
    fs.rmSync(bmp);
    fs.writeFileSync(path.join(outDir, name + '.png'), encodePng(im));
    return im;
  }
  // share of pixels that differ from the baseline by more than a small threshold
  const diffShare = (a, b) => {
    let d = 0;
    const n = a.width * a.height;
    for (let i = 0; i < n; i++) {
      const j = i * 3;
      if (Math.abs(a.rgb[j] - b.rgb[j]) + Math.abs(a.rgb[j + 1] - b.rgb[j + 1]) + Math.abs(a.rgb[j + 2] - b.rgb[j + 2]) > 18) d++;
    }
    return d / n;
  };
  const energy = {};
  // mean absolute difference per colour channel (0..1): scales with how opaque the glass is
  const diffEnergy = (a, b) => {
    let d = 0;
    const n = a.width * a.height * 3;
    for (let i = 0; i < n; i++) d += Math.abs(a.rgb[i] - b.rgb[i]);
    return d / n / 255;
  };
  const park = async () => { await B.request('wmove', { x: 4, y: 4 }); await sleep(500); };

  // baseline: names and bubbles off
  await park();
  await apply({ 'ui.tags': 'off', 'ui.bubbles': 'off' });
  const base = await shot('base_none');

  const variants = [
    ['after_default', {}, null],
    ['after_hover', {}, 'hover'],
    ['after_show_all', {}, 'key'],
    ['after_pill', { 'ui.tags': 'always', 'ui.tag_style': 'pill' }, null],
    ['after_plain_all', { 'ui.tags': 'always' }, null],
    ['after_icons', { 'ui.bubbles': 'icons' }, null],
    ['after_full', { 'ui.bubbles': 'full' }, null],
    ['before', BEFORE, null],
    ['full_always', { 'ui.tags': 'always', 'ui.bubbles': 'full' }, null],
    ['scale_070', { 'ui.tags': 'always', 'ui.bubbles': 'full', 'ui.tag_style': 'pill', 'ui.tag_scale': '0.7', 'ui.tag_opacity': '1' }, null],
    ['scale_100', { 'ui.tags': 'always', 'ui.bubbles': 'full', 'ui.tag_style': 'pill', 'ui.tag_scale': '1', 'ui.tag_opacity': '1' }, null],
    ['opacity_100', { 'ui.tags': 'always', 'ui.bubbles': 'full', 'ui.tag_style': 'pill', 'ui.tag_scale': '1', 'ui.tag_opacity': '1' }, null],
    ['opacity_040', { 'ui.tags': 'always', 'ui.bubbles': 'full', 'ui.tag_style': 'pill', 'ui.tag_scale': '1', 'ui.tag_opacity': '0.4' }, null],
    ['bubbles_off', { 'ui.tags': 'always', 'ui.bubbles': 'off' }, null],
    ['tags_off', { 'ui.tags': 'off', 'ui.bubbles': 'full' }, null],
  ];
  let keyOn = false;
  for (const [name, o, act] of variants) {
    await apply(o);
    if (act === 'hover' && cand && cand.length) {
      const c = cand[0];
      await B.request('wmove', { x: Math.round(c.x * k), y: Math.round((c.y - 14) * k) });
      await sleep(900);
      console.log(`${label}: pointer on ${c.name} at canvas ${c.x},${c.y}`);
    } else if (act === 'key') {
      await park();
      await B.request('key', { name: 'n' });
      keyOn = true;
      await sleep(900);
    } else {
      await park();
    }
    const im = await shot(name);
    if (keyOn && act !== 'key') { keyOn = false; await B.request('key', { name: 'n' }); await sleep(500); }
    coverage[name] = diffShare(im, base);
    energy[name] = diffEnergy(im, base);
    console.log(`${label}: ${name}: ${(coverage[name] * 100).toFixed(3)}% of the screen differs from the baseline`);
  }
  // the toggle goes back off
  if (keyOn) { await B.request('key', { name: 'n' }); await sleep(500); }

  // the golfer card with the mood face on the portrait (a click on the golfer, as a player does), default settings
  if (cand && cand.length) {
    await apply({});
    const m0 = logLines().length;
    let opened = false;
    for (const c of cand.slice(0, 4)) {
      await B.request('wclick', { x: Math.round(c.x * k), y: Math.round((c.y - 14) * k) });
      await sleep(1500);
      if (logLines().slice(m0).some((l) => /golfers: card of golfer/.test(l))) { opened = true; break; }
      await B.request('key', { name: 'Escape' });
      await sleep(600);
    }
    check(opened, 'a click on a golfer opens the native card');
    if (opened) await shot('after_card');
    await B.request('wmove', { x: 4, y: 4 });
  }

  check(coverage.after_default < coverage.before, `default covers less than before (${(coverage.after_default * 100).toFixed(2)}% vs ${(coverage.before * 100).toFixed(2)}%)`);
  check(coverage.after_hover > coverage.after_default, 'hovering a golfer adds a name');
  check(coverage.after_show_all > coverage.after_default, 'N shows every name');
  check(coverage.bubbles_off < coverage.after_plain_all, 'ui.bubbles=off removes the bubbles');
  check(coverage.tags_off < coverage.full_always, 'ui.tags=off removes the names');
  check(coverage.after_plain_all > coverage.after_default, 'ui.tags=always shows every name');
  check(coverage.after_icons < coverage.after_full, 'ui.bubbles=icons shows faces only');
  check(coverage.scale_070 < coverage.scale_100, `ui.tag_scale: 0.7 covers less than 1 (${(coverage.scale_070 * 100).toFixed(2)}% vs ${(coverage.scale_100 * 100).toFixed(2)}%)`);
  check(energy.opacity_040 < energy.opacity_100, `ui.tag_opacity: 0.4 changes the picture less than 1 (${energy.opacity_040.toFixed(5)} vs ${energy.opacity_100.toFixed(5)})`);
  const faces = fs.readdirSync(path.join(outDir, 'faces')).filter((f) => /^mood_\d+\.bmp$/.test(f));
  check(faces.length >= 11, `golf's own mood sprites were written (${faces.length})`);
  const log = logLines().join('\n');
  check(!/crash|exception|FATAL/i.test(log), 'no crash in golf.log');
  fs.writeFileSync(path.join(outDir, 'coverage.json'), JSON.stringify({ label, display, coverage_percent: Object.fromEntries(Object.entries(coverage).map(([a, b]) => [a, +(b * 100).toFixed(3)])), mean_abs_difference: energy }, null, 2));
} catch (e) {
  console.log(`FAIL ${label}: ${e.stack || e.message}`);
  fails++;
} finally {
  try { await instances.stop(inst.id); } catch { /* gone */ }
}
process.exit(fails ? 1 : 0);

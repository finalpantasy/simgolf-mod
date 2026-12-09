// Trees at the farthest zoom (card task-90), on hidden desktops, muted.
//
//   node tests/native/far_trees.mjs [--evidence]
//
// golf draws the terrain trees (tree tiles, palms, pines) only above zoom 1;
// mods.ini [ui] far_trees=1 (default) draws them at zoom 1 too, 0 is the
// original. The Showcase Resort save at hd=0, frozen at a frame-exact tick with
// the same random seed in both runs:
//   on    [ui] far_trees=1
//   orig  [ui] far_trees=0
// Each run: zoom 1 (shot A), zoom 2 (shot B), zoom 1 again (shot C). Checks:
//   1. at zoom 1 (A and C) the new picture differs from the original in more
//      than 3000 pixels (the trees)
//   2. at zoom 2 both runs are pixel-identical (only zoom 1 changes)
//   3. golf's own state is identical in both runs at every shot: tick, money,
//      golfers, the cell class, flag, variant and growth tables, the random
//      generator.
// --evidence also takes the sharp 1080p and 4K pictures at zoom 1 with the
// switch on and off, and the frame rate of a new Huge course (map scale 10) at
// zoom 1 in 4K, uncapped, trees on and off, into evidence/task-90/.
// Exit 0 pass, 1 fail, 3 cannot run.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { connect } from '../../tools/mcp/simgolf/lib/client.js';
import { Instances } from '../../tools/mcp/simgolf/lib/instances.js';
import { Symbols } from '../../tools/mcp/simgolf/lib/symbols.js';
import { UI } from '../../tools/mcp/simgolf/lib/ui.js';
import { bmpToPng } from '../../tools/mcp/simgolf/lib/png.js';

const root = path.resolve(import.meta.dirname, '..', '..');
const evidence = process.argv.includes('--evidence');
const lines = [];
let failed = 0;
const say = (s) => { console.log(s); lines.push(s); };
const ok = (cond, s) => { say(`${cond ? 'ok  ' : 'FAIL'} ${s}`); if (!cond) failed++; return cond; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const savesrc = path.join(root, 'game', 'Saved Games', 'Showcase Resort.sve');
if (!fs.existsSync(savesrc)) { console.log('cannot run: game/Saved Games/Showcase Resort.sve missing'); process.exit(3); }
fs.mkdirSync(path.join(root, 'build', 'tmp'), { recursive: true });
const save = path.join(root, 'build', 'tmp', 'Far Trees Test.sve');
fs.copyFileSync(savesrc, save);   // every run loads the same bytes
const outDir = path.join(root, 'build', 'shots', 'far-trees');
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const SEED = 0x2545f491;
const ZOOM = '0x4c2844';     // golf's zoom: 1 (whole course), 2, 4 (closest)
const MODS = { on: '[ui]\nfar_trees=1\n', orig: '[ui]\nfar_trees=0\n' };

async function connectR() {
  await sleep(Math.random() * 1500);
  for (let i = 0; ; i++) {
    try { return await connect(); } catch (e) { if (i >= 6) throw e; await sleep(1500); }
  }
}

async function run(name, base) {
  const c = await connectR();
  try {
    const i = (await c.call('launch', { mods: MODS[name], env: { SIMGOLF_DISPLAY: 'hd=0' } })).json.instance;
    const u32 = async (addr) => (await c.call('peek', { instance: i, addr, type: 'u32' })).json.value;
    const sha = async (addr, len) => {
      const r = await c.call('peek', { instance: i, addr, type: 'bytes', len });
      return crypto.createHash('sha1').update(String(r.json?.value ?? r.text)).digest('hex').slice(0, 12);
    };
    const state = async () => ({
      ...(await c.call('get_state', { instance: i, names: ['tick', 'money', 'golfers_on_course'] })).json,
      golfers: await sha('0x5794b8', 152 * 256),
      classes: await sha('0x5722e8', 2500),
      flags: await sha('0x53caf0', 5000),
      variants: await sha('0x56988c', 2500),
      growth: await sha('0x578804', 2500),
      rng: await u32('0x822d9c'),
    });
    const freezeAt = async (tick) => {
      let t = 0;
      for (let k = 0; k < 400 && t !== tick; k++) {
        t = (await c.call('get_state', { instance: i, names: ['tick'] })).json.tick;
        if (t !== tick) await sleep(100);
      }
      if (t !== tick) throw new Error(`${name}: frozen at tick ${t}, not ${tick}`);
      await sleep(300);
    };
    // the zoom is set, then the game runs 30 ticks to the next frame-exact stop
    // (a paused game does not redraw the course)
    let stop = base;
    const shot = async (label, zoom) => {
      await c.call('poke', { instance: i, addr: ZOOM, type: 'u32', value: zoom });
      stop += 30;
      await c.call('pause_at', { instance: i, name: 'tick', value: stop });
      await c.call('resume', { instance: i });
      await freezeAt(stop);
      const f = path.join(outDir, `${name}-${label}.png`);
      await c.call('screenshot', { instance: i, save_as: f, fresh: 3 });
      return { f, zoom: await u32(ZOOM) };
    };
    await c.call('poke', { instance: i, addr: '0x822d9c', type: 'u32', value: SEED });
    await c.call('pause_at', { instance: i, name: 'tick', value: base });
    await c.call('load_game', { instance: i, name: save }, { allowError: true });
    await freezeAt(base);
    await c.call('poke', { instance: i, addr: '0x822d9c', type: 'u32', value: SEED });
    const res = { name, shots: {}, states: {} };
    for (const [label, zoom] of [['A', 1], ['B', 2], ['C', 1]]) {
      res.shots[label] = await shot(`${label}_zoom${zoom}`, zoom);
      res.states[label] = await state();
    }
    await c.call('stop', { instance: i });
    say(`     ${name.padEnd(5)} tick ${res.states.C.tick}, money ${res.states.C.money}`);
    return res;
  } finally { await c.close(); }
}

const hash = (f) => crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex').slice(0, 12);

if (!process.argv.includes('--fps-only')) {
say('--- terrain trees at the farthest zoom, Showcase Resort');
const saveTick = await (async () => {
  const c = await connectR();
  try {
    const g = (await c.call('launch', { mods: MODS.on, env: { SIMGOLF_DISPLAY: 'hd=0' } })).json;
    const r = (await c.call('load_game', { instance: g.instance, name: save })).json;
    await c.call('stop', { instance: g.instance });
    return r.state.date.tick;
  } finally { await c.close(); }
})();
const base = saveTick + 60;
say(`     the save loads at about tick ${saveTick}; both runs freeze at tick ${base}, same seed`);
const [on, orig] = await Promise.all([run('on', base), run('orig', base)]);

ok(on.shots.A.zoom === 1 && orig.shots.A.zoom === 1 && on.shots.B.zoom === 2, 'the view is at zoom 1 for A and C, zoom 2 for B');
ok(hash(on.shots.A.f) !== hash(orig.shots.A.f), `zoom 1: the new picture differs from the original (${hash(on.shots.A.f)} vs ${hash(orig.shots.A.f)})`);
const changed = (a, b) => Number(execFileSync(process.env.PYTHON || 'python', ['-c',
  'import sys; from PIL import Image, ImageChops; '
  + 'd = ImageChops.difference(Image.open(sys.argv[1]).convert("RGB"), Image.open(sys.argv[2]).convert("RGB")).convert("L"); '
  + 'print(sum(d.point(lambda v: 1 if v else 0).histogram()[1:]))',
  a, b], { encoding: 'utf8' }).trim());
for (const k of ['A', 'C']) {
  const n = changed(on.shots[k].f, orig.shots[k].f);
  ok(n > 3000, `zoom 1 (${k}): ${n} pixels differ from the original (the trees; more than 3000 expected)`);
}
ok(hash(on.shots.B.f) === hash(orig.shots.B.f), `zoom 2: new and original pictures are pixel-identical (${hash(on.shots.B.f)})`);
const keys = ['tick', 'money', 'golfers_on_course', 'golfers', 'classes', 'flags', 'variants', 'growth', 'rng'];
for (const k of ['A', 'B', 'C']) {
  const bad = keys.filter((x) => JSON.stringify(on.states[k][x]) !== JSON.stringify(orig.states[k][x]));
  ok(bad.length === 0, `game state at ${k} identical in both runs (tick ${on.states[k].tick}; compared ${keys.join(', ')})${bad.length ? ' DIFFERS: ' + bad.join(', ') : ''}`);
}
}   // not --fps-only

// --evidence: sharp pictures at 1080p and 4K, and the frame rate on a Huge course
const D1080 = 'display=windowed;window=1920x1080;vsync=0;fps=120';
const D4K = 'display=windowed;window=1920x1080;vsync=0;fps=0;render=3840x2160';
async function hdShots(res, display) {
  const out = {};
  for (const name of ['on', 'orig']) {
    const c = await connectR();
    try {
      const i = (await c.call('launch', { mods: MODS[name], env: { SIMGOLF_DISPLAY: display } })).json.instance;
      await c.call('load_game', { instance: i, name: save });
      await c.call('poke', { instance: i, addr: ZOOM, type: 'u32', value: 1 });
      await sleep(3000);   // running: a paused game does not redraw the course
      out[name] = path.join(outDir, `${res}-zoom1-${name}.png`);
      await c.call('screenshot', { instance: i, save_as: out[name], hd: true });
      await c.call('stop', { instance: i });
    } finally { await c.close(); }
  }
  say(`     ${res}: ${path.basename(out.on)}, ${path.basename(out.orig)}`);
}
// presented frames (the render thread) and game frames (the game's own loop,
// where the course and its trees are drawn) per second over the last 10 s of
// the display's frame log
function fpsFromLog(csvPath) {
  const rows = fs.readFileSync(csvPath, 'utf8').trim().split(/\r?\n/);
  const head = rows.shift().split(',');
  const col = (k) => head.indexOf(k);
  const r = rows.map((l) => l.split(',')).filter((x) => x[col('game_frames')] !== '' && x[col('game_frames')] !== undefined)
    .map((x) => ({ t: Number(x[col('t_ms')]), ms: Number(x[col('frame_ms')]), g: Number(x[col('game_frames')]) }));
  const end = r[r.length - 1].t;
  const w = r.filter((x) => x.t >= end - 10000);
  const span = w[w.length - 1].t - w[0].t;
  const ms = w.map((x) => x.ms).sort((x, y) => x - y);
  return { presented: (w.length * 1000) / span, game: ((w[w.length - 1].g - w[0].g) * 1000) / span, p99: ms[Math.floor(ms.length * 0.99)], n: w.length };
}
// straight to the bridge (not through the MCP tools: their screenshot sends the
// picture inline, and a 4K picture of a busy Huge course is too big for that)
async function hugeFps(name) {
  const instances = new Instances(root);
  const csvPath = path.join(outDir, `huge-4k-${name}-fps.csv`);
  const fwd = (p) => p.split(path.sep).join('/');
  let inst;
  try {
    inst = await instances.launch({ env: { SIMGOLF_DISPLAY: `${D4K};fpslog=${fwd(csvPath)}` }, mods: `[map]\nscale=10\n${MODS[name]}` });
    await instances.waitTitle(inst, 120000);
    await new UI(inst, new Symbols(path.join(root, 'data', 'symbols.json'))).newGame('sandbox');
    await sleep(4000);
    await inst.bridge.request('poke', { addr: ZOOM, type: 'u32', value: 1 });
    await sleep(15000);
    const bmp = path.join(outDir, `huge-4k-zoom1-${name}.bmp`);
    await inst.bridge.request('hdshot', { path: fwd(bmp) }, 30000);
    fs.writeFileSync(bmp.replace(/\.bmp$/, '.png'), bmpToPng(fs.readFileSync(bmp)));
    fs.rmSync(bmp, { force: true });
    const perf = await inst.bridge.request('perf');
    const zoom = (await inst.bridge.request('peek', { addr: ZOOM, type: 'u32' })).value;
    const f = fpsFromLog(csvPath);
    say(`     huge ${perf.map_w}x${perf.map_h} at 4K (canvas ${perf.canvas_w}x${perf.canvas_h}), zoom ${zoom}, far_trees ${name === 'on' ? 1 : 0}: presented ${f.presented.toFixed(1)} fps (p99 frame ${f.p99.toFixed(2)} ms), game ${f.game.toFixed(1)} frames/s, last 10 s (${f.n} frames)`);
    return f;
  } finally {
    if (inst) { try { await instances.stop(inst.id); } catch { /* gone */ } }
  }
}
if (evidence) {
  say('--- evidence');
  if (!process.argv.includes('--fps-only')) {
    await hdShots('1080p', D1080);
    await hdShots('4k', D4K);
  }
  const fon = await hugeFps('on');
  const foff = await hugeFps('orig');
  say(`     huge course at 4K, zoom 1: ${fon.presented.toFixed(1)} presented fps with every tree, ${foff.presented.toFixed(1)} original`);
  const rev = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  const dst = path.join(root, 'evidence', 'task-90');
  fs.mkdirSync(dst, { recursive: true });
  // the full-size pictures and frame logs stay in build/shots/far-trees; the
  // evidence gets the zoom 1 and 2 frames and before (left) / after (right) sheets
  for (const f of ['on-A_zoom1.png', 'orig-A_zoom1.png', 'on-B_zoom2.png']) {
    if (fs.existsSync(path.join(outDir, f))) fs.copyFileSync(path.join(outDir, f), path.join(dst, f));
  }
  const sheet = (res, box, w) => {
    const a = path.join(outDir, `${res}-zoom1-orig.png`), b = path.join(outDir, `${res}-zoom1-on.png`);
    if (!fs.existsSync(a) || !fs.existsSync(b)) return;
    execFileSync(process.env.PYTHON || 'python', ['-c',
      'import sys; from PIL import Image; b = tuple(map(int, sys.argv[4].split(","))); w = int(sys.argv[5]); '
      + 'A, B = [Image.open(p).convert("RGB").crop(b) for p in sys.argv[1:3]]; h = A.height * w // A.width; '
      + 'A, B = A.resize((w, h), Image.LANCZOS), B.resize((w, h), Image.LANCZOS); '
      + 's = Image.new("RGB", (2 * w + 16, h), "white"); s.paste(A, (0, 0)); s.paste(B, (w + 16, 0)); s.save(sys.argv[3], optimize=True)',
      a, b, path.join(dst, `sheet-${res}-before-after.png`), box.join(','), String(w)]);
  };
  sheet('1080p', [320, 100, 1600, 880], 960);
  sheet('4k', [1300, 700, 2500, 1400], 1200);
  sheet('huge-4k', [0, 0, 3840, 2160], 960);
  fs.writeFileSync(path.join(dst, `far-trees-${rev}.txt`), lines.join('\n') + `\n${failed ? 'FAIL' : 'PASS'}\n`);
  say(`evidence: ${dst}`);
}
say(failed ? `FAIL: ${failed} check(s)` : 'PASS');
process.exit(failed ? 1 : 0);

// Realistic water (task-78) on hidden desktops, muted, the showcase course:
// 1. Display rate: at a 120 fps cap the water moves every presented frame (its clock is the
//    picture's, not golf's 11 frames a second): per second of the log, the number of presented
//    frames and of distinct water times, and the largest step between two frames.
// 2. Cost: the water pass's own GPU time (Direct3D timestamp queries around it) at 3840x2160 and
//    1920x1080, from the game's log; under 1 ms at 4K passes.
// 3. A/B of the game state: the same save, seed and frame-exact start, 2400 game frames in turbo
//    with display.water=hd, with display.water=original, and the original once more (run-to-run
//    noise): money, tick, ratings, checksums of the golfer records (balls included), particles,
//    shot traces and the random generator must be identical. The water pass must really have run
//    in the first (its log) and not in the others.
//
//   node tests/native/water_test.mjs [--only=123] [--evidence]
// --evidence writes the report to evidence/task-78/water-test-<rev>.txt.
// Exit 0 pass, 1 fail, 3 cannot run.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { connect } from '../../tools/mcp/simgolf/lib/client.js';
import { advanceTicks } from './advance_ticks.mjs';

async function connectR() {
  await new Promise((r) => setTimeout(r, Math.random() * 1500));
  for (let i = 0; ; i++) {
    try { return await connect(); } catch (e) { if (i >= 6) throw e; await new Promise((r) => setTimeout(r, 1500)); }
  }
}

const root = path.resolve(import.meta.dirname, '..', '..');
const evidence = process.argv.includes('--evidence');
const rev = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const FRAMES = Number(process.env.WATER_AB_FRAMES || 2400);
const lines = [];
let failed = 0;
const say = (s) => { console.log(s); lines.push(s); };
const ok = (cond, s) => { say(`${cond ? 'ok  ' : 'FAIL'} ${s}`); if (!cond) failed++; return cond; };
const fwd = (p) => p.replaceAll('\\', '/');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const savesrc = path.join(root, 'game', 'Saved Games', 'Showcase Resort.sve');
if (!fs.existsSync(savesrc)) { console.log('cannot run: game/Saved Games/Showcase Resort.sve missing'); process.exit(3); }
fs.mkdirSync(path.join(root, 'build', 'tmp'), { recursive: true });
fs.mkdirSync(path.join(root, 'build', 'logs'), { recursive: true });
const save = path.join(root, 'build', 'tmp', 'Water Test.sve');
fs.copyFileSync(savesrc, save);

const HD = '[display]\nwater=hd\n';
const ORIGINAL = '[display]\nwater=original\n';
const display = (size, fps) => `display=windowed;window=1920x1080;vsync=0;fps=${fps};render=${size}`;

// ------------------------------------------------------------------ 1 and 2: display rate and cost

async function rateAndCost(size) {
  const c = await connectR();
  const flog = path.join(root, 'build', 'logs', `water-frames-${size}.csv`);
  fs.rmSync(flog, { force: true });
  try {
    const g = (await c.call('launch', { mods: HD, env: { SIMGOLF_DISPLAY: display(size, 120), SIMGOLF_WATER_FRAMELOG: fwd(flog) } })).json;
    const i = g.instance;
    await c.call('load_game', { instance: i, name: save }, { allowError: true });
    await c.call('set_state', { instance: i, name: 'camera_tile_x', value: 26 });
    await c.call('set_state', { instance: i, name: 'camera_tile_y', value: 11 });
    await sleep(14000);
    const log = (await c.call('logs', { instance: i, lines: 2000, grep: 'water: gpu avg|hd: [0-9.]+ fps' })).text || '';
    await c.call('stop', { instance: 'all' });
    const gpu = [...log.matchAll(/water: gpu avg ([0-9.]+) ms max ([0-9.]+) ms, cpu avg ([0-9.]+) ms/g)].map((m) => m.slice(1, 4).map(Number));
    const fps = [...log.matchAll(/hd: ([0-9.]+) fps, frame ms avg ([0-9.]+).*?p99 ([0-9.]+)/g)].map((m) => m.slice(1, 4).map(Number));
    const rows = fs.existsSync(flog) ? fs.readFileSync(flog, 'utf8').trim().split('\n').slice(1).map((l) => l.split(',').map(Number)) : [];
    return { size, gpu, fps, rows };
  } finally { await c.close(); }
}

async function rate() {
  say('--- 1 and 2. display rate (120 fps cap) and the water pass\'s GPU cost');
  for (const size of ['1920x1080', '3840x2160']) {
    const r = await rateAndCost(size);
    // skip the first 2 s (loading, first textures), then per-second counts
    const rows = r.rows.filter((x) => x[0] - (r.rows[0] || [0])[0] > 2000);
    let maxStep = 0, distinct = 0, frames = rows.length, stalls = 0;
    for (let k = 1; k < rows.length; k++) {
      const dt = rows[k][1] - rows[k - 1][1], real = (rows[k][0] - rows[k - 1][0]) / 1000;
      if (dt > 0) distinct++;
      if (dt > maxStep) maxStep = dt;
      if (Math.abs(dt - real) > 0.002) stalls++;
    }
    const secs = rows.length > 1 ? (rows[rows.length - 1][0] - rows[0][0]) / 1000 : 0;
    const steady = r.gpu.slice(1);   // the first window includes the shader compile and first uploads
    const gavg = steady.length ? steady.reduce((s, x) => s + x[0], 0) / steady.length : NaN;
    const gmax = steady.length ? Math.max(...steady.map((x) => x[1])) : NaN;
    const cavg = steady.length ? steady.reduce((s, x) => s + x[2], 0) / steady.length : NaN;
    const favg = r.fps.length > 1 ? r.fps.slice(1).reduce((s, x) => s + x[0], 0) / (r.fps.length - 1) : NaN;
    say(`     ${size}: ${frames} presented frames in ${secs.toFixed(1)} s (${(frames / Math.max(secs, 0.001)).toFixed(1)} fps), ${distinct} with a new water time; ` +
        `largest water step ${(maxStep * 1000).toFixed(1)} ms; water GPU avg ${gavg.toFixed(3)} ms, worst window max ${gmax.toFixed(3)} ms; CPU avg ${cavg.toFixed(3)} ms; presenter ${favg.toFixed(1)} fps`);
    ok(frames > 100 && distinct >= frames - 2, `${size}: the water moves on every presented frame (${distinct} of ${frames}), not with golf's frames`);
    ok(stalls <= frames * 0.01, `${size}: the water's clock follows the picture's (${stalls} frames off by more than 2 ms)`);
    if (size === '3840x2160') ok(gavg < 1.0, `4K: the water pass costs ${gavg.toFixed(3)} ms of GPU per frame on average (budget 1 ms)`);
    if (evidence) fs.copyFileSync(path.join(root, 'build', 'logs', `water-frames-${size}.csv`), path.join(root, 'evidence', 'task-78', `water-frames-${size}-${rev}.csv`));
  }
}

// ------------------------------------------------------------------ 3. A/B of the game state

const SEED = 0x2545f491;
async function abRun(name, mods, pauseTick) {
  const c = await connectR();
  try {
    const g = (await c.call('launch', { mods, env: { SIMGOLF_DISPLAY: display('1920x1080', 120) } })).json;
    const i = g.instance;
    await c.call('poke', { instance: i, addr: '0x822d9c', type: 'u32', value: SEED });
    await c.call('pause_at', { instance: i, name: 'tick', value: pauseTick });
    await c.call('load_game', { instance: i, name: save }, { allowError: true });
    let t0 = 0;
    for (let k = 0; k < 300 && t0 !== pauseTick; k++) {
      t0 = (await c.call('get_state', { instance: i, names: ['tick'] })).json.tick;
      if (t0 !== pauseTick) await sleep(100);
    }
    if (t0 !== pauseTick) throw new Error(`${name}: frozen at tick ${t0}, not ${pauseTick}`);
    await c.call('pause', { instance: i });
    await c.call('poke', { instance: i, addr: '0x822d9c', type: 'u32', value: SEED });
    await c.call('set_state', { instance: i, name: 'paused_in_game', value: 0 });
    await c.call('speed', { instance: i, turbo: true });
    await advanceTicks(c, i, pauseTick, FRAMES);
    const st = (await c.call('get_state', { instance: i, names: ['tick', 'money', 'golfers_on_course', 'fun_rating', 'skill_rating', 'stars'] })).json;
    const sha = async (addr, len) => {
      const r = await c.call('peek', { instance: i, addr, type: 'bytes', len });
      return crypto.createHash('sha1').update(String(r.json?.value ?? r.text)).digest('hex').slice(0, 12);
    };
    const rec = {
      name, ...st,
      golfers: await sha('0x5794b8', 152 * 256),
      particles: await sha('0x5736b0', 0x2404),
      traces: await sha('0x59fc60', 0x3880),
      rng: (await c.call('peek', { instance: i, addr: '0x822d9c', type: 'u32' })).json.value,
    };
    const wl = (await c.call('logs', { instance: i, lines: 2000, grep: 'water: drawing' })).text || '';
    rec.water_drawn = /water: drawing/.test(wl);
    await c.call('stop', { instance: 'all' });
    say(`     ${name.padEnd(9)} tick ${t0} -> ${st.tick}, money ${st.money}, golfers ${st.golfers_on_course}, fun ${st.fun_rating}, skill ${st.skill_rating}; records ${rec.golfers}, particles ${rec.particles}, traces ${rec.traces}, rng ${rec.rng}; water pass ${rec.water_drawn ? 'ran' : 'off'}`);
    return rec;
  } finally { await c.close(); }
}

async function saveTick() {
  const c = await connectR();
  try {
    const g = (await c.call('launch', { mods: ORIGINAL, env: { SIMGOLF_DISPLAY: display('1920x1080', 60) } })).json;
    const r = (await c.call('load_game', { instance: g.instance, name: save })).json;
    await c.call('stop', { instance: 'all' });
    return r.state.date.tick;
  } finally { await c.close(); }
}

async function ab() {
  say(`--- 3. game state A/B, ${FRAMES} game frames in turbo (water hd / water original / original again)`);
  const t = await saveTick();
  const pauseTick = t + 60;
  say(`     the save loads at about tick ${t}; every run freezes at tick ${pauseTick}, same seed`);
  const [on, off, off2] = await Promise.all([abRun('water_hd', HD, pauseTick), abRun('original', ORIGINAL, pauseTick), abRun('original2', ORIGINAL, pauseTick)]);
  const keys = ['tick', 'money', 'golfers_on_course', 'fun_rating', 'skill_rating', 'stars', 'golfers', 'particles', 'traces', 'rng'];
  const same = (x, y) => keys.every((k) => JSON.stringify(x[k]) === JSON.stringify(y[k]));
  ok(same(off, off2), 'the original twice: identical (no run-to-run noise in what is compared)');
  ok(same(on, off), `water hd vs water original: game state identical after ${FRAMES} game frames`);
  ok(on.water_drawn && !off.water_drawn, `the water pass ran in the first (${on.water_drawn}) and not in the second (${off.water_drawn})`);
  ok(on.tick - pauseTick >= FRAMES - 5, `the run covered ${on.tick - pauseTick} game frames`);
}

say(`task-78 realistic water test, git ${rev}, ${new Date().toISOString()}`);
if (evidence) fs.mkdirSync(path.join(root, 'evidence', 'task-78'), { recursive: true });
try {
  const only = (process.argv.find((a) => a.startsWith('--only=')) || '--only=123').slice(7);
  if (only.includes('1') || only.includes('2')) await rate();
  if (only.includes('3')) await ab();
} catch (e) {
  say(`FAIL error: ${e.stack || e}`);
  failed++;
}
say(failed ? `FAIL (${failed})` : 'PASS');
fs.writeFileSync(path.join(root, 'build', 'logs', 'water-result.txt'), lines.join('\n') + '\n');
if (evidence) fs.writeFileSync(path.join(root, 'evidence', 'task-78', `water-test-${rev}.txt`), lines.join('\n') + '\n');
process.exit(failed ? 1 : 0);

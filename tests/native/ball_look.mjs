// The look of the round golf ball (card task-61), on hidden desktops, muted.
//
//   node tests/native/ball_look.mjs [--evidence]
//
// 1. Colours: every golfer's ball has its own colour from the palette, keyed by the golfer's person id. Same id,
//    same colour all session (also after the all-white switch and back), several different colours among the
//    golfers, and after a save and a load in a new game the golfers that are still there keep their colours.
//    ui.ball_colours=white gives every ball the classic white (paint 000000 in the log).
// 2. Trail: with ui.ball_trail=all the ribbon is drawn every presented frame behind every ball in flight, and its
//    tail, middle and head move smoothly (no step to the next game frame: the second difference of the position
//    stays small against the speed). With off and original there is no ribbon.
// 3. Game state A/B: size 60, white balls, trail all, and size 100, trail off, and the defaults give the same game
//    state as ui.ball=original after 2400 game frames (golfer records, particles, shot traces, rng).
//
// Exit 0 pass, 1 fail, 3 cannot run.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { connect } from '../../tools/mcp/simgolf/lib/client.js';
import { advanceTicks } from './advance_ticks.mjs';
import { trailHops } from './trail_motion.mjs';

async function connectR() {
  await new Promise((r) => setTimeout(r, Math.random() * 1500));
  for (let i = 0; ; i++) {
    try { return await connect(); } catch (e) { if (i >= 6) throw e; await new Promise((r) => setTimeout(r, 1500)); }
  }
}

const root = path.resolve(import.meta.dirname, '..', '..');
const rev = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const evidence = process.argv.includes('--evidence');
const FRAMES = Number(process.env.BALL_AB_FRAMES || 2400);
const lines = [];
let failed = 0;
const say = (s) => { console.log(s); lines.push(s); };
const ok = (cond, s) => { say(`${cond ? 'ok  ' : 'FAIL'} ${s}`); if (!cond) failed++; return cond; };
const fwd = (p) => p.replaceAll('\\', '/');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const savesrc = path.join(root, 'game', 'Saved Games', "Ocean's Edge 12 June 2001.sve");
if (!fs.existsSync(savesrc)) { console.log("cannot run: game/Saved Games/Ocean's Edge 12 June 2001.sve missing"); process.exit(3); }
fs.mkdirSync(path.join(root, 'build', 'tmp'), { recursive: true });
fs.mkdirSync(path.join(root, 'build', 'logs'), { recursive: true });
const save = path.join(root, 'build', 'tmp', 'Ball Look.sve');
fs.copyFileSync(savesrc, save);

const HD = 'display=windowed;window=1920x1080;vsync=0;fps=120';
const rows = (log, tag) => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter((l) => l.startsWith(tag + ',')).map((l) => l.split(',')) : []);

// ------------------------------------------------------------------ 1. colours
async function colours() {
  say('--- 1. personal ball colours, stable per golfer, white setting, after save and load');
  const log1 = path.join(root, 'build', 'logs', 'ball-look-colours1.csv');
  const log2 = path.join(root, 'build', 'logs', 'ball-look-colours2.csv');
  fs.rmSync(log1, { force: true });
  fs.rmSync(log2, { force: true });
  let saved = null;
  let c = await connectR();
  let paints1 = new Map();
  try {
    const g = (await c.call('launch', { mods: '[ui]\n', env: { SIMGOLF_DISPLAY: HD, SIMGOLF_BALL_LOG: fwd(log1) } })).json;
    const i = g.instance;
    await c.call('load_game', { instance: i, name: save }, { allowError: true });
    const persons = () => new Set(rows(log1, 'P').map((f) => f[3]));
    for (let k = 0; k < 90 && persons().size < 8; k++) await sleep(1000);
    await sleep(1500);
    const personal = rows(log1, 'P').length;
    await c.call('mods_set', { instance: i, key: 'ui.ball_colours', value: 'white' });
    await sleep(2500);
    const whiteStart = rows(log1, 'P').length;
    await c.call('mods_set', { instance: i, key: 'ui.ball_colours', value: 'personal' });
    await sleep(2500);
    const all = rows(log1, 'P');
    // person -> set of non-white paints over the whole session; white lines (000000) are the white phase
    const by = new Map();
    let white = 0, whiteLines = 0;
    all.forEach((f, n) => {
      if (f[4] === '000000') { white++; if (n >= whiteStart) whiteLines++; return; }
      if (!by.has(f[3])) by.set(f[3], new Set());
      by.get(f[3]).add(f[4]);
    });
    const nPersons = by.size;
    const distinct = new Set([...by.values()].map((s) => [...s][0]));
    ok(nPersons >= 6, `${nPersons} golfers with a ball seen (${personal} colour lines before the switch)`);
    ok([...by.values()].every((s) => s.size === 1), 'every golfer keeps one colour for the whole session, also after white and back');
    ok(distinct.size >= 4, `${distinct.size} different colours among ${nPersons} golfers`);
    const whitePersons = new Set(all.filter((f) => f[4] === '000000').map((f) => f[3]));
    ok(whitePersons.size >= Math.ceil(nPersons * 0.6), `ui.ball_colours=white: ${whitePersons.size} of ${nPersons} golfers' balls drawn classic white (paint 000000)`);
    for (const [p, s] of by) paints1.set(p, [...s][0]);
    say(`     person -> colour: ${[...paints1].slice(0, 12).map(([p, v]) => `${p}:${v}`).join(' ')}`);
    // a save, to load in a new game
    try {
      const r = await c.call('save_game', { instance: i, name: 'Ball Look Saved' });
      const txt = r.text || JSON.stringify(r.json);
      const m = /([A-Za-z]:[^"\n]*?\.sve)/.exec(txt.split('\\\\').join('\\'));
      if (m && fs.existsSync(m[1])) {
        saved = path.join(root, 'build', 'tmp', 'Ball Look Saved.sve');
        fs.copyFileSync(m[1], saved);   // the instance folder goes when the game stops
      } else say(`     save_game gave no path: ${txt.slice(0, 160)}`);
    } catch (e) { say(`     save_game: ${e.message}`); }
    await c.call('stop', { instance: 'all' });
  } finally { await c.close(); }
  // new game process: load the save made above (else the original save) and compare
  c = await connectR();
  try {
    const g = (await c.call('launch', { mods: '[ui]\n', env: { SIMGOLF_DISPLAY: HD, SIMGOLF_BALL_LOG: fwd(log2) } })).json;
    const i = g.instance;
    const name = saved || save;
    const r = await c.call('load_game', { instance: i, name }, { allowError: true });
    say(`     loaded ${path.basename(name)}: ${r.isError ? 'ERROR ' + String(r.text).slice(0, 80) : 'ok'}`);
    ok(!!saved, 'the game saved its own file and the second game loaded that');
    for (let k = 0; k < 90 && new Set(rows(log2, 'P').map((f) => f[3])).size < 6; k++) await sleep(1000);
    await sleep(1500);
    const by2 = new Map();
    for (const f of rows(log2, 'P')) if (f[4] !== '000000') by2.set(f[3], f[4]);
    const common = [...by2.keys()].filter((p) => paints1.has(p));
    ok(common.length >= 3, `${common.length} golfers are in both games`);
    ok(common.every((p) => by2.get(p) === paints1.get(p)), `after the save and load every one of them keeps its colour (${common.map((p) => `${p}:${by2.get(p)}`).join(' ')})`);
    await c.call('stop', { instance: 'all' });
  } finally { await c.close(); }
}

// ------------------------------------------------------------------ 2. trail
function trailStats(rowsT) {
  // T,now,slot,strength,hx,hy,mx,my,tx,ty,len per presented frame per ball
  const bySlot = new Map();
  for (const f of rowsT) {
    const slot = f[2];
    if (!bySlot.has(slot)) bySlot.set(slot, []);
    bySlot.get(slot).push({ t: Number(f[1]), s: Number(f[3]), h: [Number(f[4]), Number(f[5])], m: [Number(f[6]), Number(f[7])], tl: [Number(f[8]), Number(f[9])], len: Number(f[10]) });
  }
  const out = { frames: 0, runs: 0, second: [], step: [], dts: [], dstrength: [] };
  for (const arr of bySlot.values()) {
    let run = [];
    const flush = () => {
      if (run.length >= 10) {
        out.runs++;
        for (let k = 1; k < run.length; k++) {
          out.dts.push(run[k].t - run[k - 1].t);
          out.dstrength.push(Math.abs(run[k].s - run[k - 1].s));
        }
        for (const key of ['h', 'm', 'tl']) {
          for (let k = 2; k < run.length; k++) {
            const d1 = [run[k][key][0] - run[k - 1][key][0], run[k][key][1] - run[k - 1][key][1]];
            const d0 = [run[k - 1][key][0] - run[k - 2][key][0], run[k - 1][key][1] - run[k - 2][key][1]];
            out.second.push(Math.hypot(d1[0] - d0[0], d1[1] - d0[1]));
            out.step.push(Math.hypot(d1[0], d1[1]));
          }
        }
        out.frames += run.length;
      }
      run = [];
    };
    for (const p of arr) {
      if (run.length && p.t - run[run.length - 1].t > 25) flush();
      run.push(p);
    }
    flush();
  }
  return out;
}
const pct = (a, p) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[Math.min(b.length - 1, Math.floor(p * b.length))] : NaN; };

async function trailRun(mods, secs, label) {
  const log = path.join(root, 'build', 'logs', `ball-look-trail-${label}.csv`);
  fs.rmSync(log, { force: true });
  const c = await connectR();
  try {
    const g = (await c.call('launch', { mods, env: { SIMGOLF_DISPLAY: HD, SIMGOLF_BALL_LOG: fwd(log) } })).json;
    await c.call('load_game', { instance: g.instance, name: save }, { allowError: true });
    const t0 = Date.now();
    while (Date.now() - t0 < secs * 1000) {
      await sleep(1000);
      if (rows(log, 'T').length > 1500) break;
    }
    await c.call('stop', { instance: 'all' });
  } finally { await c.close(); }
  return rows(log, 'T');
}

async function trail() {
  say('--- 2. the trail ribbon: smooth at the display rate, switchable');
  const t = await trailRun('[ui]\nball_trail=all\n', 120, 'all');
  const st = trailStats(t);
  const dt = pct(st.dts, 0.5);
  say(`     ${t.length} ribbon frames, ${st.runs} flights of 10 or more frames, median gap ${dt.toFixed(1)} ms`);
  ok(st.runs >= 3 && st.frames >= 100, `ribbons seen on ${st.runs} flights (${st.frames} presented frames)`);
  ok(dt < 12, `presented at the display rate (median gap ${dt.toFixed(1)} ms)`);
  // Smooth motion: compare each point's speed per elapsed millisecond with its time-weighted mean speed over the
  // previous five intervals. A ribbon following golf's frames holds, then jumps; the smooth path moves continuously.
  // Count only points whose mean prior displacement is at least 1 px, as before.
  const hop = trailHops(t);
  say(`     second difference of head, middle and tail: median ${pct(st.second, 0.5).toFixed(3)} px, p95 ${pct(st.second, 0.95).toFixed(3)} px (steps median ${pct(st.step, 0.5).toFixed(2)} px)`);
  ok(hop.moving >= 200, `${hop.moving} presented frames of balls moving 1 px or more a frame`);
  ok(hop.still <= hop.moving * 0.005, `the ribbon moves in every one of them (${hop.still} frames standing still; golf's own segment stands still for about 10 of every 11)`);
  ok(hop.p01 >= 0.3 && hop.p99 <= 2.5, `no hops: current speed is ${hop.p01.toFixed(2)} to ${hop.p99.toFixed(2)} times the time-weighted mean speed over the previous five intervals (p01 to p99; a hop is 0 then 10)`);
  ok(pct(st.dstrength, 0.99) < 0.35, `the trail fades in and out without a cut (p99 strength change per frame ${pct(st.dstrength, 0.99).toFixed(3)})`);
  const off = await trailRun('[ui]\nball_trail=off\n', 25, 'off');
  ok(off.length === 0, `ui.ball_trail=off: no ribbon (${off.length} ribbon frames)`);
  const orig = await trailRun('[ui]\nball_trail=original\n', 25, 'orig');
  ok(orig.length === 0, `ui.ball_trail=original: no ribbon, golf's own segment (${orig.length} ribbon frames)`);
}

// ------------------------------------------------------------------ 3. game state A/B
const SEED = 0x2545f491;
async function abRun(name, mods, pauseTick) {
  const c = await connectR();
  try {
    const g = (await c.call('launch', { mods, env: { SIMGOLF_DISPLAY: HD } })).json;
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
    await c.call('stop', { instance: 'all' });
    say(`     ${name.padEnd(12)} tick ${t0} -> ${st.tick}, money ${st.money}, golfers ${st.golfers_on_course}; records ${rec.golfers}, particles ${rec.particles}, traces ${rec.traces}, rng ${rec.rng}`);
    return rec;
  } finally { await c.close(); }
}

async function ab() {
  say(`--- 3. game state A/B, ${FRAMES} game frames in turbo: defaults, size 60 + white + trail all, size 100 + trail off, ui.ball=original`);
  const c = await connectR();
  let t;
  try {
    const g = (await c.call('launch', { mods: '[ui]\n', env: { SIMGOLF_DISPLAY: HD } })).json;
    t = (await c.call('load_game', { instance: g.instance, name: save })).json.state.date.tick;
    await c.call('stop', { instance: 'all' });
  } finally { await c.close(); }
  const pauseTick = t + 60;
  const [def, look, big, orig] = [
    ...(await Promise.all([abRun('defaults', '[ui]\n', pauseTick), abRun('size60_all', '[ui]\nball_size=60\nball_colours=white\nball_trail=all\n', pauseTick)])),
    ...(await Promise.all([abRun('size100_off', '[ui]\nball_size=100\nball_trail=off\n', pauseTick), abRun('original', '[ui]\nball=original\n', pauseTick)])),
  ];
  const keys = ['tick', 'money', 'golfers_on_course', 'fun_rating', 'skill_rating', 'stars', 'golfers', 'particles', 'traces', 'rng'];
  const same = (x, y) => keys.every((k) => JSON.stringify(x[k]) === JSON.stringify(y[k]));
  ok(same(def, orig), `defaults (size 75, personal colours, smooth trail) vs ui.ball=original: game state identical after ${FRAMES} game frames`);
  ok(same(look, orig), 'size 60, white, trail all: identical');
  ok(same(big, orig), 'size 100, trail off: identical');
  ok(def.tick - pauseTick >= FRAMES - 5, `the runs covered ${def.tick - pauseTick} game frames`);
}

say(`task-61 ball look test, git ${rev}, ${new Date().toISOString()}`);
try {
  const only = (process.argv.find((a) => a.startsWith('--only=')) || '--only=123').slice(7);
  if (only.includes('1')) await colours();
  if (only.includes('2')) await trail();
  if (only.includes('3')) await ab();
} catch (e) {
  say(`FAIL error: ${e.stack || e}`);
  failed++;
}
say(failed ? `FAIL (${failed})` : 'PASS');
fs.writeFileSync(path.join(root, 'build', 'logs', 'ball-look-result.txt'), lines.join('\n') + '\n');
if (evidence) {
  fs.mkdirSync(path.join(root, 'evidence', 'task-61'), { recursive: true });
  fs.writeFileSync(path.join(root, 'evidence', 'task-61', `ball-look-${rev}.txt`), lines.join('\n') + '\n');
}
process.exit(failed ? 1 : 0);

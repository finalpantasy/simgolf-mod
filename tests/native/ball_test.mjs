// The round HD golf ball (cards task-41 and task-43a), on hidden desktops, muted.
//
//   node tests/native/ball_test.mjs [--evidence]
//
// 1. Frame-step log. A live game at the HD presenter (1920x1080 window, 120 fps
//    cap) with the ball log on (SIMGOLF_BALL_LOG): one "G" line per ball and
//    game frame (golf's own position), one "D" line per ball and presented
//    frame (where the round ball is drawn, and the path's position in golf's
//    own units). Checks: the presenter runs at the display rate; between two
//    game frames a moving ball is drawn at many distinct positions, each
//    coordinate inside the two golf positions and never going back; the path
//    passes through every golf position at the time golf had it (the same
//    timing, a constant lag of about one game frame); a ball that came to rest
//    is drawn exactly at golf's final position (same landing tile); no jumps.
// 2. A/B of the game state: the same save, seed and frame-exact start, 2400
//    game frames in turbo, with the round ball on, with ui.ball=original, and
//    the original once more (run-to-run noise): money, tick, ratings and
//    checksums of the golfer records (ball positions included), the particles,
//    the shot traces and the random generator must be identical.
// 3. The switch: at the same frame the back buffer of ui.ball=original equals
//    the one with the mod off (ui_ball=0); with the round ball on, golf's own
//    ball sprite is gone from the picture (and present in the original).
//
// --evidence copies the report to evidence/task-41-ball-<rev>.txt.
// Exit 0 pass, 1 fail, 3 cannot run.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { connect } from '../../tools/mcp/simgolf/lib/client.js';
import { advanceTicks } from './advance_ticks.mjs';
import { BridgeClient } from '../../tools/mcp/simgolf/lib/bridge.js';

// Several MCP servers start at once in the parallel runs; each sweeps the folders of servers that
// exited, and a game still closing can hold one: try again a moment later.
async function connectR() {
  await new Promise((r) => setTimeout(r, Math.random() * 1500));
  for (let i = 0; ; i++) {
    try { return await connect(); } catch (e) { if (i >= 6) throw e; await new Promise((r) => setTimeout(r, 1500)); }
  }
}

const root = path.resolve(import.meta.dirname, '..', '..');
const evidence = process.argv.includes('--evidence');
const rev = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const FRAMES = Number(process.env.BALL_AB_FRAMES || 2400);
const lines = [];
let failed = 0;
const say = (s) => { console.log(s); lines.push(s); };
const ok = (cond, s) => { say(`${cond ? 'ok  ' : 'FAIL'} ${s}`); if (!cond) failed++; return cond; };
const fwd = (p) => p.replaceAll('\\', '/');

const savesrc = path.join(root, 'game', 'Saved Games', "Ocean's Edge 12 June 2001.sve");
if (!fs.existsSync(savesrc)) { console.log('cannot run: game/Saved Games/Ocean\'s Edge 12 June 2001.sve missing'); process.exit(3); }
fs.mkdirSync(path.join(root, 'build', 'tmp'), { recursive: true });
fs.mkdirSync(path.join(root, 'build', 'logs'), { recursive: true });
const save = path.join(root, 'build', 'tmp', 'Ball Test.sve');
fs.copyFileSync(savesrc, save);   // every run loads the same bytes

const HD = 'display=windowed;window=1920x1080;vsync=0;fps=120';
const ON = '[ui]\n';                      // the built-in mod ui_ball sets round
const ON_TRAIL_ORIGINAL = '[ui]\nball_trail=original\n';   // golf's own trail segment stays, so only the ball changes (task-61)
const ORIGINAL = '[ui]\nball=original\n';
const MOD_OFF = '[mods]\nui_ball=0\n';

async function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

// ------------------------------------------------------------------ 1. frame-step log

function parseLog(file) {
  const G = new Map(), D = new Map(), C = [];
  for (const l of fs.readFileSync(file, 'utf8').split('\n')) {
    const f = l.split(',');
    if (f[0] === 'G') {
      const s = Number(f[3]);
      if (!G.has(s)) G.set(s, []);
      G.get(s).push({ frame: Number(f[1]), traw: Number(f[2]), t: Number(f[13]), kind: Number(f[4]), w: [Number(f[5]), Number(f[6]), Number(f[7])], gx: Number(f[8]), gy: Number(f[9]), lift: Number(f[10]), occ: Number(f[11]) });
    } else if (f[0] === 'C') {
      C.push({ now: Number(f[2]), dx: Number(f[3]), dy: Number(f[4]) });
    } else if (f[0] === 'D' && f.length >= 12) {
      const s = Number(f[3]);
      if (!D.has(s)) D.set(s, []);
      D.get(s).push({ now: Number(f[1]), td: Number(f[2]), m: Number(f[4]), gx: Number(f[5]), gy: Number(f[6]), lift: Number(f[7]), w: [Number(f[8]), Number(f[9]), Number(f[10])] });
    }
  }
  return { G, D, C };
}

async function frameStep() {
  say('--- 1. frame-step log (live game, 1920x1080 window, 120 fps cap)');
  const log = path.join(root, 'build', 'logs', 'ball-framestep.csv');
  fs.rmSync(log, { force: true });
  const c = await connectR();
  try {
    const g = (await c.call('launch', { mods: ON, env: { SIMGOLF_DISPLAY: HD, SIMGOLF_BALL_LOG: fwd(log) } })).json;
    const bridge = await new BridgeClient(g.port).connect();
    await c.call('load_game', { instance: g.instance, name: save }, { allowError: true });
    const t0 = Date.now();
    // about 400 game frames at the normal pace; the camera pans out and back (W/A/S/D) while balls fly
    const pans = [[6000, 'd', 700], [8000, 'a', 700], [14000, 's', 600], [16000, 'w', 600], [22000, 'd', 700], [24000, 'a', 700]];
    while (Date.now() - t0 < 36000) {
      const p = pans.find((q) => Date.now() - t0 >= q[0] && !q[3]);
      if (p) { p[3] = true; await bridge.request('keydown', { name: p[1] }); await sleep(p[2]); await bridge.request('keyup', { name: p[1] }); }
      await sleep(200);
    }
    await c.call('pause', { instance: g.instance });   // the last game frame stays: every ball must end on it
    await sleep(1500);
    bridge.close();
    await c.call('stop', { instance: 'all' });
  } finally { await c.close(); }
  const { G, D, C } = parseLog(log);
  const shifts = C.filter((r) => Math.abs(r.dx) + Math.abs(r.dy) > 0.01).map((r) => r.now);
  const allD = [...D.values()].flat();
  const nowS = [...new Set(allD.map((r) => r.now))].sort((a, b) => a - b);
  const span = (nowS[nowS.length - 1] - nowS[0]) / 1000;
  const rate = nowS.length / span;
  const gaps = nowS.slice(1).map((v, i) => v - nowS[i]).sort((a, b) => a - b);
  const medGap = gaps[Math.floor(gaps.length / 2)];
  say(`     ${[...G.values()].reduce((a, v) => a + v.length, 0)} golf ball samples, ${allD.length} drawn positions, ${nowS.length} presented frames in ${span.toFixed(1)} s`);
  ok(rate >= 60 && medGap < 12, `the ball is drawn at the display rate: ${rate.toFixed(0)} drawn frames/s, median gap ${medGap.toFixed(1)} ms`);
  // game frame cadence
  const frames = [...G.values()][0].map((r) => r.t);
  const iv = frames.slice(1).map((v, i) => v - frames[i]).filter((v) => v < 400).sort((a, b) => a - b);
  const interval = iv[Math.floor(iv.length / 2)];
  say(`     golf steps every ${interval.toFixed(1)} ms (median)`);

  const firstT = nowS[0], lastT = nowS[nowS.length - 1], thinInfo = [];
  let stepInfo = '', stalls = 0, segs = 0, thin = 0, outOfBounds = 0, backwards = 0, maxPass = 0, maxStep = 0, passChecked = 0;
  const lagSamples = [];
  let minDistinct = 1e9;
  for (const [slot, gs] of G) {
    const ds = D.get(slot) || [];
    for (let i = 0; i + 1 < gs.length; i++) {
      const a = gs[i], b = gs[i + 1];
      if (b.t - a.t > 300) continue;                 // a gap in the log (a screen, a stall)
      if (b.t + 1.5 * interval > lastT) continue;    // the log ends before the path gets there
      const delta = [0, 1, 2].map((k) => b.w[k] - a.w[k]);
      const len = Math.hypot(...delta);
      if (len < 8) continue;                         // at rest
      if (len > 2600) continue;                      // a jump (picked up, next tee): not a path
      segs++;
      const rows = ds.filter((r) => r.td > a.t + 1 && r.td < b.t - 1);
      const distinct = new Set(rows.map((r) => r.w.map((v) => v.toFixed(1)).join('/'))).size;
      const stalled = b.t - a.t > 1.35 * interval;   // golf itself took longer: the ball waits for it, as the rest of the scene does
      if (stalled) { stalls++; continue; }
      minDistinct = Math.min(minDistinct, distinct);
      const need = Math.max(3, Math.ceil(0.4 * (b.t - a.t) / 8.33));   // a presented frame is 8.3 ms: most of them show a new position
      if (distinct < need) { thin++; if (thinInfo.length < 6) thinInfo.push(`slot ${slot} t ${a.t.toFixed(0)}..${b.t.toFixed(0)} (${rows.length} rows, ${distinct} distinct, ends at ${(b.t - firstT).toFixed(0)} of ${(lastT - firstT).toFixed(0)} ms)`); }
      // each coordinate stays between the two golf positions and moves one way
      for (let k = 0; k < 3; k++) {
        const tol = Math.max(3, 0.05 * len);
        const lo = Math.min(a.w[k], b.w[k]) - tol, hi = Math.max(a.w[k], b.w[k]) + tol;
        let prev = null;
        for (const r of rows) {
          if (r.w[k] < lo || r.w[k] > hi) outOfBounds++;
          if (prev !== null && delta[k] !== 0 && (r.w[k] - prev) * Math.sign(delta[k]) < -tol) backwards++;
          prev = r.w[k];
        }
      }
      // the path passes through golf's position at the time golf had it
      if (rows.length) {
        const near = ds.reduce((best, r) => (Math.abs(r.td - a.t) < Math.abs(best.td - a.t) ? r : best), ds[0]);
        if (Math.abs(near.td - a.t) < 10 && near.m >= 2) {
          // the nearest drawn frame is up to half a frame period from golf's time: the path may have moved on by that much
          const err = Math.hypot(...[0, 1, 2].map((k) => near.w[k] - a.w[k]));
          // golf's speed there, by the segment before and the one after (in the path's own time)
          const prev = i > 0 ? gs[i - 1] : a;
          const lenPrev = Math.hypot(...[0, 1, 2].map((k) => a.w[k] - prev.w[k]));
          const speed = Math.max(len / (b.t - a.t), i > 0 ? lenPrev / Math.max(a.t - prev.t, 1) : 0);
          const allowed = Math.abs(near.td - a.t) * speed * 2.5 + 1.0;
          maxPass = Math.max(maxPass, err / allowed);
          passChecked++;
          lagSamples.push(near.now - a.t);
        }
      }
    }
    // no hops on screen between two presented frames
    for (let i = 1; i < ds.length; i++) {
      if (ds[i].now - ds[i - 1].now >= 40) continue;
      // the camera moved: older positions were shifted with the course (the C lines); take the shift off
      let sx = 0, sy = 0;
      for (const r of C) if (r.now > ds[i - 1].now && r.now <= ds[i].now) sx += r.dx, sy += r.dy;
      const st = Math.hypot(ds[i].gx - ds[i - 1].gx - sx, ds[i].gy - ds[i - 1].gy - sy) / (ds[i].now - ds[i - 1].now);
      if (st > maxStep) { maxStep = st; stepInfo = `slot ${slot} at ${ds[i].now.toFixed(0)}`; }
    }
  }
  ok(segs >= 20, `moving ball segments seen: ${segs} (drives, approaches, rolls)`);
  ok(thin === 0, `every moving game frame (${segs - stalls} on time, ${stalls} slow ones left out) is drawn at many distinct positions between golf's two (5 or more for a normal frame) (fewest ${minDistinct})${thinInfo.length ? ': ' + thinInfo.join('; ') : ''}`);
  ok(outOfBounds === 0 && backwards === 0, `no overshoot and never backwards: ${outOfBounds} out of bounds, ${backwards} backward steps`);
  ok(passChecked >= 20 && maxPass <= 1, `the path passes golf's own positions at golf's times (within what the frame period allows: worst ${(maxPass * 100).toFixed(0)}% of it over ${passChecked} samples)`);
  const lag = lagSamples.sort((x, y) => x - y)[Math.floor(lagSamples.length / 2)];
  ok(lag > 0.5 * interval && lag < 2.5 * interval, `constant lag behind golf: ${lag.toFixed(1)} ms (one game frame is ${interval.toFixed(1)} ms)`);
  ok(shifts.length >= 5, `the camera panned during the run: ${shifts.length} game frames moved it`);
  ok(maxStep < 0.8, `no hops, camera moves included: the fastest drawn speed is ${maxStep.toFixed(3)} canvas px/ms (${stepInfo})`);

  // The game is paused at the end: every ball in the last game frame must be drawn exactly where golf has it
  let rest = 0, restBad = 0, tileBad = 0;
  const lastFrame = Math.max(...[...G.values()].map((gs) => gs[gs.length - 1].frame));
  for (const [slot, gs] of G) {
    const ds = D.get(slot) || [];
    const lg = gs[gs.length - 1];
    if (!ds.length || lg.frame !== lastFrame) continue;
    const ld = ds[ds.length - 1];
    rest++;
    const err = Math.hypot(...[0, 1, 2].map((k) => ld.w[k] - lg.w[k]));
    if (err > 0.2) restBad++;
    if ((ld.w[0] >> 10) !== (lg.w[0] >> 10) || (ld.w[1] >> 10) !== (lg.w[1] >> 10)) tileBad++;
  }
  ok(rest >= 3 && restBad === 0 && tileBad === 0, `${rest} balls in the last game frame end exactly at golf's position and tile (${restBad} off, ${tileBad} other tile)`);
  if (failed) fs.copyFileSync(log, path.join(root, 'build', 'logs', 'ball-framestep-fail.csv'));
  return { interval, lag };
}

// ------------------------------------------------------------------ 2. A/B of the game state

const SEED = 0x2545f491;
async function abRun(name, mods, pauseTick, env = {}) {
  const c = await connectR();
  const log = path.join(root, 'build', 'logs', `ball-ab-${name}.csv`);
  fs.rmSync(log, { force: true });
  try {
    const g = (await c.call('launch', { mods, env: { SIMGOLF_DISPLAY: HD, SIMGOLF_BALL_LOG: fwd(log), ...env } })).json;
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
      golfers: await sha('0x5794b8', 152 * 256),           // every golfer record: positions, ball x y z, speeds
      particles: await sha('0x5736b0', 0x2404),            // golf's divots and flecks
      traces: await sha('0x59fc60', 0x3880),               // shot traces
      rng: (await c.call('peek', { instance: i, addr: '0x822d9c', type: 'u32' })).json.value,
    };
    await c.call('stop', { instance: 'all' });
    const G = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter((l) => l.startsWith('G,')).length : 0;
    rec.ball_samples = G;
    say(`     ${name.padEnd(9)} tick ${t0} -> ${st.tick}, money ${st.money}, golfers ${st.golfers_on_course}, fun ${st.fun_rating}, skill ${st.skill_rating}; records ${rec.golfers}, particles ${rec.particles}, traces ${rec.traces}, rng ${rec.rng}; ball samples logged ${G}`);
    return rec;
  } finally { await c.close(); }
}

async function saveTick() {
  const c = await connectR();
  try {
    const g = (await c.call('launch', { mods: ON, env: { SIMGOLF_DISPLAY: HD } })).json;
    const r = (await c.call('load_game', { instance: g.instance, name: save })).json;
    await c.call('stop', { instance: 'all' });
    return r.state.date.tick;
  } finally { await c.close(); }
}

async function ab() {
  say(`--- 2. game state A/B, ${FRAMES} game frames in turbo (round ball on / ui.ball=original / original again)`);
  const t = await saveTick();
  const pauseTick = t + 60;
  say(`     the save loads at about tick ${t}; every run freezes at tick ${pauseTick}, same seed`);
  const [on, off, off2] = await Promise.all([abRun('ball_on', ON, pauseTick), abRun('original', ORIGINAL, pauseTick), abRun('original2', ORIGINAL, pauseTick)]);
  const keys = ['tick', 'money', 'golfers_on_course', 'fun_rating', 'skill_rating', 'stars', 'golfers', 'particles', 'traces', 'rng'];
  const same = (x, y) => keys.every((k) => JSON.stringify(x[k]) === JSON.stringify(y[k]));
  ok(same(off, off2), 'the original twice: identical (no run-to-run noise in what is compared)');
  ok(same(on, off), `round ball on vs ui.ball=original: game state identical after ${FRAMES} game frames`);
  ok(on.ball_samples > 500 && off.ball_samples === 0, `the round ball was really in use in the first (${on.ball_samples} ball samples) and not in the second (${off.ball_samples})`);
  ok(on.tick - pauseTick >= FRAMES - 5, `the run covered ${on.tick - pauseTick} game frames`);
}

// ------------------------------------------------------------------ 3. the switch, pixels

function readBmp(file) {
  const b = fs.readFileSync(file);
  const off = b.readUInt32LE(10), w = b.readInt32LE(18), h = b.readInt32LE(22), bpp = b.readUInt16LE(28);
  const row = ((w * bpp / 8 + 3) & ~3);
  return { w, h: Math.abs(h), px: (x, y) => { const yy = h > 0 ? h - 1 - y : y; const o = off + yy * row + x * (bpp / 8); return [b[o + 2], b[o + 1], b[o]]; }, sha: crypto.createHash('sha1').update(b).digest('hex').slice(0, 12) };
}

async function frameAt(name, mods, pauseTick) {
  const c = await connectR();
  const log = path.join(root, 'build', 'logs', `ball-sw-${name}.csv`);
  fs.rmSync(log, { force: true });
  try {
    const g = (await c.call('launch', { mods, env: { SIMGOLF_DISPLAY: HD, SIMGOLF_BALL_LOG: fwd(log) } })).json;
    const i = g.instance;
    const bridge = await new BridgeClient(g.port).connect();
    await c.call('poke', { instance: i, addr: '0x822d9c', type: 'u32', value: SEED });
    await c.call('pause_at', { instance: i, name: 'tick', value: pauseTick });
    await c.call('load_game', { instance: i, name: save }, { allowError: true });
    for (let k = 0; k < 300; k++) {
      const t = (await c.call('get_state', { instance: i, names: ['tick'] })).json.tick;
      if (t === pauseTick) break;
      await sleep(100);
    }
    await c.call('pause', { instance: i });
    await sleep(600);
    const bmp = path.join(root, 'build', 'logs', `ball-sw-${name}.bmp`);
    await bridge.request('screenshot', { path: fwd(bmp), fresh: 0 });
    const hd = path.join(root, 'build', 'logs', `ball-sw-${name}-hd.bmp`);
    await bridge.request('hdshot', { path: fwd(hd) });
    bridge.close();
    await c.call('stop', { instance: 'all' });
    return { bmp: readBmp(bmp), log, hd };
  } finally { await c.close(); }
}

async function sw() {
  say('--- 3. the switch (same frame, back buffer of the game)');
  const t = await saveTick();
  const pauseTick = t + 60;
  const [orig, off, on] = await Promise.all([frameAt('original', ORIGINAL, pauseTick), frameAt('modoff', MOD_OFF, pauseTick), frameAt('on', ON_TRAIL_ORIGINAL, pauseTick)]);
  ok(orig.bmp.sha === off.bmp.sha, `ui.ball=original and the mod off give the same picture (${orig.bmp.sha} / ${off.bmp.sha})`);
  // The round ball changes golf's picture only where golf's own ball and shadow were: every pixel that
  // differs between the original picture and the round ball's lies within a few pixels of a ball
  // (its ground point, or its lifted position), and the balls' own sprites are among them.
  const rows = fs.readFileSync(on.log, 'utf8').split('\n').filter((l) => l.startsWith('G,')).map((l) => l.split(','));
  const lastFrame = Math.max(...rows.map((f) => Number(f[1])));
  const balls = rows.filter((f) => Number(f[1]) === lastFrame).map((f) => ({ gx: Number(f[8]), gy: Number(f[9]), lift: Number(f[10]), occ: Number(f[11]) }));
  const near = (x, y) => balls.some((b) => (Math.abs(x - b.gx) <= 8 && (Math.abs(y - b.gy) <= 8 || Math.abs(y - (b.gy - b.lift)) <= 8)));
  let diff = 0, outside = 0;
  for (let y = 0; y < orig.bmp.h; y++) for (let x = 0; x < orig.bmp.w; x++) {
    const p = orig.bmp.px(x, y), q = on.bmp.px(x, y);
    if (p[0] === q[0] && p[1] === q[1] && p[2] === q[2]) continue;
    diff++;
    if (!near(x, y)) outside++;
  }
  const visible = balls.filter((b) => b.occ >= 1).length;
  ok(orig.bmp.w === on.bmp.w && orig.bmp.h === on.bmp.h && visible >= 3 && outside === 0 && diff >= 4 * visible,
    `with the round ball on only golf's own ball pixels change: ${diff} pixels differ from the original picture, ${outside} of them away from the ${balls.length} balls (${visible} fully visible)`);
  return { hd: on.hd };
}

// ------------------------------------------------------------------ run

say(`task-41 round HD golf ball test, git ${rev}, ${new Date().toISOString()}`);
try {
  const only = (process.argv.find((a) => a.startsWith('--only=')) || '--only=123').slice(7);
  if (only.includes('1')) await frameStep();
  if (only.includes('2')) await ab();
  if (only.includes('3')) await sw();
} catch (e) {
  say(`FAIL error: ${e.stack || e}`);
  failed++;
}
say(failed ? `FAIL (${failed})` : 'PASS');
fs.writeFileSync(path.join(root, 'build', 'logs', 'ball-result.txt'), lines.join('\n') + '\n');
if (evidence) {
  fs.mkdirSync(path.join(root, 'evidence'), { recursive: true });
  fs.writeFileSync(path.join(root, 'evidence', `task-41-ball-${rev}.txt`), lines.join('\n') + '\n');
  fs.copyFileSync(path.join(root, 'build', 'logs', 'ball-framestep.csv'), path.join(root, 'evidence', `task-41-framestep-${rev}.csv`));
}
process.exit(failed ? 1 : 0);

// A/B of the data layer with zero mods (task-19): the build from before the
// data layer against this build (data layer on, and off with SIMGOLF_DATA=0),
// every mod switched off (SIMGOLF_NO_MODS=1). Each run loads the same save,
// pauses, sets the random generator to the same seed, runs the same number of
// frames in turbo and reads money, golfers, ratings and a checksum of the
// golfer records. The base build runs twice so run-to-run noise is measured.
// Everything on hidden desktops, muted (the simgolf MCP server).
//
//   node tests/mods/data_ab.mjs BASE_GOLF_EXE [SAVE.sve] [FRAMES]
// Writes evidence/task-19-ab-<rev>.txt; exit 0 when this build matches the base.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { connect } from '../../tools/mcp/simgolf/lib/client.js';

const root = path.resolve(import.meta.dirname, '..', '..');
const base = process.argv[2];
const saveArg = process.argv[3] || path.join(root, 'game', 'Saved Games', "Ocean's Edge 12 June 2001.sve");
// Every run loads the same bytes: a copy taken now (the original may be resaved meanwhile).
fs.mkdirSync(path.join(root, 'build', 'tmp'), { recursive: true });
const save = path.join(root, 'build', 'tmp', 'Data AB.sve');
fs.copyFileSync(saveArg, save);
const frames = Number(process.argv[4] || 2400);
// The tick at which every run freezes after the load (pause_at, frame
// exact): a probe run reads the save's tick, the runs freeze 80 ticks later.
let pauseTick = Number(process.argv[5] || 0);
if (!base) { console.error('usage: node tests/mods/data_ab.mjs BASE_GOLF_EXE [SAVE.sve] [FRAMES]'); process.exit(2); }
const rev = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const out = path.join(root, 'evidence', `task-19-ab-${rev}.txt`);
const lines = [];
const say = (s) => { console.log(s); lines.push(s); };
const SEED = 0x2545f491;

async function run(name, launch) {
  const c = await connect();
  try {
    const g = (await c.call('launch', launch)).json.instance;
    // Same seed before the load, and a frame-exact pause after it, so every
    // run starts from the same frame with the same random numbers.
    await c.call('poke', { instance: g, addr: '0x822d9c', type: 'u32', value: SEED });
    await c.call('pause_at', { instance: g, name: 'tick', value: pauseTick });
    // load_game waits for the clock to move; if pause_at froze it first the
    // load still happened (checked by the tick below).
    await c.call('load_game', { instance: g, name: save }, { allowError: true });
    let t0 = 0;
    for (let i = 0; i < 300 && t0 !== pauseTick; i++) {
      t0 = (await c.call('get_state', { instance: g, names: ['tick'] })).json.tick;
      if (t0 !== pauseTick) await new Promise((r) => setTimeout(r, 100));
    }
    if (t0 !== pauseTick) throw new Error(`${name}: frozen at tick ${t0}, not ${pauseTick}`);
    await c.call('pause', { instance: g });   // already paused by pause_at; also ends any step
    await c.call('poke', { instance: g, addr: '0x822d9c', type: 'u32', value: SEED });
    // The year-end screen (tick % 8192 == 0) stops the simulation.
    if ((t0 % 8192) + frames >= 8192) throw new Error(`the save is too close to the year end for ${frames} frames (tick ${t0}); pick an earlier save or fewer frames`);
    await c.call('set_state', { instance: g, name: 'paused_in_game', value: 0 });
    await c.call('speed', { instance: g, turbo: true });
    let left = frames;
    while (left > 0) { const n = Math.min(left, 1000); await c.call('step', { instance: g, frames: n }); left -= n; }
    const st = (await c.call('get_state', { instance: g, names: ['tick', 'money', 'golfers_on_course', 'fun_rating', 'skill_rating', 'stars'] })).json;
    const rec = await c.call('peek', { instance: g, addr: '0x5794b8', type: 'bytes', len: 152 * 256 });
    const hex = String(rec.json?.value ?? rec.text);
    const sum = crypto.createHash('sha1').update(hex).digest('hex').slice(0, 12);
    const log = (await c.call('logs', { instance: g, grep: '^data: ', lines: 20 })).text;
    await c.call('stop', { instance: 'all' });
    const r = { name, t0, ...st, golfers_sha1: sum, datalog: log.trim() };
    say(`${name.padEnd(9)} tick ${t0} -> ${st.tick}, money ${st.money}, golfers ${st.golfers_on_course}, fun ${st.fun_rating}, skill ${st.skill_rating}, stars ${st.stars}, golfer records ${sum}`);
    return r;
  } finally {
    await c.close();
  }
}

say(`task-19 A/B, ${new Date().toISOString()}: base ${base} vs ${rev}; save ${path.basename(saveArg)} (copied); seed 0x${SEED.toString(16)}; frozen after the load, then ${frames} frames in turbo; every mod off (SIMGOLF_NO_MODS=1)`);
const off = { SIMGOLF_NO_MODS: '1' };
if (!pauseTick) {
  const c = await connect();
  try {
    const g = (await c.call('launch', { exe: base, env: off })).json.instance;
    const r = (await c.call('load_game', { instance: g, name: save })).json;
    pauseTick = r.state.date.tick + 80;
    await c.call('stop', { instance: 'all' });
  } finally { await c.close(); }
  say(`probe: the save loads at about tick ${pauseTick - 80}; every run freezes at tick ${pauseTick}`);
}
const a1 = await run('base', { exe: base, env: off });
const a2 = await run('base2', { exe: base, env: off });
const b = await run('data_on', { env: off });
const d = await run('data_off', { env: { ...off, SIMGOLF_DATA: '0' } });
// Sensitivity: the same protocol with a data mod (hole upkeep 50 instead of
// 1, tests/mods/data/ab_mods) must come out different.
const m = await run('upkeep50', { env: { SIMGOLF_MODS_DIR: path.join(root, 'tests', 'mods', 'data', 'ab_mods'), SIMGOLF_PROFILE: 'sensitive' } });
const keys = ['tick', 'money', 'golfers_on_course', 'fun_rating', 'skill_rating', 'stars', 'golfers_sha1'];
const same = (x, y) => keys.every((k) => JSON.stringify(x[k]) === JSON.stringify(y[k]));
const noise = !same(a1, a2);
say(`base vs base: ${same(a1, a2) ? 'identical' : 'differ (run-to-run noise)'}`);
say(`base vs data_on: ${same(a1, b) ? 'identical' : 'differ'}`);
say(`base vs data_off: ${same(a1, d) ? 'identical' : 'differ'}`);
say(`base vs a mod with hole upkeep 50 (sensitivity): ${same(a1, m) ? 'identical (the protocol would not see a change!)' : 'differ, as expected'}`);
say(`data layer log of data_on:\n  ${b.datalog.split('\n').join('\n  ')}`);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, lines.join('\n') + '\n');
console.log(`wrote ${path.relative(root, out)}`);
process.exit(!noise && same(a1, b) && same(a1, d) && !same(a1, m) ? 0 : 1);

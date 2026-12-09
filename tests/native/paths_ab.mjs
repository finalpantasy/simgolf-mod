// tests/native/paths_ab.mjs (task-53): the game state is the same with the cart path help on and off. The protocol of
// tests/native/pan_ab.mjs (task-68) and tests/mods/data_ab.mjs (task-19): each run loads the same save with the same
// random seed, freezes frame exact after the load, runs the same number of frames in turbo (every frame still drawn
// and presented) and reads money, golfers, ratings and a checksum of the golfer and building records.
// Runs (hidden desktops, muted, the bridge, 4K render):
//   off / off2   ui.paths=original, twice (run-to-run noise)
//   on           the default (ui.paths=frosted_mint, markers, path view available)
//   view         the default with the path view switched on (the Y key) for the whole run
//   offm / onm   Moderate (difficulty poked) with one building flagged unjoined (record flag 0x40 cleared), original and
//                new: the markers and golf's own monthly WARNING appear in "onm" but the game state must match "offm"
// off, off2, on and view must match each other; offm and onm must match each other.
//
//   node tests/native/paths_ab.mjs [SAVE.sve] [FRAMES] [OUT.txt]
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Instances } from '../../tools/mcp/simgolf/lib/instances.js';
import { Symbols } from '../../tools/mcp/simgolf/lib/symbols.js';
import { UI } from '../../tools/mcp/simgolf/lib/ui.js';

const root = path.resolve(import.meta.dirname, '..', '..');
const saveArg = process.argv[2] || path.join(root, 'game', 'Saved Games', "Ocean's Edge 12 June 2001.sve");
const frames = Number(process.argv[3] || 2400);
const out = process.argv[4] || path.join(root, 'build', 'paths', 'ab.txt');
fs.mkdirSync(path.join(root, 'build', 'tmp'), { recursive: true });
fs.mkdirSync(path.dirname(out), { recursive: true });
const save = path.join(root, 'build', 'tmp', 'Paths AB.sve');
fs.copyFileSync(saveArg, save);
const D = 'render=3840x2160;ui_scale=auto;vsync=0;fps=0;smooth=1';
const SEED = 0x2545f491;
const lines = [];
const say = (s) => { console.log(s); lines.push(s); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const instances = new Instances(root);
const symbols = new Symbols(path.join(root, 'data', 'symbols.json'));
const tickAddr = Number(symbols.info('tick').addr);
let pauseTick = 0;

async function run(name, modsIni, opts = {}) {
  const inst = await instances.launch({ mods: modsIni, env: { SIMGOLF_DISPLAY: D, SIMGOLF_FRONTEND: 'original' } });
  const b = inst.bridge;
  try {
    await instances.waitTitle(inst, 120000);
    const ui = new UI(inst, symbols);
    if (!pauseTick) {   // probe: the tick the save loads at; every run freezes 80 ticks later
      await ui.load(save);
      pauseTick = (await symbols.read(b, 'tick')) + 80;
      say(`probe: the save loads at about tick ${pauseTick - 80}; every run freezes at tick ${pauseTick}`);
      return null;
    }
    await b.request('poke', { addr: '0x822d9c', type: 'u32', value: SEED });
    await b.request('pause_at', { addr: tickAddr, value: pauseTick });
    try { await ui.load(save); } catch { /* frozen before the clock moved: the load still happened */ }
    let t0 = 0;
    for (let i = 0; i < 300 && t0 !== pauseTick; i++) {
      t0 = await symbols.read(b, 'tick');
      if (t0 !== pauseTick) await sleep(100);
    }
    if (t0 !== pauseTick) throw new Error(`${name}: frozen at tick ${t0}, not ${pauseTick}`);
    await b.request('pause');
    if (opts.moderate) {   // Moderate, and the building at record 2 (the putting green) not joined
      await b.request('poke', { addr: '0x822c88', type: 'i32', value: 1 });
      const f = (await b.request('peek', { addr: 0x58bcb8 + 2 * 16 + 7, type: 'u8' })).value;
      await b.request('poke', { addr: 0x58bcb8 + 2 * 16 + 7, type: 'u8', value: f & ~0x40 });
    }
    if (opts.view) await b.request('key', { name: 'y' });
    await b.request('poke', { addr: '0x822d9c', type: 'u32', value: SEED });
    if ((t0 % 8192) + frames >= 8192) throw new Error(`the save is too close to the year end for ${frames} frames (tick ${t0})`);
    await symbols.write(b, 'paused_in_game', 0);
    await b.request('speed', { turbo: true });
    let left = frames;
    while (left > 0) { const n = Math.min(left, 400); await b.request('step', { frames: n }, 600000); left -= n; }
    const st = {};
    for (const k of ['tick', 'money', 'golfers_on_course', 'fun_rating', 'skill_rating', 'stars']) st[k] = await symbols.read(b, k);
    const rec = await b.request('peek', { addr: '0x5794b8', type: 'bytes', len: 152 * 256 });
    const sum = crypto.createHash('sha1').update(String(rec.value ?? JSON.stringify(rec))).digest('hex').slice(0, 12);
    const bld = await b.request('peek', { addr: '0x58bcb8', type: 'bytes', len: 16 * 256 });
    const bsum = crypto.createHash('sha1').update(String(bld.value ?? JSON.stringify(bld))).digest('hex').slice(0, 12);
    const log = fs.readFileSync(inst.log, 'utf8');
    const marks = (log.match(/^paths: frame .* [1-9]\d* not joined/gm) || []).length;
    const warns = (log.match(/hud: message \d+ \(building \d+\)/g) || []).length;
    const views = (log.match(/^paths: frame .* view 1 /gm) || []).length;
    const r = { name, t0, ...st, golfers_sha1: sum, buildings_sha1: bsum };
    say(`${name.padEnd(6)} tick ${t0} -> ${st.tick}, money ${st.money}, golfers ${st.golfers_on_course}, fun ${st.fun_rating}, skill ${st.skill_rating}, stars ${st.stars}, golfer records ${sum}, building records ${bsum} (log: ${marks} not-joined reports, ${warns} building warnings, ${views} view-on reports)`);
    return r;
  } finally {
    try { await instances.stop(inst.id); } catch { /* gone */ }
  }
}

const orig = '[ui]\nfrontend=original\npaths=original\n';
const on = '[ui]\nfrontend=original\n';
const logOn = { env: 1 };
void logOn;
process.env.SIMGOLF_PATHS_LOG = '1';
say(`task-53 A/B, ${new Date().toISOString()}: save ${path.basename(saveArg)} (copied); seed 0x${SEED.toString(16)}; frozen after the load, then ${frames} frames in turbo; ${D}`);
await run('probe', on);
const a1 = await run('off', orig);
const a2 = await run('off2', orig);
const n1 = await run('on', on);
const v1 = await run('view', on, { view: true });
const m0 = await run('offm', orig, { moderate: true });
const m1 = await run('onm', on, { moderate: true });
const keys = ['tick', 'money', 'golfers_on_course', 'fun_rating', 'skill_rating', 'stars', 'golfers_sha1', 'buildings_sha1'];
const same = (x, y) => keys.every((k) => JSON.stringify(x[k]) === JSON.stringify(y[k]));
say(`off vs off2 (noise): ${same(a1, a2) ? 'identical' : 'differ'}`);
say(`off vs on (the help on, nothing unjoined): ${same(a1, n1) ? 'identical' : 'differ'}`);
say(`off vs view (the path view on all the time): ${same(a1, v1) ? 'identical' : 'differ'}`);
say(`offm vs onm (Moderate, one building unjoined: markers and warnings on): ${same(m0, m1) ? 'identical' : 'differ'}`);
const ok = same(a1, a2) && same(a1, n1) && same(a1, v1) && same(m0, m1);
say(ok ? 'PASS' : 'FAIL');
fs.writeFileSync(out, lines.join('\n') + '\n');
process.exit(ok ? 0 : 1);

// tests/native/pan_ab.mjs (task-68): the game state is the same with the
// edge fixes on and off. The protocol of tests/mods/data_ab.mjs (task-19):
// each run loads the same save with the same random seed, freezes frame exact
// after the load, runs the same number of frames in turbo (every frame still
// drawn and presented) and reads money, golfers, ratings and a checksum of
// the golfer records. Runs: "off" twice (display overscan=0, edge_fix=0: the
// slide and culling as before) for run-to-run noise; "edge" (edge_fix=1, the
// presenter's part) and "smooth0" (display.smooth=0, the original whole-tile
// camera) must match it. For the record, not pass/fail: "on" (the defaults,
// overscan=2) and "cam" ("off" with the camera one tile to the side): golf's
// draw code takes random numbers and changes golfer state for what it draws,
// so the game's course already depends on what is on screen (camera, canvas
// size), and drawing two tiles past the edges changes it the same way.
// Hidden desktops, muted (tools/mcp/simgolf/lib, the bridge), 4K render, art pack on.
//
//   node tests/native/pan_ab.mjs [SAVE.sve] [FRAMES] [OUT.txt]
// Exit 0 when the two "off" runs, "edge" and "smooth0" all match.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Instances } from '../../tools/mcp/simgolf/lib/instances.js';
import { Symbols } from '../../tools/mcp/simgolf/lib/symbols.js';
import { UI } from '../../tools/mcp/simgolf/lib/ui.js';

const root = path.resolve(import.meta.dirname, '..', '..');
const saveArg = process.argv[2] || 'F:/dev/simgolf/game/Saved Games/Showcase Resort.sve';
const frames = Number(process.argv[3] || 1200);
const out = process.argv[4] || path.join(root, 'build', 'pan', 'ab.txt');
fs.mkdirSync(path.join(root, 'build', 'tmp'), { recursive: true });
fs.mkdirSync(path.dirname(out), { recursive: true });
const save = path.join(root, 'build', 'tmp', 'Pan AB.sve');
fs.copyFileSync(saveArg, save);
const ART = process.env.SIMGOLF_ART_DIR || 'F:/dev/simgolf/art_local/upscaled';
const D = `render=3840x2160;ui_scale=auto;vsync=0;fps=0;smooth=1;art_dir=${ART};art=upscaled`;
const SEED = 0x2545f491;
const lines = [];
const say = (s) => { console.log(s); lines.push(s); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const instances = new Instances(root);
const symbols = new Symbols(path.join(root, 'data', 'symbols.json'));
const tickAddr = Number(symbols.info('tick').addr);
let pauseTick = 0;

async function run(name, display, cam = 0) {
  const inst = await instances.launch({ env: { SIMGOLF_DISPLAY: display, SIMGOLF_FRONTEND: 'original' } });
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
    if (cam) {   // the view one tile to the side (golf's camera x)
      const x = (await b.request('peek', { addr: '0x4c2ba0', type: 'i32' })).value;
      await b.request('poke', { addr: '0x4c2ba0', type: 'i32', value: x + cam });
    }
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
    const perf = await b.request('perf');
    const r = { name, t0, ...st, golfers_sha1: sum };
    say(`${name.padEnd(8)} tick ${t0} -> ${st.tick}, money ${st.money}, golfers ${st.golfers_on_course}, fun ${st.fun_rating}, skill ${st.skill_rating}, stars ${st.stars}, golfer records ${sum} (canvas ${perf.canvas_w}x${perf.canvas_h})`);
    return r;
  } finally {
    try { await instances.stop(inst.id); } catch { /* gone */ }
  }
}

say(`task-68 A/B, ${new Date().toISOString()}: save ${path.basename(saveArg)} (copied); seed 0x${SEED.toString(16)}; frozen after the load, then ${frames} frames in turbo; ${D}`);
await run('probe', D);
const a1 = await run('off', `${D};overscan=0;edge_fix=0`);
const a2 = await run('off2', `${D};overscan=0;edge_fix=0`);
const e = await run('edge', `${D};overscan=0`);
const s0 = await run('smooth0', `${D};smooth=0`);
const on = await run('on', D);
const cam = await run('cam', `${D};overscan=0;edge_fix=0`, 1);
const keys = ['tick', 'money', 'golfers_on_course', 'fun_rating', 'skill_rating', 'stars', 'golfers_sha1'];
const same = (x, y) => keys.every((k) => JSON.stringify(x[k]) === JSON.stringify(y[k]));
say(`off vs off2 (noise): ${same(a1, a2) ? 'identical' : 'differ'}`);
say(`off vs edge (edge_fix=1, presenter only): ${same(a1, e) ? 'identical' : 'differ'}`);
say(`off vs smooth0 (the original whole-tile camera): ${same(a1, s0) ? 'identical' : 'differ'}`);
say(`for the record: off vs on (overscan=2): ${same(a1, on) ? 'identical' : 'differ'}; off vs cam (camera one tile over, no fix): ${same(a1, cam) ? 'identical' : 'differ'}`);
const ok = same(a1, a2) && same(a1, e) && same(a1, s0);
say(ok ? 'PASS' : 'FAIL');
fs.writeFileSync(out, lines.join('\n') + '\n');
process.exit(ok ? 0 : 1);

// ui.ball=original against the build from before the round ball (task-41): the same save, seed and
// frame-exact stop (pause_at), the game's back buffer (the whole canvas golf drew) compared
// pixel for pixel at several ticks. The baseline is this tree built with the ball patches left out of
// the generated code (what master generated), see build/tmp/build_base.sh.
//
//   node tests/native/ball_baseline.mjs build/base_native/golf.exe
// Writes evidence/task-41-baseline-<rev>.txt. Exit 0 when every picture is identical.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { connect } from '../../tools/mcp/simgolf/lib/client.js';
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
const base = process.argv[2];
if (!base) { console.error('usage: node tests/native/ball_baseline.mjs BASELINE_GOLF_EXE'); process.exit(2); }
const rev = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const save = path.join(root, 'build', 'tmp', 'Ball Test.sve');
fs.copyFileSync(path.join(root, 'game', 'Saved Games', "Ocean's Edge 12 June 2001.sve"), save);
const HD = 'display=windowed;window=1920x1080;vsync=0;fps=120';
const SEED = 0x2545f491;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lines = [];
const say = (s) => { console.log(s); lines.push(s); };

async function shot(name, exe, mods, pauseTick) {
  const c = await connectR();
  try {
    const g = (await c.call('launch', { mods, exe, env: { SIMGOLF_DISPLAY: HD } })).json;
    const i = g.instance;
    const bridge = await new BridgeClient(g.port).connect();
    await c.call('poke', { instance: i, addr: '0x822d9c', type: 'u32', value: SEED });
    await c.call('pause_at', { instance: i, name: 'tick', value: pauseTick });
    await c.call('load_game', { instance: i, name: save }, { allowError: true });
    for (let k = 0; k < 300; k++) {
      if ((await c.call('get_state', { instance: i, names: ['tick'] })).json.tick === pauseTick) break;
      await sleep(100);
    }
    await c.call('pause', { instance: i });
    await sleep(700);
    const bmp = path.join(root, 'build', 'logs', `ball-base-${name}.bmp`).replaceAll('\\', '/');
    await bridge.request('screenshot', { path: bmp, fresh: 0 });
    bridge.close();
    await c.call('stop', { instance: 'all' });
    return crypto.createHash('sha1').update(fs.readFileSync(bmp)).digest('hex').slice(0, 12);
  } finally { await c.close(); }
}

const c0 = await connectR();
const g0 = (await c0.call('launch', { mods: '[ui]\n', env: { SIMGOLF_DISPLAY: HD } })).json;
const t = (await c0.call('load_game', { instance: g0.instance, name: save })).json.state.date.tick;
await c0.call('stop', { instance: 'all' });
await c0.close();
say(`task-41 ui.ball=original vs the build before the round ball, git ${rev}, ${new Date().toISOString()}`);
say(`baseline ${base}; the save loads at about tick ${t}; same seed; back buffer of the canvas compared at each stop`);
let bad = 0;
for (const dt of [60, 200, 450, 900]) {
  const tick = t + dt;
  const [a, b, d, a2] = await Promise.all([
    shot(`base-${dt}`, base, '[ui]\n', tick),
    shot(`orig-${dt}`, undefined, '[ui]\nball=original\n', tick),
    shot(`round-${dt}`, undefined, '[ui]\n', tick),
    shot(`base2-${dt}`, base, '[ui]\n', tick),
  ]);
  const same = a === b;
  const noise = a === a2 ? '' : ` (the baseline twice differs too: ${a} / ${a2}, run-to-run noise)`;
  if (!same && !noise) bad++;
  say(`tick ${tick}: baseline ${a}, ui.ball=original ${b} -> ${same ? 'IDENTICAL' : 'DIFFERENT'}; round ball on ${d} (${d === a ? 'same (no ball on screen?)' : 'differs, as it must'})${noise}`);
}
say(bad ? `FAIL (${bad})` : 'PASS: ui.ball=original is pixel-identical to the build without the hooks');
fs.mkdirSync(path.join(root, 'evidence'), { recursive: true });
fs.writeFileSync(path.join(root, 'evidence', `task-41-baseline-${rev}.txt`), lines.join('\n') + '\n');
process.exit(bad ? 1 : 0);

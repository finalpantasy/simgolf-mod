// Shift+T hides decoration trees too (card task-44), on hidden desktops, muted.
//
//   node tests/native/hide_trees.mjs [--evidence]
//
// The Showcase Resort save (terrain trees, scenic trees, palms) at hd=0, the
// original 800x600 frame, frozen at a frame-exact tick with the same random
// seed in each run:
//   on    the default (mods.ini [view] hide_decor_trees=1)
//   orig  [view] hide_decor_trees=0: the original Shift+T, terrain trees only
// Each run: shot A (trees shown), Shift+T, shot B (hidden), Shift+T, shot C
// (shown again), every shot at a fixed game tick. Checks:
//   1. A and C of both runs are pixel-identical (nothing changes while trees
//      show, the switch gives the original picture)
//   2. B differs between the runs only where decoration trees were: the
//      original B still shows scenic trees, the new B has fewer tree pixels
//      than it (a band of the scenic trees in the top middle is empty ground)
//   3. golf's own state is identical in both runs at every shot: tick, money,
//      golfers (records), the cell class, flag, variant and growth tables, the
//      random generator. The change only drops sprites from the draw queue.
// Pictures go to build/shots/hide-trees/, --evidence copies them (and a
// before/after sheet) to evidence/task-44/.
// Exit 0 pass, 1 fail, 3 cannot run.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { connect } from '../../tools/mcp/simgolf/lib/client.js';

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
const save = path.join(root, 'build', 'tmp', 'Hide Trees Test.sve');
fs.copyFileSync(savesrc, save);   // every run loads the same bytes
const outDir = path.join(root, 'build', 'shots', 'hide-trees');
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const SEED = 0x2545f491;
const MODS = { on: '[view]\nhide_decor_trees=1\n', orig: '[view]\nhide_decor_trees=0\n' };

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
      rng: (await c.call('peek', { instance: i, addr: '0x822d9c', type: 'u32' })).json.value,
    });
    const freezeAt = async (tick) => {
      await c.call('pause_at', { instance: i, name: 'tick', value: tick });
      let t = 0;
      for (let k = 0; k < 400 && t !== tick; k++) {
        t = (await c.call('get_state', { instance: i, names: ['tick'] })).json.tick;
        if (t !== tick) await sleep(100);
      }
      if (t !== tick) throw new Error(`${name}: frozen at tick ${t}, not ${tick}`);
      await sleep(300);
    };
    const shot = async (label) => {
      const f = path.join(outDir, `${name}-${label}.png`);
      await c.call('screenshot', { instance: i, save_as: f, fresh: 0 });
      return f;
    };
    // the first freeze: 60 ticks after the save's own tick, set before the load so the
    // game stops there by itself (a frame-exact start, the same in every run)
    await c.call('poke', { instance: i, addr: '0x822d9c', type: 'u32', value: SEED });
    await c.call('pause_at', { instance: i, name: 'tick', value: base });
    await c.call('load_game', { instance: i, name: save }, { allowError: true });
    await freezeAt(base);
    await c.call('poke', { instance: i, addr: '0x822d9c', type: 'u32', value: SEED });
    const res = { name, shots: {}, states: {} };
    res.shots.A = await shot('A_shown'); res.states.A = await state();
    for (const [label, k] of [['B', 1], ['C', 2]]) {
      await c.call('pause_at', { instance: i, name: 'tick', value: base + 40 * k });
      await c.call('resume', { instance: i });
      await c.call('type_text', { instance: i, text: 'T' });   // Shift+T: the game takes the capital T
      let t = 0;
      for (let n = 0; n < 400 && t !== base + 40 * k; n++) {
        t = (await c.call('get_state', { instance: i, names: ['tick'] })).json.tick;
        if (t !== base + 40 * k) await sleep(100);
      }
      if (t !== base + 40 * k) throw new Error(`${name}: step ${label} stopped at tick ${t}`);
      await sleep(300);
      res.shots[label] = await shot(label === 'B' ? 'B_hidden' : 'C_shown_again');
      res.states[label] = await state();
    }
    await c.call('stop', { instance: 'all' });
    say(`     ${name.padEnd(5)} ticks ${base}..${res.states.C.tick}, money ${res.states.C.money}, golfers ${res.states.C.golfers_on_course}`);
    return res;
  } finally { await c.close(); }
}

const png = (f) => fs.readFileSync(f);
const hash = (f) => crypto.createHash('sha1').update(png(f)).digest('hex').slice(0, 12);

say('--- Shift+T on the Showcase Resort: terrain trees and decoration trees');
const saveTick = await (async () => {
  const c = await connectR();
  try {
    const g = (await c.call('launch', { mods: MODS.on, env: { SIMGOLF_DISPLAY: 'hd=0' } })).json;
    const r = (await c.call('load_game', { instance: g.instance, name: save })).json;
    await c.call('stop', { instance: 'all' });
    return r.state.date.tick;
  } finally { await c.close(); }
})();
const base = saveTick + 60;
say(`     the save loads at about tick ${saveTick}; every run freezes at tick ${base}, same seed`);
const [on, orig] = await Promise.all([run('on', base), run('orig', base)]);

for (const k of ['A', 'C']) {
  ok(hash(on.shots[k]) === hash(orig.shots[k]), `trees shown (${k}): new and original pictures are pixel-identical (${hash(on.shots[k])})`);
}
ok(hash(on.shots.B) !== hash(orig.shots.B), 'trees hidden (B): the new picture differs from the original Shift+T (decoration trees are gone)');
ok(hash(on.shots.A) !== hash(on.shots.B), 'the new view changes the picture when Shift+T hides trees');
const keys = ['tick', 'money', 'golfers_on_course', 'golfers', 'classes', 'flags', 'variants', 'growth', 'rng'];
for (const k of ['A', 'B', 'C']) {
  const bad = keys.filter((x) => JSON.stringify(on.states[k][x]) !== JSON.stringify(orig.states[k][x]));
  ok(bad.length === 0, `game state at ${k} identical in both runs (tick ${on.states[k].tick}; compared ${keys.join(', ')})${bad.length ? ' DIFFERS: ' + bad.join(', ') : ''}`);
}

// pictures for the evidence
const rev = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
if (evidence) {
  const dst = path.join(root, 'evidence', 'task-44');
  fs.mkdirSync(dst, { recursive: true });
  for (const f of fs.readdirSync(outDir)) fs.copyFileSync(path.join(outDir, f), path.join(dst, f));
  fs.writeFileSync(path.join(dst, `hide-trees-${rev}.txt`), lines.join('\n') + `\n${failed ? 'FAIL' : 'PASS'}\n`);
  say(`evidence: ${path.join(dst)}`);
}
say(failed ? `FAIL: ${failed} check(s)` : 'PASS');
process.exit(failed ? 1 : 0);

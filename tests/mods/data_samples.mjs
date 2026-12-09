// The three sample data mods in the live game (task-19), each next to the
// original game for comparison. Hidden desktops, muted (the simgolf MCP
// server). Screenshots and a summary go to evidence/task-19-*-<rev>.*
//   1. hard_times: Impossible difficulty, the property screen's cash.
//   2. cheap_snack_bar: the Snack Bar's price on the Add Buildings tray and
//      the money a placement takes (same seed, so the same property).
//   3. grumpy_golfers: the Showcase Resort with every golfer a Grump; the
//      thought bubbles show the Grump's lines.
//
//   node tests/mods/data_samples.mjs
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { connect } from '../../tools/mcp/simgolf/lib/client.js';

const root = path.resolve(import.meta.dirname, '..', '..');
const rev = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const ev = (n) => `evidence/task-19-${n}-${rev}.png`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const examples = path.join(root, 'mods', 'examples');
const lines = [];
const say = (s) => { console.log(s); lines.push(s); };
const vanilla = { SIMGOLF_NO_MODS: '1' };
const prof = (p) => ({ SIMGOLF_MODS_DIR: examples, SIMGOLF_PROFILE: p });

async function session(env, fn) {
  const c = await connect();
  try {
    const g = (await c.call('launch', { env })).json.instance;
    return await fn(c, g);
  } finally {
    try { await c.call('stop', { instance: 'all' }, { allowError: true }); } catch { /* gone */ }
    await c.close();
  }
}

say(`task-19 sample mods in game, ${new Date().toISOString()}, ${rev}`);

// 1. hard_times: Impossible starts with less cash.
for (const [name, env] of [['original', vanilla], ['hard_times', prof('hard')]]) {
  await session(env, async (c, g) => {
    await c.call('click', { instance: g, x: 560, y: 110 });   // Start New Game
    await sleep(4000);
    await c.call('click', { instance: g, x: 400, y: 475 });   // Impossible
    await sleep(4000);
    await c.call('screenshot', { instance: g, save_as: ev(`impossible-${name}`) });
    const st = (await c.call('get_state', { instance: g, names: ['money', 'difficulty'] })).json;
    say(`hard_times, ${name}: Impossible (difficulty ${st.difficulty}) starts with $${st.money}; ${ev(`impossible-${name}`)}`);
  });
}

// 2. cheap_snack_bar: same seed, same property, same spot.
for (const [name, env] of [['original', vanilla], ['cheap_snack_bar', prof('cheap')]]) {
  await session(env, async (c, g) => {
    await c.call('poke', { instance: g, addr: '0x822d9c', type: 'u32', value: 0x5eed });
    await c.call('new_game', { instance: g, mode: 'standard' });
    await sleep(1500);
    await c.call('click', { instance: g, x: 470, y: 120 });   // close the advisor's note
    await c.call('poke', { instance: g, addr: '0x5a6364', type: 'i32', value: 17 });   // everything unlocked
    await sleep(500);
    await c.call('click', { instance: g, x: 117, y: 490 });   // Add Buildings
    await sleep(1500);
    await c.call('move', { instance: g, x: 465, y: 515 });    // the Snack Bar on the tray
    await sleep(3500);
    await c.call('screenshot', { instance: g, save_as: ev(`snackbar-tray-${name}`) });
    await c.call('click', { instance: g, x: 465, y: 515 });
    await sleep(800);
    const site = (await c.call('get_state', { instance: g, names: ['course_name', 'money', 'tool_building'] })).json;
    await c.call('move', { instance: g, x: 300, y: 330 });
    await sleep(800);
    await c.call('click', { instance: g, x: 300, y: 330 });
    await sleep(1200);
    const after = (await c.call('get_state', { instance: g, names: ['money'] })).json.money;
    await c.call('screenshot', { instance: g, save_as: ev(`snackbar-placed-${name}`) });
    say(`cheap_snack_bar, ${name}: ${site.course_name}, tool ${site.tool_building}; placing a Snack Bar took $${site.money - after} ($${site.money} -> $${after}); ${ev(`snackbar-tray-${name}`)}, ${ev(`snackbar-placed-${name}`)}`);
  });
}

// 3. grumpy_golfers: thought bubbles on the showcase course.
await session(prof('grumpy'), async (c, g) => {
  await c.call('load_game', { instance: g, name: path.join(root, 'game', 'Saved Games', 'Showcase Resort.sve') });
  for (let i = 1; i <= 4; i++) {
    await sleep(3000);
    await c.call('screenshot', { instance: g, save_as: ev(`grumpy-${i}`) });
  }
  const log = (await c.call('logs', { instance: g, grep: '^data: ', lines: 10 })).text.trim();
  say(`grumpy_golfers: Showcase Resort, every golfer a Grump; ${[1, 2, 3, 4].map((i) => ev(`grumpy-${i}`)).join(', ')}`);
  say(`  ${log.split('\n').join('\n  ')}`);
});

fs.writeFileSync(path.join(root, 'evidence', `task-19-samples-${rev}.txt`), lines.join('\n') + '\n');
console.log(`wrote evidence/task-19-samples-${rev}.txt`);

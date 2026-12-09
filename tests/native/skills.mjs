// Card task-74: the pro's skills past 100 percent. Hidden, muted games (the simgolf MCP server).
//   node tests/native/skills.mjs [SAVE.sve] [BASE_GOLF_EXE]
// 1. FUN_0044faf0 (course size tier): 3 for 18 or more holes, also 36 (the original returns -1).
// 2. The pro's range (FUN_00422530) at skill 10 and 15, on the 18 hole showcase course.
// 3. The skill screens at 15 (shots at 1080p and 4K under evidence/task-74/).
// 4. With BASE_GOLF_EXE (a build without the change): the same calls; every original value matches.
// Exit 0 when all checks pass; writes evidence/task-74/skills-<rev>.txt.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { connect } from '../../tools/mcp/simgolf/lib/client.js';

const root = path.resolve(import.meta.dirname, '..', '..');
const save = process.argv[2] || path.join(root, 'game', 'Saved Games', 'Showcase Resort.sve');
const base = process.argv[3];
const rev = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const evid = path.join(root, 'evidence', 'task-74');
fs.mkdirSync(evid, { recursive: true });
const lines = [];
const say = (s) => { console.log(s); lines.push(s); };
let failed = 0;
const check = (name, ok, detail = '') => { say(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ' (' + detail + ')' : ''}`); if (!ok) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const HOLES = [5, 6, 9, 10, 17, 18, 19, 36];

async function session(launch, fn) {
  const c = await connect();
  try {
    const g = (await c.call('launch', launch)).json.instance;
    await c.call('load_game', { instance: g, name: save }, { allowError: true });
    await c.call('pause', { instance: g });
    const api = {
      c, g,
      pk: async (a, t, n) => (await c.call('peek', { instance: g, addr: a, type: t, len: n })).json.value,
      poke: (a, t, v) => c.call('poke', { instance: g, addr: a, type: t, value: v }),
      call: async (addr, args) => (await c.call('call_function', { instance: g, addr, args })).json.result | 0,
    };
    // the pro out on the course: the match intro dialog is up (golf's flag 0x4000)
    const f = await api.pk('0x59e7b8', 'u32');
    await api.poke('0x59e7b8', 'u32', (f | 0x4000) >>> 0);
    await c.call('speed', { instance: g, turbo: true });
    await c.call('step', { instance: g, frames: 20 }, { allowError: true });
    return await fn(api);
  } finally {
    await c.call('stop', { instance: 'all' }, { allowError: true });
    await c.close();
  }
}

async function measure(launch, label, shots) {
  return session(launch, async (a) => {
    const out = { tiers: {}, range: {} };
    for (const h of HOLES) out.tiers[h] = await a.call('0x44faf0', [h]);
    const slot = await a.pk('0x5a59f8', 'i32');
    for (const lvl of [10, 15]) {
      for (let i = 0; i < 10; i++) await a.poke('0x' + (0x5a5a04 + i).toString(16), 'u8', lvl);
      for (let i = 0; i < 10; i++) await a.poke('0x' + (0x5795a8 + slot * 256 + i).toString(16), 'u8', lvl);
      await a.poke('0x' + (0x5794ce + slot * 256).toString(16), 'u16', 0x3ff);   // skills in use (as the pro on the course)
      await a.poke('0x' + (0x5794d0 + slot * 256).toString(16), 'u8', 1);
      out.range[lvl] = await a.call('0x422530', [slot]);
      if (shots && lvl === 15) {
        // the dialog showing both golfers' skills, then the in-game card
        await a.c.call('screenshot', { instance: a.g, save_as: path.join(evid, shots + '-dialog.png'), fresh: 0 });
        await a.c.call('screenshot', { instance: a.g, hd: true, save_as: path.join(evid, shots + '-dialog-hd.png') }, { allowError: true });
      }
    }
    say(`${label}: tier by holes ${JSON.stringify(out.tiers)}; range at 10: ${out.range[10]}, at 15: ${out.range[15]}`);
    return out;
  });
}

say(`task-74 skills test, ${new Date().toISOString()}, rev ${rev}, save ${path.basename(save)}`);
const mine = await measure({ env: { SIMGOLF_SEED: '12345' } }, 'this build', 'skills-1080p');
check('tier is 3 at 18 holes and above, 0/1/2 below', mine.tiers[5] === 0 && mine.tiers[9] === 1 && mine.tiers[17] === 2 && mine.tiers[18] === 3 && mine.tiers[19] === 3 && mine.tiers[36] === 3);
check('range grows with the skill (15 beats 10)', mine.range[15] > mine.range[10], `${mine.range[10]} to ${mine.range[15]}`);
check('range stays under golf\'s own clamp of 330 yards', mine.range[15] <= 330);
if (base) {
  const old = await measure({ exe: base, env: { SIMGOLF_SEED: '12345' } }, 'base build', null);
  check('18 holes and below: the same tiers as the original', [5, 6, 9, 10, 17, 18].every((h) => old.tiers[h] === mine.tiers[h]));
  check('the original returns -1 above 18 holes (the bug this card fixes)', old.tiers[19] === -1 && old.tiers[36] === -1);
  check('the pro\'s range is the same as the original at the same skill', old.range[10] === mine.range[10] && old.range[15] === mine.range[15]);
}
fs.writeFileSync(path.join(evid, `skills-${rev}.txt`), lines.join('\n') + '\n');
process.exit(failed ? 1 : 0);

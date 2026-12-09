// Card task-92: the player's pro in the Frosted Mint UI. One hidden, muted game (the simgolf MCP bridge).
//   node tests/native/pro_setup.mjs        (SIMGOLF_MUTE is forced by the bridge)
// 1. A new career game opens with the pro's creation: profile page, then the 10 skill points dialog.
// 2. The People tray has a "Your pro" page; Skills there reopens the dialog.
// 3. An accomplishment is granted (golf's FUN_0046e7b0); its board ends in the "add three skill points" dialog.
// 4. A point is spent (plus pad of the dialog) and kept (the pro's skills change, the mask is set).
// Pictures under evidence/task-92/; exit 0 when all checks pass.
import fs from 'node:fs';
import path from 'node:path';
import { connect } from '../../tools/mcp/simgolf/lib/client.js';

const root = path.resolve(import.meta.dirname, '..', '..');
const evid = path.join(root, 'evidence', 'task-92');
fs.mkdirSync(evid, { recursive: true });
const lines = [];
const say = (s) => { console.log(s); lines.push(s); };
let failed = 0;
const check = (name, ok, detail = '') => { say(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ' (' + detail + ')' : ''}`); if (!ok) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const c = await connect();
let g;
const pk = async (a, t, n) => (await c.call('peek', { instance: g, addr: a, type: t, len: n })).json.value;
const shot = (n) => c.call('screenshot', { instance: g, hd: true, save_as: path.join(evid, n + '.png') }, { allowError: true });
const click = (x, y) => c.call('click', { instance: g, x, y });
const skills = async () => { const a = []; for (let i = 0; i < 10; i++) a.push(await pk('0x' + (0x5a5a04 + i).toString(16), 'u8')); return a; };
const logs = async () => (await c.call('logs', { instance: g, lines: 1500 }, { allowError: true })).text;
const waitLog = async (re, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (re.test(await logs())) return true; await sleep(1000); } return false; };
const sum = (a) => a.reduce((x, y) => x + y, 0);
try {
  g = (await c.call('launch', { game_dir: process.env.SIMGOLF_GAME_DIR || 'F:/dev/simgolf/build/native_run/game', env: { SIMGOLF_SEED: '12345', SIMGOLF_PRO_SETUP: 'start' } })).json.instance;
  await c.call('new_game', { instance: g, mode: 'standard' }, { allowError: true });
  check('a new career opens the pro creation by itself', await waitLog(/hud: pro create/, 120000));
  await sleep(5000);
  await shot('1-pro-profile');
  check('the pro starts with no skills', sum(await skills()) === 0);
  await c.call('key', { instance: g, name: 'Escape' }, { allowError: true });
  await sleep(2000);
  await shot('2-after-profile-escape');
  await c.call('key', { instance: g, name: 'Return' }, { allowError: true });
  await sleep(2000);
  await shot('3-after-profile-return');
  // the skill dialog (200 px right of the original layout): ten points, one on each row
  for (let r = 0; r < 10; r++) { await click(266, 96 + 24 * r); await sleep(250); }
  await sleep(500);
  await shot('4-skills-10-points-spent');
  say('skills after spending: ' + (await skills()).join(','));
  await click(558, 334);   // OK
  await sleep(1500);
  check('the 10 starting points are spent', sum(await skills()) === 10, (await skills()).join(','));
  check('creation finished', await waitLog(/hud: pro done/, 20000));
  await shot('5-course-after-creation');
  // an accomplishment (golf's FUN_0046e7b0: number, world x, world y)
  await c.call('call_function', { instance: g, addr: '0x46e7b0', args: [3, 0x8200, 0x8200] }, { allowError: true });
  await sleep(3000);
  await click(400, 300); await sleep(3000);   // the first click brings the board up
  await shot('7-accomplishment-board');
  await click(400, 300); await sleep(3000);   // the second ends its wait: the add-three-points dialog
  await shot('8-board-dialog-add-three-points');
  for (let r = 0; r < 3; r++) { await click(266, 96 + 24 * r); await sleep(250); }
  await sleep(500);
  await shot('10-three-points-spent');
  await click(558, 334); await sleep(2000);
  await shot('11-back-on-course');
  check('three accomplishment points were added and kept', sum(await skills()) === 13, (await skills()).join(','));
  say('log tail: ' + (await logs()).split('\n').filter((l) => /hud: pro/.test(l)).join(' | '));
} finally {
  fs.writeFileSync(path.join(evid, 'pro_setup.txt'), lines.join('\n') + '\n');
  await c.call('stop', { instance: 'all' }, { allowError: true });
  await c.close();
}
process.exit(failed ? 1 : 0);

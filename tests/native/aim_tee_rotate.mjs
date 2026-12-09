// Card task-115 exploration/test driver. One hidden muted game (simgolf bridge). Loads a save, optionally brings the pro out.
//   node tests/native/aim_tee_rotate.mjs <step>
import fs from 'node:fs';
import path from 'node:path';
import { connect } from '../../tools/mcp/simgolf/lib/client.js';
const root = path.resolve(import.meta.dirname, '..', '..');
const ev = path.join(root, 'evidence', 'task-115');
fs.mkdirSync(ev, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const c = await connect();
const tag = process.env.T115_TAG ? process.env.T115_TAG + '-' : '';
let g;
const shot = (n) => c.call('screenshot', { instance: g, hd: true, save_as: path.join(ev, tag + n + '.png') }, { allowError: true });
const logs = async () => (await c.call('logs', { instance: g, lines: 3000 }, { allowError: true })).text;
const pk = async (a, t) => (await c.call('peek', { instance: g, addr: a, type: t })).json.value;
const wclick = (x, y) => c.call('window_click', { instance: g, x, y });
const wmove = (x, y) => c.call('window_move', { instance: g, x, y });
try {
  g = (await c.call('launch', { game_dir: 'F:/dev/simgolf/build/native_run/game', env: { SIMGOLF_SEED: '12345', SIMGOLF_PRO_SETUP: 'original', SIMGOLF_AIM_LOG: '1', SIMGOLF_DISPLAY: 'display=windowed;window=1920x1080' } })).json.instance;
  console.log(JSON.stringify(await c.call('load_game', { instance: g, name: process.env.SAVE || 'F:/dev/simgolf/game/Saved Games/Showcase Resort.sve' }, { allowError: true })).slice(0, 300));
  await sleep(8000);
  await shot('explore-0-loaded');
  // skills so the pro is ready (golf's gate), then a practice round with golf's own flag
  for (let i = 0; i < 10; i++) await c.call('poke', { instance: g, addr: '0x' + (0x5a5a04 + i).toString(16), type: 'u8', value: 1 });
  await c.call('poke', { instance: g, addr: '0x4c2c9c', type: 'u16', value: 0x3ff });
  const fl = await pk('0x59e7b8', 'u32');
  await c.call('poke', { instance: g, addr: '0x59e7b8', type: 'u32', value: ((fl & ~0x2000) | 0x4000) >>> 0 });
  await sleep(12000);
  await shot('explore-1-practice');
  console.log('pro slot', await pk('0x5a59f8', 'i32'), 'mode', await pk('0x567afc', 'i32'), 'shot', await pk('0x58f330', 'i32'));
  for (const [nm, v] of [['straight', 0], ['fade', -1], ['draw', 1], ['high', 3], ['low', 4]]) {
    await c.call('poke', { instance: g, addr: '0x58f330', type: 'i32', value: v });
    await wmove(1100, 420); await sleep(700); await wmove(1120, 430); await sleep(900);
    await shot('explore-2-' + nm);
  }
  console.log((await logs()).split('
').filter((l) => /aim|ui:/.test(l)).slice(-6).join('
'));
} finally {
  await c.call('stop', { instance: g }, { allowError: true });
}
process.exit(0);

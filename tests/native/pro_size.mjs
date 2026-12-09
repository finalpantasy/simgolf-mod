// Card task-119 (tester F27): the player's pro (Gary Golf) drawn much smaller than the other golfers.
//   node tests/native/pro_size.mjs       (one hidden, muted game; run inside the game lock)
// Loads Showcase Resort, sends the pro out on a Practice Round (golf's own flag), puts the camera on him and takes
// pictures; logs his record and a few other golfers' records so their sprite data can be compared.
import fs from 'node:fs';
import path from 'node:path';
import { connect } from '../../tools/mcp/simgolf/lib/client.js';
const root = path.resolve(import.meta.dirname, '..', '..');
const ev = path.join(root, 'evidence', 'task-119');
fs.mkdirSync(ev, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const c = await connect();
const tag = process.env.T119_TAG ? process.env.T119_TAG + '-' : '';
let g, checks = 0;
const shot = (n) => c.call('screenshot', { instance: g, hd: true, save_as: path.join(ev, tag + n + '.png') }, { allowError: true });
const pk = async (a, t) => (await c.call('peek', { instance: g, addr: a, type: t })).json.value;
const po = (a, t, v) => c.call('poke', { instance: g, addr: a, type: t, value: v });
const hex = (n) => '0x' + n.toString(16);
try {
  g = (await c.call('launch', { mods: process.env.T119_INI ? process.env.T119_INI.split('|').join('\n') + '\n' : undefined,
    env: { SIMGOLF_PRO_SETUP: 'original', SIMGOLF_DIALOGS: 'frosted_mint', SIMGOLF_REPORTS_LOG: '1', SIMGOLF_DISPLAY: 'display=windowed;window=1920x1080' } })).json.instance;
  await c.call('load_game', { instance: g, name: process.env.SAVE || 'F:/dev/simgolf/game/Saved Games/Showcase Resort.sve' }, { allowError: true });
  await sleep(5000);
  for (let i = 0; i < 10; i++) await po(hex(0x5a5a04 + i), 'u8', 1);
  await po('0x4c2c9c', 'u16', 0x3ff);
  if (process.env.T119_CHILD) { const lk = await pk('0x4d60b4', 'i32'); await po('0x4d60b4', 'i32', (lk | 8 | 0x80) >>> 0); console.log('pro look dword set to', await pk('0x4d60b4', 'i32')); }
  if (process.env.T119_PAGE) {   // the pro's profile page: People > Your pro > Profile
    const wc = (x, y) => c.call('window_click', { instance: g, x, y });
    await wc(36, 1044); await sleep(900); await wc(196, 1044); await sleep(1200); await wc(225, 939); await sleep(1200);
    await shot('page-0-tray');
    await wc(+process.env.T119_PAGE, 980); await sleep(8000);
    await shot('page-1-profile');
    const lay = (await c.call('logs', { instance: g, lines: 2000 }, { allowError: true })).text.split(String.fromCharCode(10)).filter((l) => /layout kind 30 /.test(l)).pop() || '';
    const before = await pk('0x4d60b4', 'i32');
    console.log('look dword before', before);
    const m = / look2 (\d+),(\d+)/.exec(lay);
    console.log('page layout', lay.slice(0, 160), 'adult chip', m && m[0]); console.log((await c.call('logs', { instance: g, lines: 2000 }, { allowError: true })).text.split(String.fromCharCode(10)).filter((l) => /reports|hud: pro/.test(l)).slice(-8).join(' || '));
    if (!m) throw new Error('native adult/child control is missing');
    await wc(+m[1], +m[2]); await sleep(1500); await shot('page-2-child-clicked');
    const after = await pk('0x4d60b4', 'i32');
    const toggled = (after & 8) === ((before & 8) ^ 8); checks++;
    console.log((toggled ? 'PASS' : 'FAIL') + ': the adult/child control toggles the original child flag');
    if (!toggled) throw new Error('adult/child control did not toggle the child flag');
  } else {
  const fl = await pk('0x59e7b8', 'u32');
  await po('0x59e7b8', 'u32', ((fl & ~0x2000) | 0x4000) >>> 0);
  let slot = -1;
  for (let t = 0; t < 40 && slot < 0; t++) { await sleep(500); slot = await pk('0x5a59f8', 'i32'); }
  console.log('pro slot', slot);
  if (slot >= 0) {
    await sleep(6000);
    const rec = 0x5794b8 + slot * 0x100;
    const px = await pk(hex(rec), 'i32'), py = await pk(hex(rec + 4), 'i32');
    await po('0x4c2ba0', 'i32', px >> 10); await po('0x4c2ba4', 'i32', py >> 10);
    await sleep(2500);
    await shot('pro-1');
    await sleep(3000);
    await shot('pro-2');
    const info = async (s) => {
      const r = 0x5794b8 + s * 0x100;
      const prof = (await pk(hex(r + 0xb6), 'i16'));
      const pa = 0x4d6088 + prof * 0x230;
      return { slot: s, prof, x: await pk(hex(r), 'i32') >> 10, y: await pk(hex(r + 4), 'i32') >> 10, d0: await pk(hex(r + 0x18), 'u8'), d1: await pk(hex(r + 0x19), 'u8'),
        p23: await pk(hex(pa + 0x23), 'u8'), p2c: await pk(hex(pa + 0x2c), 'i32'), male: (await c.call('call_function', { instance: g, addr: '0x46c940', args: [s] })).json.result };
    };
    const me = await info(slot);
    const t = (await c.call('tile_to_screen', { instance: g, tx: me.x, ty: me.y }, { allowError: true })).json;
    console.log('pro', JSON.stringify(me), 'screen', JSON.stringify(t && t.screen));
    let shown = 0;
    for (let s = 0; s < 152 && shown < 6; s++) {
      if (s === slot) continue;
      const hole = await pk(hex(0x5794b8 + s * 0x100 + 0x21), 'u8');
      if (hole === 0 || hole === 255) continue;
      console.log('golfer', JSON.stringify(await info(s)));
      shown++;
    }
  }
  }
} finally {
  await c.call('stop', { instance: g }, { allowError: true });
  await c.close();
}
if (checks !== 1) throw new Error('pro_size: required measured interaction was not exercised');
console.log('PASS: 1 required pro_size check');

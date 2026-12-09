// Card task-119 (tester F26): the white tee-to-cup guide while a hole is built. Sandbox, hidden and muted.
//   node tests/native/tee_line.mjs        (one game; run inside the game lock)
// Places a tee with golf's Green and tee tool, hovers a green spot and takes pictures; logs the tile centres of
// the tee and the hovered tile (golf's own tile-to-screen cache) so the line's ends can be measured.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { connect } from '../../tools/mcp/simgolf/lib/client.js';
// the screenshot tool's PNG (8-bit RGB, filter 0 rows: tools/mcp/simgolf/lib/png.js)
function decodePng(buf) {
  let p = 8, w = 0, h = 0;
  const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString('ascii', p + 4, p + 8);
    if (type === 'IHDR') w = buf.readUInt32BE(p + 8), h = buf.readUInt32BE(p + 12);
    if (type === 'IDAT') idat.push(buf.subarray(p + 8, p + 8 + len));
    p += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const px = (x, y) => { const k = y * (w * 3 + 1) + 1 + x * 3; return [raw[k], raw[k + 1], raw[k + 2]]; };
  return { w, h, px };
}
// distance (window px) from p to the nearest white route pixel within r px
function nearestWhite(img, p, r) {
  let best = 1e9;
  for (let y = Math.max(0, Math.round(p[1] - r)); y <= Math.min(img.h - 1, p[1] + r); y++)
    for (let x = Math.max(0, Math.round(p[0] - r)); x <= Math.min(img.w - 1, p[0] + r); x++) {
      const [R, G, B] = img.px(x, y);
      if (R > 225 && G > 225 && B > 225) best = Math.min(best, Math.hypot(x - p[0], y - p[1]));
    }
  return best;
}
const root = path.resolve(import.meta.dirname, '..', '..');
const ev = path.join(root, 'evidence', 'task-119');
fs.mkdirSync(ev, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const c = await connect();
const tag = process.env.T119_TAG ? process.env.T119_TAG + '-' : '';
let g, checks = 0;
const shot = (n) => c.call('screenshot', { instance: g, hd: true, save_as: path.join(ev, tag + n + '.png') }, { allowError: true });
const pk = async (a, t) => (await c.call('peek', { instance: g, addr: a, type: t })).json.value;
const t2s = async (tx, ty) => ((await c.call('tile_to_screen', { instance: g, tx, ty }, { allowError: true })).json || {}).screen;
try {
  g = (await c.call('launch', { mods: process.env.T119_INI ? process.env.T119_INI.split('|').join('\n') + '\n' : undefined,
    env: { SIMGOLF_PRO_SETUP: 'original', SIMGOLF_DISPLAY: 'display=windowed;window=1920x1080' } })).json.instance;
  console.log((await c.call('new_game', { instance: g, mode: 'sandbox' }, { allowError: true })).text.slice(0, 200));
  await sleep(4000);
  await shot('0-course');
  // the camera tile: build around it
  const cx = await pk('0x4c2ba0', 'i32'), cy = await pk('0x4c2ba4', 'i32');
  console.log('camera tile', cx, cy, 'next hole', await pk('0x5685f0', 'i32'));
  const wclick = (x, y) => c.call('window_click', { instance: g, x, y });
  await wclick(36, 1044); await sleep(900); await wclick(76, 1044); await sleep(1200);
  await shot('0b-course-tray');
  if (process.env.T119_TILE) { const [x, y] = process.env.T119_TILE.split(',').map(Number); await wclick(x, y); await sleep(1200); }
  console.log('course tool', await pk('0x4c2848', 'i32'));
  const tee = [cx - 4, cy + 2];
  await c.call('click_tiles', { instance: g, tiles: [tee], fill: false, verify: false }, { allowError: true });
  await sleep(1500);
  const h = await pk('0x5685f0', 'i32');
  console.log('after tee: course tool', await pk('0x4c2848', 'i32'), 'hole', h, 'tee', await pk('0x' + (0x575ab8 + h * 0x208).toString(16), 'i32'), await pk('0x' + (0x575abc + h * 0x208).toString(16), 'i32'));
  for (let k = 0; k < 3 && (await pk('0x4c2848', 'i32')) !== 1; k++) {   // the green tool (second tile of Holes)
    await wclick(104, 980); await sleep(1200);
    if ((await pk('0x4c2848', 'i32')) === 1) break;
    await wclick(76, 1044); await sleep(1200);
  }
  console.log('green tool', await pk('0x4c2848', 'i32'));
  const green = [cx + 4, cy - 2];
  const gs = await t2s(green[0], green[1]);
  if (gs) {
    const k = 1.5;   // window px per canvas px at 1920x1080 (canvas 1280x720)
    await c.call('window_move', { instance: g, x: Math.round(gs[0] * k) - 30, y: Math.round(gs[1] * k) });
    await sleep(400);
    await c.call('window_move', { instance: g, x: Math.round(gs[0] * k), y: Math.round(gs[1] * k) });
    await sleep(1200);
  }
  const ts = await t2s(tee[0], tee[1]);
  console.log('tee tile', tee, 'screen', JSON.stringify(ts), 'green tile', green, 'screen', JSON.stringify(gs), 'hover', await pk('0x543d08', 'i32'), await pk('0x543d0c', 'i32'));
  await shot('1-tee-placed-hover-green');
  await c.call('click_tiles', { instance: g, tiles: [green], fill: false, verify: false }, { allowError: true });
  await sleep(2000);
  await shot('2-green-placed');
  await sleep(4000);
  await shot('3-green-placed-4s');
  await c.call('window_move', { instance: g, x: 1500, y: 300 }); await sleep(1500);
  await shot('4-mouse-moved');
  {
    const img = decodePng(fs.readFileSync(path.join(ev, tag + '4-mouse-moved.png')));
    const k = 1.5, teeW = [ts[0] * k, ts[1] * k], cupW = [gs[0] * k, gs[1] * k];
    const dt = nearestWhite(img, teeW, 30), dc = nearestWhite(img, cupW, 30);
    console.log(`route: tee centre ${teeW.map(Math.round)} nearest white ${dt.toFixed(1)} px; cup ${cupW.map(Math.round)} nearest white ${dc.toFixed(1)} px`);
    checks++;
    const ok = dt <= 2.5 && dc <= 2.5;
    console.log((ok ? 'PASS' : 'FAIL') + ': the white route starts on the tee centre and ends on the cup (within 2.5 px)');
    if (!ok) throw new Error('tee route misses its required centres');
  }
  console.log('measure start', await pk('0x822d8c', 'i32'), await pk('0x822d90', 'i32'), 'mode', await pk('0x567afc', 'i32'));
  console.log('after green: hole', await pk('0x5685f0', 'i32'), 'course tool', await pk('0x4c2848', 'i32'));
  if (process.env.T119_DBG) console.log((await c.call('logs', { instance: g, lines: 2000 }, { allowError: true })).text.split(String.fromCharCode(10)).filter((l) => /dbgline/.test(l)).join(' | '));
} finally {
  await c.call('stop', { instance: g }, { allowError: true });
  await c.close();
}
if (checks !== 1) throw new Error('tee_line: required measured interaction was not exercised');
console.log('PASS: 1 required tee_line check');

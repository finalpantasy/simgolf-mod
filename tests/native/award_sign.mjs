// Card task-119 (tester F30): the Top 100 / best hole marker at a tee drawn as a dark silhouette.
//   node tests/native/award_sign.mjs     (one hidden, muted game per art setting; run inside the game lock)
// Golf draws each hole's number plaque at its tee from the cells at 0x58a538 (FUN_0040f5c0, after the tee markers):
// row 0 for an ordinary hole, rows +18 and +36 for the two award flags (hole flags 0x575cb0 bits 0 and 1). The test
// sets the flags on holes 1 and 2 of Showcase Resort, puts the camera on each tee and takes pictures, and measures
// how bright the plaque is next to the plain one of hole 3.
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
    env: { SIMGOLF_PRO_SETUP: 'original', SIMGOLF_DISPLAY: 'display=windowed;window=1920x1080' } })).json.instance;
  await c.call('load_game', { instance: g, name: process.env.SAVE || 'F:/dev/simgolf/game/Saved Games/Showcase Resort.sve' }, { allowError: true });
  await sleep(5000);
  for (const [hole, bit] of [[1, 1], [2, 2], [3, 0]]) {
    const f = hex(0x575cb0 + hole * 0x208);
    const was = await pk(f, 'u8');
    await po(f, 'u8', (was & ~3) | bit);
    const tx = await pk(hex(0x575ab8 + hole * 0x208), 'i32'), ty = await pk(hex(0x575abc + hole * 0x208), 'i32');
    await po('0x4c2ba0', 'i32', tx); await po('0x4c2ba4', 'i32', ty);
    await sleep(1500);
    const t = (await c.call('tile_to_screen', { instance: g, tx, ty }, { allowError: true })).json;
    console.log(`hole ${hole} flags ${was} -> ${(was & ~3) | bit}, tee ${tx},${ty} screen ${JSON.stringify(t && t.screen)}`);
    await shot(`award-hole${hole}-bit${bit}`);
    if (hole === 2 && t && t.screen) {   // the gold plaque of a Top 100 hole stands just above its tee: not a dark shape
      const img = decodePng(fs.readFileSync(path.join(ev, tag + `award-hole${hole}-bit${bit}.png`)));
      const cx = Math.round(t.screen[0] * 1.5), cy = Math.round(t.screen[1] * 1.5);
      let sum = 0, n = 0;
      for (let y = cy - 22; y < cy + 3; y++) for (let x = cx - 13; x < cx + 12; x++) { const [R, G, B] = img.px(x, y); sum += 0.299 * R + 0.587 * G + 0.114 * B; n++; }
      const lum = sum / n;
      checks++;
      console.log(`${lum > 105 ? 'PASS' : 'FAIL'}: the award plaque at hole 2 is drawn in colour (mean brightness ${lum.toFixed(1)}, a dark silhouette is about 85)`);
      if (lum <= 105) throw new Error('award plaque is still a dark silhouette');
    }
  }
} finally {
  await c.call('stop', { instance: g }, { allowError: true });
  await c.close();
}
if (checks !== 1) throw new Error('award_sign: required measured interaction was not exercised');
console.log('PASS: 1 required award_sign check');

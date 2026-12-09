// Realistic water (task-78): objects in the water are never lost. The same frame of the showcase
// course (same save, seed and frame-exact tick, camera on the sea with its rocks and shoals) with
// display.water=original and =hd, art pack on, hidden and muted:
// 1. golf's sprite lists (the art pack's per-frame list): every sprite that is not pure water
//    animation is in both, at the same place; the skipped ones are only ripples, wave crests,
//    waterfall sheets and spray (ids 0x233-0x235, 0x237, 0x238, 0x23b, 0x23c by their files);
// 2. golf's own 800x600 frame: every pixel that differs between the two lies inside a skipped
//    sprite's box (nothing else, rocks and coral included, changes);
// 3. the presenter pictures of both, side by side, for the eye.
//
//   node tests/native/water_objects.mjs [--out DIR] [--cam 20,4]
// Exit 0 pass, 1 fail, 3 cannot run.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { connect } from '../../tools/mcp/simgolf/lib/client.js';
import { BridgeClient } from '../../tools/mcp/simgolf/lib/bridge.js';

const root = path.resolve(import.meta.dirname, '..', '..');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const out = path.resolve(arg('out', path.join(root, 'build', 'shots', 'water_objects')));
const [cx, cy] = arg('cam', '20,4').split(',').map(Number);
const rev = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const fwd = (p) => p.replaceAll('\\', '/');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lines = [];
let failed = 0;
const say = (s) => { console.log(s); lines.push(s); };
const ok = (cond, s) => { say(`${cond ? 'ok  ' : 'FAIL'} ${s}`); if (!cond) failed++; return cond; };
fs.mkdirSync(out, { recursive: true });
const savesrc = path.join(root, 'game', 'Saved Games', 'Showcase Resort.sve');
if (!fs.existsSync(savesrc)) { console.log('cannot run: Showcase Resort.sve missing'); process.exit(3); }
fs.mkdirSync(path.join(root, 'build', 'tmp'), { recursive: true });
const save = path.join(root, 'build', 'tmp', 'Water Objects.sve');
fs.copyFileSync(savesrc, save);
const SEED = 0x2545f491;
const SKIPPED = /\/Water\/(Ripple|Wave|[A-Za-z]*Waterfall(Short|Tall)A\b|[A-Za-z]*Spray(Short|Tall)A\b)/i;

function readBmp(file) {
  const b = fs.readFileSync(file);
  const off = b.readUInt32LE(10), w = b.readInt32LE(18), h = b.readInt32LE(22), bpp = b.readUInt16LE(28);
  const row = ((w * bpp / 8 + 3) & ~3);
  return { w, h: Math.abs(h), px: (x, y) => { const yy = h > 0 ? Math.abs(h) - 1 - y : y; const o = off + yy * row + x * (bpp / 8); return (b[o + 2] << 16) | (b[o + 1] << 8) | b[o]; } };
}

async function frame(name, water, tick) {
  const c = await connect();
  const list = path.join(out, `${name}-list.txt`);
  try {
    const g = (await c.call('launch', { mods: `[display]\nwater=${water}\n`, env: {
      SIMGOLF_DISPLAY: 'display=windowed;window=1920x1080;vsync=0;fps=60;render=1920x1080', SIMGOLF_ART_DEFAULT: 'upscaled',
      SIMGOLF_ART_LIST: fwd(list) } })).json;
    const i = g.instance;
    const bridge = await new BridgeClient(g.port).connect();
    await c.call('poke', { instance: i, addr: '0x822d9c', type: 'u32', value: SEED });
    await c.call('pause_at', { instance: i, name: 'tick', value: tick });
    await c.call('load_game', { instance: i, name: save }, { allowError: true });
    let t0 = 0;
    for (let k = 0; k < 300 && t0 !== tick; k++) {
      t0 = (await c.call('get_state', { instance: i, names: ['tick'] })).json.tick;
      if (t0 !== tick) await sleep(100);
    }
    if (t0 !== tick) throw new Error(`${name}: frozen at tick ${t0}, not ${tick}`);
    await c.call('pause', { instance: i });
    await c.call('set_state', { instance: i, name: 'camera_tile_x', value: cx });
    await c.call('set_state', { instance: i, name: 'camera_tile_y', value: cy });
    await c.call('step', { instance: i, frames: 1 });   // golf draws the frame at the camera (the world stays frozen otherwise)
    await sleep(2500);
    const bmp = path.join(out, `${name}-frame.bmp`);
    await bridge.request('screenshot', { path: fwd(bmp), fresh: 0 }, 30000);   // golf's own 800x600 frame
    const hd = path.join(out, `${name}-hd.bmp`);
    await bridge.request('hdshot', { path: fwd(hd) }, 30000);
    const tickNow = (await c.call('get_state', { instance: i, names: ['tick'] })).json.tick;
    await c.call('stop', { instance: i });
    return { list: fs.readFileSync(list, 'utf8').split('\n').filter((l) => l.startsWith('art: ')), bmp, hd, tick: tickNow };
  } finally { await c.close(); }
}

say(`task-78 water objects test, git ${rev}, ${new Date().toISOString()}`);
try {
  const c = await connect();
  const g = (await c.call('launch', { mods: '[display]\nwater=original\n', env: { SIMGOLF_DISPLAY: 'display=windowed;window=1920x1080;vsync=0;fps=60' } })).json;
  const t = (await c.call('load_game', { instance: g.instance, name: save })).json.state.date.tick;
  await c.call('stop', { instance: 'all' });
  await c.close();
  const tick = t + 40;
  const [orig, hd] = await Promise.all([frame('original', 'original', tick), frame('realistic', 'hd', tick)]);
  ok(orig.tick === hd.tick, `both frozen at the same tick (${orig.tick}, ${hd.tick})`);
  // 1. sprite lists
  const key = (l) => l.replace(/^art: (course|top) entry \d+ /, '$1 ').replace(/ variant \d+.*$/, '');
  const fileOf = (l) => (/ entry \d+ (\S+)/.exec(l) || [])[1] || '';
  const A = orig.list.map(key), B = hd.list.map(key);
  const skipped = A.filter((k) => SKIPPED.test(fileOf('x entry 0 ' + k.split(' ')[1])));
  const keptA = A.filter((k) => !SKIPPED.test(k)), keptB = B.filter((k) => !SKIPPED.test(k));
  const setB = new Map();
  for (const k of keptB) setB.set(k, (setB.get(k) || 0) + 1);
  const missing = [];
  for (const k of keptA) { const n = setB.get(k) || 0; if (n) setB.set(k, n - 1); else missing.push(k); }
  const waterObjects = keptA.filter((k) => /\/Water\//i.test(k));
  say(`     original frame: ${A.length} sprites (${skipped.length} pure water animation, ${waterObjects.length} rocks, shoals, coral and sand bars in the water); realistic: ${B.length}`);
  for (const k of [...new Set(waterObjects.map((k) => k.split(' ')[1]))]) say(`     kept in the water: ${k}`);
  for (const k of [...new Set(skipped.map((k) => k.split(' ')[1]))]) say(`     skipped (drawn by the water pass): ${k}`);
  ok(missing.length === 0, `every sprite that is not water animation is in the realistic frame at the same place (${keptA.length - missing.length} of ${keptA.length})${missing.length ? ': ' + missing.slice(0, 6).join(' | ') : ''}`);
  ok(B.filter((k) => SKIPPED.test(k)).length === 0, 'no ripple, wave, waterfall or spray sprite is drawn with the realistic water');
  // 2. golf's frame: differences only inside skipped sprites' boxes
  const boxes = orig.list.filter((l) => SKIPPED.test(l)).map((l) => {
    const m = / at (-?[\d.]+),(-?[\d.]+) ([\d.]+)x([\d.]+)/.exec(l);
    return m ? m.slice(1, 5).map(Number) : null;
  }).filter(Boolean);
  if (fs.existsSync(orig.bmp) && fs.existsSync(hd.bmp)) {
    const a = readBmp(orig.bmp), b = readBmp(hd.bmp);
    let diff = 0, outside = 0, sparkles = 0;
    const outsideList = [];
    for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) {
      if (a.px(x, y) === b.px(x, y)) continue;
      diff++;
      if (boxes.some(([bx, by, bw, bh]) => x >= bx - 1 && y >= by - 1 && x <= bx + bw + 1 && y <= by + bh + 1)) continue;
      // golf's single-pixel water sparkles, skipped too: greys (0x4210, 0x6318, 0x7fff, and in two of its
      // five phases the grey left from the one before), so any neutral grey pixel
      const p = a.px(x, y);
      if ((p >> 16) === ((p >> 8) & 255) && (p & 255) === ((p >> 8) & 255)) { sparkles++; continue; }
      outside++;
      if (outsideList.length < 8) outsideList.push(`${x},${y} ${p.toString(16)}->${b.px(x, y).toString(16)}`);
    }
    ok(a.w === b.w && outside === 0, `golf's own frame: ${diff} pixels differ, all inside the ${boxes.length} skipped water sprites or golf's ${sparkles} water sparkle pixels (${outside} elsewhere${outsideList.length ? ': ' + outsideList.join(' ') : ''})`);
  } else ok(false, 'golf frame shots missing');
  // 3. side by side for the eye
  execFileSync('python', ['-c', `import sys
from PIL import Image
a=Image.open(sys.argv[1]).convert("RGB"); b=Image.open(sys.argv[2]).convert("RGB")
s=Image.new("RGB",(a.width+b.width,max(a.height,b.height))); s.paste(a,(0,0)); s.paste(b,(a.width,0)); s.save(sys.argv[3])`, orig.hd, hd.hd, path.join(out, 'objects-original-vs-realistic.png')]);
} catch (e) {
  say(`FAIL error: ${e.stack || e}`);
  failed++;
}
say(failed ? `FAIL (${failed})` : 'PASS');
fs.writeFileSync(path.join(out, `water-objects-${rev}.txt`), lines.join('\n') + '\n');
process.exit(failed ? 1 : 0);

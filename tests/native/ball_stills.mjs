// Stills of the round HD golf ball at 1080p and 4K (task-41): the picture on screen (presenter
// canvas, native terrain, round ball, HUD) with a ball in flight and balls at rest, plus 8x
// crops around them. Hidden desktop, muted. PNGs go to evidence/ (gitignored media).
//
//   node tests/native/ball_stills.mjs [save name]
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { connect } from '../../tools/mcp/simgolf/lib/client.js';
import { BridgeClient } from '../../tools/mcp/simgolf/lib/bridge.js';

const root = path.resolve(import.meta.dirname, '..', '..');
const rev = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const saveName = process.argv[2] || "Ocean's Edge 12 June 2001.sve";
const save = path.join(root, 'game', 'Saved Games', saveName);
const out = path.join(root, 'build', 'shots', 'ballstills');
fs.mkdirSync(out, { recursive: true });
fs.mkdirSync(path.join(root, 'evidence'), { recursive: true });
const fwd = (p) => p.replaceAll('\\', '/');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const crop = `
import sys
from PIL import Image
src, dst, x0, y0, x1, y1, sc = sys.argv[1], sys.argv[2], *map(int, sys.argv[3:8])
im = Image.open(src).convert('RGB')
if x1 > 0:
    im = im.crop((max(0, x0), max(0, y0), min(im.width, x1), min(im.height, y1)))
if sc != 1:
    im = im.resize((im.width * sc, im.height * sc), Image.NEAREST)
im.save(dst)
`;
const cropPy = path.join(root, 'build', 'tmp', 'ball_crop.py');
fs.writeFileSync(cropPy, crop);
const png = (bmp, dst, box = [0, 0, 0, 0], sc = 1) => execFileSync('python', [cropPy, bmp, dst, ...box.map((v) => String(Math.round(v))), String(sc)]);

for (const [label, display, k] of [['1080p', 'display=windowed;window=1920x1080;vsync=0;fps=120', 1.5], ['4k', 'display=windowed;window=1920x1080;vsync=0;fps=60;render=3840x2160', 3]]) {
  const logf = path.join(root, 'build', 'tmp', `ball_stills_${label}.csv`);
  fs.rmSync(logf, { force: true });
  const c = await connect();
  try {
    const g = (await c.call('launch', { env: { SIMGOLF_DISPLAY: display, SIMGOLF_BALL_LOG: fwd(logf) } })).json;
    const bridge = await new BridgeClient(g.port).connect();
    await c.call('load_game', { instance: g.instance, name: save }, { allowError: true });
    let done = false;
    const t0 = Date.now();
    while (!done && Date.now() - t0 < 90000) {
      const z = (await bridge.request('peek', { addr: '0x579594', type: 'i32', count: 152, stride: 256 })).value;
      const hi = z.findIndex((v) => v > 200);
      if (hi < 0) { await sleep(100); continue; }
      await bridge.request('pause');
      await sleep(900);
      const bmp = path.join(out, `${label}.bmp`);
      await bridge.request('hdshot', { path: fwd(bmp) });
      const rows = fs.readFileSync(logf, 'utf8').split('\n').filter((l) => l.startsWith('G,')).map((l) => l.split(','));
      const lastFrame = Math.max(...rows.map((f) => Number(f[1])));
      const balls = rows.filter((f) => Number(f[1]) === lastFrame).map((f) => ({ slot: Number(f[3]), z: Number(f[7]), gx: Number(f[8]), gy: Number(f[9]), lift: Number(f[10]) }));
      const fly = balls.find((b) => b.slot === hi) || balls.find((b) => b.z > 100);
      png(bmp, path.join(root, 'evidence', `task-41-${label}-full-${rev}.png`));
      const h = 44 * k / 1.5;
      if (fly) {
        const cx = Math.round(fly.gx * k), cy = Math.round((fly.gy - fly.lift) * k);
        png(bmp, path.join(root, 'evidence', `task-41-${label}-flight-${rev}.png`), [cx - h, cy - h * 0.6, cx + h, cy + h * 1.9], 8);
        console.log(label, 'flight slot', fly.slot, 'ground', fly.gx, fly.gy, 'lift', fly.lift);
      }
      const rest = balls.find((b) => b.z === 0 && b.slot !== (fly ? fly.slot : -1));
      if (rest) {
        const cx = Math.round(rest.gx * k), cy = Math.round(rest.gy * k);
        png(bmp, path.join(root, 'evidence', `task-41-${label}-rest-${rev}.png`), [cx - h, cy - h * 0.8, cx + h, cy + h * 0.8], 8);
        console.log(label, 'rest slot', rest.slot, 'at', rest.gx, rest.gy);
      }
      // the game's other zooms (x zooms out): the ball at rest, drawn at the size that zoom gets
      if (label === '1080p') {
        for (const zoom of [2, 1]) {
          await bridge.request('resume');
          await bridge.request('poke', { addr: '0x822b9c', type: 'i32', value: 120 });
          await sleep(1500);
          await bridge.request('pause');
          await sleep(900);
          const zb = path.join(out, `${label}-zoom${zoom}.bmp`);
          await bridge.request('hdshot', { path: fwd(zb) });
          const zr = fs.readFileSync(logf, 'utf8').split('\n').filter((l) => l.startsWith('G,')).map((l) => l.split(','));
          const zl = Math.max(...zr.map((f) => Number(f[1])));
          const zballs = zr.filter((f) => Number(f[1]) === zl).map((f) => ({ slot: Number(f[3]), z: Number(f[7]), gx: Number(f[8]), gy: Number(f[9]) }));
          const zrest = zballs.find((b) => b.z === 0);
          if (zrest) {
            const cx = Math.round(zrest.gx * k), cy = Math.round(zrest.gy * k);
            png(zb, path.join(root, 'evidence', `task-41-${label}-zoom${zoom}-rest-${rev}.png`), [cx - h, cy - h * 0.8, cx + h, cy + h * 0.8], 8);
            console.log(label, 'zoom', zoom, 'rest slot', zrest.slot, 'at', zrest.gx, zrest.gy);
          }
        }
      }
      done = true;
    }
    bridge.close();
    await c.call('stop', { instance: 'all' });
    if (!done) console.log(label, 'no ball in flight found');
  } finally { await c.close(); }
}

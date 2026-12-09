// task-112 bug 3 (exploration + test): does pausing change how anything looks? Showcase Resort, HD art on,
// hidden desktop, muted. Takes the same view running and paused and compares the pictures.
//   node tests/native/hud_bugs_pause.mjs <shots-dir> [display]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const lib = (f) => import(pathToFileURL(path.join(root, 'tools/mcp/simgolf/lib', f)).href);
const { Instances } = await lib('instances.js');
const { Symbols } = await lib('symbols.js');
const { UI } = await lib('ui.js');
const { bmpToPng, readBmp } = await lib('png.js');
const shotsDir = process.argv[2] || path.join(root, 'build/shots/hud_bugs_pause');
const ART = process.env.SIMGOLF_ART_DIR || 'F:/dev/simgolf/art_local/upscaled';
const display = process.argv[3] || `display=windowed;window=1920x1080;art_dir=${ART};art=upscaled`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) fails++; };
fs.mkdirSync(shotsDir, { recursive: true });
const save = path.join(root, 'game', 'Saved Games', 'Showcase Resort.sve');
const instances = new Instances(root);
const inst = await instances.launch({ env: { SIMGOLF_DISPLAY: display } });
const B = inst.bridge;
try {
  await instances.waitTitle(inst);
  const ui = new UI(inst, new Symbols(path.join(root, 'data', 'symbols.json')));
  await ui.load(save);
  await sleep(8000);
  const shot = async (name) => {
    const bmp = path.resolve(shotsDir, name + '.bmp').replaceAll('\\', '/');
    await B.request('hdshot', { path: bmp });
    const buf = fs.readFileSync(bmp);
    fs.writeFileSync(path.join(shotsDir, name + '.png'), bmpToPng(buf));
    fs.rmSync(bmp);
    return readBmp(buf);
  };
  const cmp = (a, b, cell = 120) => {   // differing pixels per cell
    const out = [];
    for (let cy = 0; cy < a.height; cy += cell)
      for (let cx = 0; cx < a.width; cx += cell) {
        let d = 0, n = 0;
        for (let y = cy; y < Math.min(cy + cell, a.height); y += 2)
          for (let x = cx; x < Math.min(cx + cell, a.width); x += 2) {
            const o = (y * a.width + x) * 3;
            n++;
            if (Math.abs(a.rgb[o] - b.rgb[o]) + Math.abs(a.rgb[o + 1] - b.rgb[o + 1]) + Math.abs(a.rgb[o + 2] - b.rgb[o + 2]) > 24) d++;
          }
        out.push({ cx, cy, share: d / n });
      }
    return out;
  };
  const total = (c) => c.reduce((s, v) => s + v.share, 0) / c.length;
  const r0 = await shot('run0'); await sleep(400); const r1 = await shot('run1');
  await B.request('wclick', { x: 1808, y: 34 });   // pause (HUD)
  await sleep(2500);
  const p0 = await shot('paused0'); await sleep(400); const p1 = await shot('paused1');
  await B.request('wclick', { x: 1764, y: 34 });   // play
  await sleep(2500);
  const u0 = await shot('resumed0');
  // the P key (the game's own pause), and the Options page (F12), which pauses the game while it is open
  await B.request('key', { name: 'p' });
  await sleep(2500);
  const k0 = await shot('key_paused0');
  await B.request('key', { name: 'p' });
  await sleep(2500);
  const k1 = await shot('key_resumed0');
  await B.request('key', { name: 'F12' });
  await sleep(2500);
  await B.request('key', { name: 'F12' });
  await sleep(2500);
  const o1 = await shot('options_closed0');
  const pairs = [['run1-key_paused0', r1, k0], ['key_paused0-key_resumed0', k0, k1], ['key_resumed0-options_closed0', k1, o1], ['run0-run1 (motion baseline)', r0, r1], ['paused0-paused1', p0, p1], ['run1-paused0', r1, p0], ['paused1-resumed0', p1, u0]];
  for (const [n, a, b] of pairs) {
    const c = cmp(a, b);
    console.log(`${n}: ${(total(c) * 100).toFixed(2)}% of pixels differ; worst cells ${c.sort((x, y) => y.share - x.share).slice(0, 4).map((v) => `${v.cx},${v.cy}:${(v.share * 100).toFixed(0)}%`).join(' ')}`);
  }
} catch (e) {
  console.log('error: ' + (e.stack || e));
  fails++;
} finally {
  await instances.stopAll?.();
}
process.exit(fails ? 1 : 0);

// Realistic water (task-78c): the same view of a save with every water x texture combination, to name
// the layer that draws a dark blob at water corners (water pass, upscaled art, or golf's own art).
//   node tests/native/water_corner_grid.mjs --out DIR [--save "Showcase Resort.sve"] [--render 3840x2160]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { connect } from '../../tools/mcp/simgolf/lib/client.js';
import { BridgeClient } from '../../tools/mcp/simgolf/lib/bridge.js';
const root = path.resolve(import.meta.dirname, '..', '..');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const out = path.resolve(arg('out', 'build/shots/grid'));
const save = path.join(root, 'game', 'Saved Games', arg('save', 'Showcase Resort.sve'));
const render = arg('render', '3840x2160');
const fwd = (p) => p.replaceAll('\\', '/');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(out, { recursive: true });
const combos = [['new-hdtex', 'hd', 'upscaled'], ['orig-hdtex', 'original', 'upscaled'], ['new-origtex', 'hd', 'original'], ['orig-origtex', 'original', 'original']];
for (const [tag, water, art] of combos) {
  const c = await connect();
  const g = (await c.call('launch', { env: { SIMGOLF_DISPLAY: `display=windowed;window=1920x1080;vsync=0;fps=60;render=${render}`,
    SIMGOLF_ART_DEFAULT: art, SIMGOLF_WATER: water } })).json;
  const bridge = await new BridgeClient(g.port).connect();
  try {
    await c.call('load_game', { instance: g.instance, name: save }, { allowError: true });
    await sleep(5000);
    await bridge.request('pause');
    await sleep(2500);
    const bmp = path.join(out, `${tag}.bmp`);
    await bridge.request('hdshot', { path: fwd(bmp) }, 30000);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', bmp, path.join(out, `${tag}.png`)]);
    fs.rmSync(bmp, { force: true });
    console.log('still', tag);
  } finally {
    await c.call('stop', { instance: g.instance }, { allowError: true });
    await c.close?.();
  }
}

// Realistic water (task-78): stills at golf's three zooms, in the Pixel HD and Original textures
// looks, and live switching of display.water, plus ball splashes seen in the log while golfers
// play. Hidden desktop, muted. PNGs and the log go to --out.
//
//   node tests/native/water_views.mjs --out DIR [--render 1920x1080] [--play-s 60] [--turbo]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { connect } from '../../tools/mcp/simgolf/lib/client.js';
import { BridgeClient } from '../../tools/mcp/simgolf/lib/bridge.js';

const root = path.resolve(import.meta.dirname, '..', '..');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const out = path.resolve(arg('out', path.join(root, 'build', 'shots', 'water_views')));
const render = arg('render', '1920x1080');
const playS = Number(arg('play-s', '60'));
const fwd = (p) => p.replaceAll('\\', '/');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(out, { recursive: true });
const save = path.join(root, 'game', 'Saved Games', 'Showcase Resort.sve');

const c = await connect();
const g = (await c.call('launch', { env: { SIMGOLF_DISPLAY: `display=windowed;window=1920x1080;vsync=0;fps=60;render=${render}`,
  SIMGOLF_ART_DEFAULT: 'upscaled', SIMGOLF_WATER_LOG: '1' } })).json;
const i = g.instance;
const bridge = await new BridgeClient(g.port).connect();
const shot = async (name) => {
  await sleep(1500);
  const bmp = path.join(out, name + '.bmp');
  await bridge.request('hdshot', { path: fwd(bmp) }, 30000);
  execFileSync('python', ['-c', 'import sys\nfrom PIL import Image\nImage.open(sys.argv[1]).convert("RGB").save(sys.argv[2])', bmp, path.join(out, name + '.png')]);
  fs.rmSync(bmp, { force: true });
  console.log('still', name);
};
try {
  await c.call('load_game', { instance: i, name: save }, { allowError: true });
  await c.call('set_state', { instance: i, name: 'camera_tile_x', value: 26 });
  await c.call('set_state', { instance: i, name: 'camera_tile_y', value: 11 });
  await sleep(4000);
  await bridge.request('mods_set', { key: 'display.water', value: 'hd', persist: 0 });
  await shot('zoom4-hd');
  for (const z of [2, 1]) {
    await c.call('poke', { instance: i, addr: '0x822b9c', type: 'i32', value: 120 });   // golf's typed key: x zooms out
    await sleep(1500);
    await shot(`zoom${z}-hd`);
  }
  for (let k = 0; k < 2; k++) {   // z zooms back in
    await c.call('poke', { instance: i, addr: '0x822b9c', type: 'i32', value: 122 });
    await sleep(800);
  }
  await bridge.request('mods_set', { key: 'art.textures', value: 'pixel_hd', persist: 0 });
  await shot('zoom4-pixel_hd');
  await bridge.request('mods_set', { key: 'art.textures', value: 'original', persist: 0 });
  await shot('zoom4-original_textures');
  await bridge.request('mods_set', { key: 'art.textures', value: 'hd', persist: 0 });
  await bridge.request('mods_set', { key: 'display.water', value: 'original', persist: 0 });
  await shot('zoom4-water_original');
  await bridge.request('mods_set', { key: 'display.water', value: 'hd', persist: 0 });
  await shot('zoom4-water_back_on');
  if (process.argv.includes('--turbo')) await c.call('speed', { instance: i, turbo: true });
  await sleep(playS * 1000);   // golfers play: splashes show in the log
  const l = (await c.call('logs', { instance: i, lines: 2000, grep: 'water:' })).text || '';
  fs.writeFileSync(path.join(out, 'log.txt'), l + '\n');
  console.log(l.split('\n').filter((x) => /splash|realistic|original|FAILED/.test(x)).slice(0, 20).join('\n'));
} finally {
  await c.call('stop', { instance: i }, { allowError: true });
  await c.close();
}

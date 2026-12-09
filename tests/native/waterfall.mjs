// Waterfalls (task-40): driver for tests/native/waterfall.sh. Loads a save on
// hidden, muted games and writes screenshots of the course at camera (28,10)
// for the three waterfall tiles of the Showcase saves, plus where those tiles
// are on screen (build/shots/waterfall/<run>.png and <run>.json):
//   fix    the build as it is (mods.ini [fixes] water_push default 1)
//   ref    the original load (water_push=0) followed by golf's own window sync
//          around the camera (FUN_0044a5b0), the path that raises the water
//          tiles in the original game: the reference picture
//   orig   the original load alone: the three black triangles (control)
// Runs at hd=0 (the original 800x600 frame) and hd=1 (the sharp presenter's
// native-resolution course, in a 1920x1080 window).
// usage: node waterfall.mjs <save.sve> <outdir>
import fs from 'node:fs';
import path from 'node:path';
import { connect } from '../../tools/mcp/simgolf/lib/client.js';

const [save, outDir] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TILES = [[30, 8], [21, 9], [24, 11]];
const CAM = [28, 10];
const DISPLAY = { hd0: 'hd=0', hd1: 'display=windowed;window=1920x1080;ui_scale=fit;vsync=0;fps=60' };

const runs = [
  ['hd0-fix', 'hd0', true, false],
  ['hd0-ref', 'hd0', false, true],
  ['hd0-orig', 'hd0', false, false],
  ['hd1-fix', 'hd1', true, false],
  ['hd1-ref', 'hd1', false, true],
];

const c = await connect();
let failed = 0;
try {
  for (const [name, disp, fix, sync] of runs) {
    try {
      const mods = fix ? undefined : '[fixes]\nwater_push=0\n';
      const g = (await c.call('launch', { env: { SIMGOLF_DISPLAY: DISPLAY[disp] }, ...(mods ? { mods } : {}) })).json.instance;
      await c.call('load_game', { instance: g, name: path.resolve(save) });
      await sleep(1500);
      await c.call('set_state', { instance: g, name: 'camera_tile_x', value: CAM[0] });
      await c.call('set_state', { instance: g, name: 'camera_tile_y', value: CAM[1] });
      await sleep(2500);
      if (sync) {
        await c.call('call_function', { instance: g, addr: '0x44a5b0', args: CAM });   // golf's window sync around the camera
        await sleep(3000);
      }
      const where = {};
      for (const [x, y] of TILES) where[`${x},${y}`] = (await c.call('tile_to_screen', { instance: g, tx: x, ty: y })).json.screen;
      await c.call('pause', { instance: g });
      await sleep(1000);
      await c.call('screenshot', { instance: g, save_as: path.join(outDir, `${name}.png`), hd: disp === 'hd1' });
      const inst = (await c.call('list_instances', {})).json.instances.find((i) => i.instance === g);
      fs.writeFileSync(path.join(outDir, `${name}.json`), JSON.stringify({ tiles: where, canvas_w: inst.canvas_w, canvas_h: inst.canvas_h }));
      console.log(`${name}: ok`, JSON.stringify(where));
      await c.call('stop', { instance: g });
    } catch (e) {
      failed++;
      console.log(`${name}: FAILED ${String(e.message).slice(0, 300)}`);
      try { await c.call('stop', { instance: 'all' }); } catch { /* gone */ }
    }
  }
} finally {
  try { await c.call('stop', { instance: 'all' }); } catch { /* gone */ }
  await c.close();
}
process.exit(failed ? 1 : 0);

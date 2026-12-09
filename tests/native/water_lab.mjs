// Realistic water (task-78): the Water Lab map, a purpose-built test map with every kind of water on one
// screen (tools/showcase/water_lab_map.mjs builds it, tools/showcase/water_lab_map.json names its cells).
// Loads the save hidden and muted with the water pass on and checks, by name, what the bridge can read:
// the pond, the lake and the waterfall staircase are water tiles, the staircase has its drops (cliff
// faces between water at different levels, drawn as waterfalls), hole 1 is built, the pool and the
// pirate lagoon buildings are placed; the water pass is up with no shader error. Saves the presenter
// picture of the map for the eye.
//
//   node tests/native/water_lab.mjs [--out DIR]
// Exit 0 pass, 1 fail, 3 cannot run (no save: run tools/showcase/water_lab_map.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { connect } from '../../tools/mcp/simgolf/lib/client.js';
import { BridgeClient } from '../../tools/mcp/simgolf/lib/bridge.js';

const root = path.resolve(import.meta.dirname, '..', '..');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const out = path.resolve(arg('out', path.join(root, 'build', 'shots', 'water_lab')));
const L = JSON.parse(fs.readFileSync(path.join(root, 'tools', 'showcase', 'water_lab_map.json'), 'utf8'));
const fwd = (p) => p.replaceAll('\\', '/');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const ok = (cond, s) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${s}`); if (!cond) failed++; return cond; };
const savesrc = path.join(root, 'game', 'Saved Games', L.save + '.sve');
if (!fs.existsSync(savesrc)) { console.log(`cannot run: ${L.save}.sve missing (node tools/showcase/water_lab_map.mjs builds it)`); process.exit(3); }
fs.mkdirSync(out, { recursive: true });
fs.mkdirSync(path.join(root, 'build', 'tmp'), { recursive: true });
const save = path.join(root, 'build', 'tmp', 'Water Lab Test.sve');
fs.copyFileSync(savesrc, save);
const rect = ([x0, y0, x1, y1]) => { const o = []; for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) o.push([x, y]); return o; };

const c = await connect();
try {
  const g = (await c.call('launch', { env: { SIMGOLF_DISPLAY: 'display=windowed;window=1920x1080;vsync=0;fps=60;render=1920x1080',
    SIMGOLF_ART_DEFAULT: 'upscaled', SIMGOLF_WATER: 'hd' } })).json;
  const i = g.instance;
  const bridge = await new BridgeClient(g.port).connect();
  await c.call('load_game', { instance: i, name: save }, { allowError: true });
  await sleep(5000);
  await c.call('set_state', { instance: i, name: 'camera_tile_x', value: L.camera[0] });
  await c.call('set_state', { instance: i, name: 'camera_tile_y', value: L.camera[1] });
  await sleep(3000);

  const tiles = (await bridge.request('peek', { addr: '0x005722e8', type: 'u8', count: 2500 })).value;
  for (const name of ['stairs', 'pond', 'lake']) {
    const r = rect(L.cells[name].rect);
    const wet = r.filter(([x, y]) => tiles[x * 50 + y] === 17).length;
    ok(wet === r.length, `${name} ${JSON.stringify(L.cells[name].rect)}: ${wet} of ${r.length} tiles are water`);
  }
  const sea = rect(L.cells.sea.rect).filter(([x, y]) => tiles[x * 50 + y] === 20 || tiles[x * 50 + y] === 17).length;
  ok(sea >= 15, `sea ${JSON.stringify(L.cells.sea.rect)}: ${sea} water tiles (the site's own ocean)`);
  const tw = L.cells.hole.tee, gr = L.cells.hole.green;
  ok(tiles[tw[0] * 50 + tw[1]] === 0, `hole tee ${JSON.stringify(L.cells.hole.tee)} is a tee tile`);
  ok(tiles[gr[0] * 50 + gr[1]] === 1, `hole green ${JSON.stringify(gr)} is a green tile`);
  const st = (await c.call('get_state', { instance: i, names: ['holes_built'] })).json;
  ok(st.holes_built === 1, `holes_built ${st.holes_built} (1)`);
  const bt = (await bridge.request('peek', { addr: '0x58bcb8', type: 'u8', count: 16 * 64 })).value;
  let nb = 0;
  for (let k = 0; k < 64; k++) { const t = bt[k * 16] | (bt[k * 16 + 1] << 8); if (t !== 0xffff && t) nb++; }
  ok(nb >= 4, `${nb} buildings placed (clubhouse and houses, the pool and the pirate lagoon)`);
  for (const name of ['pool', 'lagoon']) {
    const b = L.cells[name].rect;
    const bld = rect(b).filter(([x, y]) => tiles[x * 50 + y] === 22).length;
    ok(bld >= 4, `${name} ${JSON.stringify(b)}: ${bld} building tiles`);
  }

  const bmp = path.join(out, 'water-lab.bmp');
  await bridge.request('hdshot', { path: fwd(bmp) }, 30000);
  ok(fs.existsSync(bmp) && fs.statSync(bmp).size > 1e6, `presenter picture ${fwd(bmp)}`);
  const log = (await c.call('logs', { instance: i, lines: 2000 })).text;
  ok(/water: Direct3D 11 water pass ready/.test(log), 'the water pass is up');
  ok(!/water: .*(error|failed|cannot)/i.test(log), 'no water shader or device error in the log');
  const m = [...log.matchAll(/water: drawing \((\d+) triangles in (\d+) draws, (\d+) of them waterfalls/g)].pop();
  const falls = m ? Number(m[3]) : 0;
  const drops = L.cells.stairs.raise.length;
  ok(falls >= 2 * drops, `${falls} waterfall triangles for ${drops} drops on the staircase (at least 2 per drop)`);
} finally {
  await c.call('stop', { instance: 'all' }, { allowError: true });
  await c.close();
}
console.log(failed ? `water lab: ${failed} FAILED` : 'water lab: PASS');
process.exit(failed ? 1 : 0);

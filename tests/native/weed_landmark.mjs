// tests/native/weed_landmark.mjs (card task-114t): a No Dandelion landmark keeps new weeds off the ground around it.
// Hidden desktop, muted.   node tests/native/weed_landmark.mjs <label> <no_dandelion 0|1> [frames]
//
// The Showcase Resort save is loaded; the largest 9x9 block of fairway-class tiles gets a ring of weeds around it
// (so the weed spread rule can fire), a No Dandelion landmark (landmark table 0x58bcb8, 16 bytes an entry: type 4,
// tile x, tile y, kind int 1) is put in the middle, the game runs in turbo, and the weeds that grew inside the
// block are counted. fixes.no_dandelion=1: the pick's own tile is checked against the landmark; 0: the original,
// which checks a golfer's ball instead. Prints "RESULT {json}". Exit 0.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const lib = (f) => import(pathToFileURL(path.join(root, 'tools/mcp/simgolf/lib', f)).href);
const { Instances } = await lib('instances.js');
const { Symbols } = await lib('symbols.js');
const { UI } = await lib('ui.js');
const [label, fix, framesArg] = process.argv.slice(2);
const FRAMES = Number(framesArg || 8000);
const save = path.join(root, 'game', 'Saved Games', 'Showcase Resort.sve');
if (!fs.existsSync(save)) { console.log(`cannot run: ${save} missing`); process.exit(3); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const instances = new Instances(root);
const inst = await instances.launch({ mods: `[ui]\nfrontend=original\nhud=original\n[fixes]\nno_dandelion=${fix}\n`, env: { SIMGOLF_MUTE: '1' } });
const B = inst.bridge;
const out = { label, no_dandelion: Number(fix), frames: FRAMES };
try {
  await instances.waitTitle(inst);
  const symbols = new Symbols(path.join(root, 'data', 'symbols.json'));
  await new UI(inst, symbols).load(save);
  await sleep(2000);
  await B.request('pause');
  const tiles = await symbols.read(B, 'map_tiles');
  const flags = await symbols.read(B, 'tile_flags');
  const g = await symbols.gridInfo(B);
  const W = g.w, Hh = g.h;
  const fa = g.arrays.find((x) => x.addr === 0x53caf0);
  const fbase = fa ? fa.base : 0x53caf0;
  const at = (x, y) => x * W + y;
  const fair = (x, y) => tiles[at(x, y)] === 2;
  // best 9x9 block of fairway tiles
  let best = { n: -1 };
  for (let x = 2; x + 11 < W; x++) for (let y = 2; y + 11 < Hh; y++) {
    let n = 0;
    for (let a = 0; a < 9; a++) for (let b = 0; b < 9; b++) n += fair(x + 1 + a, y + 1 + b) ? 1 : 0;
    if (n > best.n) best = { n, x, y };
  }
  const cx = best.x + 5, cy = best.y + 5;
  const poke = (i, v) => B.request('poke', { addr: fbase + i * 2, type: 'i16', value: v });
  // block clean, ring weedy
  for (let a = 0; a <= 10; a++) for (let b = 0; b <= 10; b++) {
    const x = best.x + a, y = best.y + b, i = at(x, y);
    const ring = a === 0 || b === 0 || a === 10 || b === 10;
    await poke(i, ring ? (flags[i] | 0x4800) : (flags[i] & ~0xc00));
  }
  // landmark in entry 255
  const E = 0x58bcb8 + 255 * 16;
  await B.request('poke', { addr: E, type: 'i16', value: 4 });
  await B.request('poke', { addr: E + 2, type: 'i16', value: cx });
  await B.request('poke', { addr: E + 4, type: 'i16', value: cy });
  await B.request('poke', { addr: E + 8, type: 'i32', value: 1 });   // kind 1: FUN_00407000(x, y, 2) tests bit 2 = (kind & 3) == 1
  await B.request('speed', { turbo: true });
  await B.request('poke', { addr: 0x59e7b8, type: 'u32', value: ((await B.request('peek', { addr: 0x59e7b8, type: 'u32' })).value & ~4) >>> 0 });
  for (let left = FRAMES; left > 0; left -= 500) await B.request('step', { frames: Math.min(500, left) });
  const after = await symbols.read(B, 'tile_flags');
  let inner = 0, dist = [], fairInner = 0;
  for (let a = 1; a <= 9; a++) for (let b = 1; b <= 9; b++) {
    const i = at(best.x + a, best.y + b);
    if (fair(best.x + a, best.y + b)) fairInner++;
    if (after[i] & 0x800) { inner++; dist.push(Math.max(Math.abs(a - 5), Math.abs(b - 5))); }
  }
  // weeds on the same kind of tile elsewhere (growth happens at all)
  let weedsAll = 0;
  for (let i = 0; i < after.length; i++) if (after[i] & 0x800) weedsAll++;
  Object.assign(out, { block: `${best.x},${best.y}`, fairway_tiles_in_block: fairInner, weeds_inside_block: inner, distance_from_landmark: dist.sort(), weeds_on_map: weedsAll });
  console.log('RESULT ' + JSON.stringify(out));
} catch (e) {
  console.log(`ERROR ${label}: ${e.stack || e}`);
  console.log(instances.tail(inst, 20));
  process.exitCode = 1;
} finally {
  await instances.stopAll();
}

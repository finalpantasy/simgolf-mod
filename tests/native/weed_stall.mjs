// tests/native/weed_stall.mjs (card task-114): does a golfer stay stuck, and do the groups keep moving,
// on a course with weedy rough? Hidden desktop, muted, BelowNormal (the harness's launcher).
//
//   node tests/native/weed_stall.mjs <label> <weeds: 0|1> <frames> [mods-text-file] [save]
//
// Loads a save, optionally sets the weed flag (0x800) on every rough / deep rough tile, runs the game in turbo
// and samples every golfer record (hole, strokes, body and ball position) each SAMPLE frames. Reports, per run:
// the longest time (game ticks) any golfer stayed on the same hole AND the same stroke count AND the same ball
// tile, how many holes the golfers finished, and the worst stroke count on a hole. A JSON summary line is
// printed last ("RESULT {...}") for the caller to compare runs. Exit 0 always (it measures; weed_stall.sh judges).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const lib = (f) => import(pathToFileURL(path.join(root, 'tools/mcp/simgolf/lib', f)).href);
const { Instances } = await lib('instances.js');
const { Symbols } = await lib('symbols.js');
const { UI } = await lib('ui.js');

const [label, weeds, framesArg, modsFile, saveArg] = process.argv.slice(2);
const FRAMES = Number(framesArg || 20000);
const SAMPLE = Number(process.env.STALL_SAMPLE || 100);
const save = saveArg || path.join(root, 'game', 'Saved Games', 'Showcase Resort.sve');
if (!fs.existsSync(save)) { console.log(`cannot run: ${save} missing`); process.exit(3); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mods = modsFile ? fs.readFileSync(modsFile, 'utf8') : '[ui]\nfrontend=original\nhud=original\n';

const instances = new Instances(root);
const inst = await instances.launch({ mods, env: { SIMGOLF_MUTE: '1' } });
const B = inst.bridge;
const out = { label, weeds: Number(weeds), frames: FRAMES };
try {
  await instances.waitTitle(inst);
  const symbols = new Symbols(path.join(root, 'data', 'symbols.json'));
  const ui = new UI(inst, symbols);
  await ui.load(save);
  await sleep(3000);
  await B.request('pause');
  await B.request('poke', { addr: 0x59e7b8, type: 'u32', value: ((await B.request('peek', { addr: 0x59e7b8, type: 'u32' })).value & ~4) >>> 0 });

  const tiles = await symbols.read(B, 'map_tiles');
  const flags = await symbols.read(B, 'tile_flags');
  const g = await symbols.gridInfo(B);
  const fa = g.arrays.find((x) => x.addr === 0x53caf0);
  const faBase = fa ? fa.base : 0x53caf0;
  let rough = 0, weedy0 = 0, set = 0;
  for (let i = 0; i < tiles.length; i++) {
    if (tiles[i] === 4 || tiles[i] === 5) rough++;
    if (flags[i] & 0x800) weedy0++;
  }
  if (Number(weeds)) {
    for (let i = 0; i < tiles.length; i++) {
      if ((tiles[i] === 4 || tiles[i] === 5) && !(flags[i] & 0x800)) {
        await B.request('poke', { addr: faBase + i * 2, type: 'i16', value: (flags[i] | 0x800) });
        set++;
      }
    }
  }
  out.map = `${g.w}x${g.h}`; out.rough_tiles = rough; out.weedy_before = weedy0; out.weeds_set = set;

  const N = 152, base = 0x5794b8;
  const col = async (off, type) => (await B.request('peek', { addr: base + off, type, count: N, stride: 256 })).value;
  const sample = async () => ({
    tick: (await B.request('peek', { addr: 0x834170, type: 'u32' })).value,
    hole: await col(0x21, 'i8'), strokes: await col(0x22, 'u8'),
    bx: await col(0xd4, 'i32'), by: await col(0xd8, 'i32'),
    x: await col(0, 'i32'), y: await col(4, 'i32'),
  });

  await B.request('speed', { turbo: true });
  const last = new Array(N).fill(null);   // {key, tick} when the key last changed
  const longest = new Array(N).fill(0);
  const where = new Array(N).fill(null);
  let finished = 0, maxStrokes = 0, golfersSeen = new Set();
  let s = await sample();
  const t0 = s.tick;
  const holeNow = s.hole.slice();
  for (let done = 0; done < FRAMES; done += SAMPLE) {
    await B.request('step', { frames: SAMPLE });
    s = await sample();
    for (let k = 0; k < N; k++) {
      const h = s.hole[k];
      if (h < 1 || h > 18) { last[k] = null; holeNow[k] = h; continue; }
      golfersSeen.add(k);
      if (holeNow[k] >= 1 && holeNow[k] <= 18 && h !== holeNow[k]) finished++;
      holeNow[k] = h;
      maxStrokes = Math.max(maxStrokes, s.strokes[k]);
      const key = `${h}/${s.strokes[k]}/${s.bx[k] >> 10}/${s.by[k] >> 10}/${s.x[k] >> 9}/${s.y[k] >> 9}`;
      if (!last[k] || last[k].key !== key) last[k] = { key, tick: s.tick };
      const stuck = s.tick - last[k].tick;
      if (stuck > longest[k]) { longest[k] = stuck; where[k] = { slot: k, hole: h, strokes: s.strokes[k], tileX: s.bx[k] >> 10, tileY: s.by[k] >> 10, since: last[k].tick - t0 }; }
    }
  }
  const worst = longest.map((v, k) => ({ v, k })).sort((a, b) => b.v - a.v).slice(0, 3);
  out.ticks = s.tick - t0; out.golfers_seen = golfersSeen.size; out.holes_finished = finished; out.max_strokes_on_hole = maxStrokes;
  out.longest_same_state_ticks = worst[0].v; out.worst = worst.map((w) => ({ ticks: w.v, ...where[w.k] }));
  const wtile = (w) => w ? flags[w.tileX * g.w + w.tileY] : 0;
  out.worst_tile_weedy = out.worst[0] && out.worst[0].ticks > 0 ? !!(wtile(out.worst[0]) & 0x800) : null;
  console.log('RESULT ' + JSON.stringify(out));
} catch (e) {
  console.log(`ERROR ${label}: ${e.stack || e}`);
  console.log(instances.tail(inst, 20));
  process.exitCode = 1;
} finally {
  await instances.stopAll();
}

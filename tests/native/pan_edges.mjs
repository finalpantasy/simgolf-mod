// tests/native/pan_edges.mjs (task-68): one hidden, muted 4K run of this
// checkout's build/native/golf.exe through the bridge: load a save, then pan
// with W/A/S/D held (the sub-tile camera, task-37) and a middle drag, while
// the presenter writes every presented frame's course part (bridge "hddump",
// hd_native.c) and its frame-step log (display fpslog). Same random seed
// every run; the game plays at normal speed (golf moves the camera only on
// its own frames).
//
//   node tests/native/pan_edges.mjs --out build/pan/x --display "render=3840x2160;..." [--dump 1] [--save file]
//        [--mods "<mods.ini text>"]
// Writes <out>/dump.raw + dump.raw.csv (with --dump 1), <out>/fps.csv, <out>/golf.log, <out>/result.json.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Instances } from '../../tools/mcp/simgolf/lib/instances.js';
import { Symbols } from '../../tools/mcp/simgolf/lib/symbols.js';
import { UI } from '../../tools/mcp/simgolf/lib/ui.js';
import { bmpToPng } from '../../tools/mcp/simgolf/lib/png.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, all) => (v.startsWith('--') ? a.push([v.slice(2), all[i + 1]]) : 0, a), []));
const out = path.resolve(root, args.out || 'build/pan/run');
const save = args.save || 'F:/dev/simgolf/game/Saved Games/Showcase Resort.sve';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const fwd = (p) => p.replaceAll('\\', '/');
const fps = fwd(path.join(out, 'fps.csv'));
const dump = fwd(path.join(out, 'dump.raw'));

const instances = new Instances(root);
const symbols = new Symbols(path.join(root, 'data', 'symbols.json'));
let inst;
const result = { marks: [] };
const mark = async (label) => {
  // the presenter's clock (host_now_ms) is what fps.csv and the dump use: ask the game for it
  result.marks.push({ label, wall: Date.now() });
  await inst.bridge.request('log', { text: `pan_edges: ${label}` });
};
try {
  inst = await instances.launch({
    env: { SIMGOLF_DISPLAY: `${args.display || ''};fpslog=${fps}`, SIMGOLF_FRONTEND: 'original' },
    mods: args.mods,
  });
  await instances.waitTitle(inst, 120000);
  const ui = new UI(inst, symbols);
  await inst.bridge.request('poke', { addr: '0x822d9c', type: 'u32', value: 0x2545f491 });   // same random seed every run
  result.load = await ui.load(save);
  await sleep(Number(args.wait || 6000));
  await inst.bridge.request('move', { x: 400, y: 300 });
  await sleep(500);
  if (args.dump === '1') await inst.bridge.request('hddump', { path: dump });
  await mark('pan start');
  for (const [k, ms] of [['d', 2500], ['w', 1500], ['a', 2500], ['s', 1500]]) {
    await inst.bridge.request('keydown', { name: k });
    await sleep(ms);
    await inst.bridge.request('keyup', { name: k });
    await mark(`key ${k} up`);
    await sleep(600);
  }
  // middle drag: the ground follows the pointer to the pixel
  await inst.bridge.request('drag', { path: [500, 300, 300, 200, 500, 300], step_px: 4, button: 'middle' }, 60000);
  await sleep(800);
  await mark('pan done');
  if (args.dump === '1') await inst.bridge.request('hddump', {});
  await sleep(500);
  result.perf = await inst.bridge.request('perf');
  const bmp = fwd(path.join(out, 'end.bmp'));
  await inst.bridge.request('hdshot', { path: bmp }, 20000);
  fs.writeFileSync(bmp.replace(/\.bmp$/, '.png'), bmpToPng(fs.readFileSync(bmp)));
  fs.rmSync(bmp, { force: true });
} catch (e) {
  result.error = String(e.stack || e);
} finally {
  if (inst) {
    try { await instances.stop(inst.id); } catch { /* gone */ }
    try { fs.copyFileSync(inst.log, path.join(out, 'golf.log')); } catch { /* no log */ }
  }
  fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify(result, null, 1));
  console.log(JSON.stringify(result, null, 1).slice(0, 2000));
  process.exit(result.error ? 1 : 0);
}

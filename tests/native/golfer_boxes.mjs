// task-112 bug 4 (task-86): look for the dark box under or beside a golfer. Showcase Resort, HD art on, several zoom
// steps, shots every few seconds; for every golfer tag the golf hooks log, a crop around the golfer goes onto contact
// sheets (PNG) for a human look, and a simple detector counts dark, near-uniform rectangles in each crop.
//   node tests/native/golfer_boxes.mjs <shots-dir> [display]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const lib = (f) => import(pathToFileURL(path.join(root, 'tools/mcp/simgolf/lib', f)).href);
const { Instances } = await lib('instances.js');
const { Symbols } = await lib('symbols.js');
const { UI } = await lib('ui.js');
const { bmpToPng } = await lib('png.js');
const shotsDir = process.argv[2] || path.join(root, 'build/shots/golfer_boxes');
const ART = process.env.SIMGOLF_ART_DIR || 'F:/dev/simgolf/art_local/upscaled';
const display = process.argv[3] || `display=windowed;window=1920x1080;art_dir=${ART};art=upscaled`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(shotsDir, { recursive: true });
const save = path.join(root, 'game', 'Saved Games', 'Showcase Resort.sve');
const instances = new Instances(root);
const inst = await instances.launch({ env: { SIMGOLF_DISPLAY: display, SIMGOLF_GOLFERS_LOG: '1' } });
const B = inst.bridge;
const crops = [];   // {file, zoom}
try {
  await instances.waitTitle(inst);
  await new UI(inst, new Symbols(path.join(root, 'data', 'symbols.json'))).load(save);
  await sleep(5000);
  const win = /window=(\d+)x(\d+)/.exec(display);
  const winW = win ? +win[1] : 1920, winH = win ? +win[2] : 1080;
  const lines = () => fs.readFileSync(inst.log, 'utf8').split(/\r?\n/);
  const canvas = /hd: game canvas (\d+)x(\d+)/.exec(lines().join('\n'));
  const cw = canvas ? +canvas[1] : 1280;
  let shotN = 0;
  const grab = async (tag) => {
    const bmp = path.resolve(shotsDir, `s${shotN}.bmp`).replaceAll(String.fromCharCode(92), '/');
    await B.request('hdshot', { path: bmp });
    const png = path.join(shotsDir, `s${shotN}_${tag}.png`);
    fs.writeFileSync(png, bmpToPng(fs.readFileSync(bmp)));
    fs.rmSync(bmp);
    await sleep(600);
    const ls = lines();
    let at = -1;
    for (let i = ls.length - 1; i >= 0; i--) if (/golfers: frame \d+:/.test(ls[i])) { at = i; break; }
    const tags = [];
    for (let i = at + 1; i < ls.length && /golfers:   (tag|bubble) slot/.test(ls[i]); i++) {
      const m = /tag slot (\d+) ".*" at (-?\d+),(-?\d+)/.exec(ls[i]);
      if (m) tags.push({ x: +m[2], y: +m[3] });
    }
    crops.push({ png, tags, tag });
    shotN++;
  };
  const zoomSteps = [['z0', null], ['zin', [1791, 1047]], ['zin2', [1791, 1047]], ['zout', [1823, 1047]], ['zout2', [1823, 1047]], ['zout3', [1823, 1047]]];
  for (const [tag, click] of zoomSteps) {
    if (click) { await B.request('wclick', { x: click[0], y: click[1] }); await sleep(2500); }
    for (let k = 0; k < 3; k++) { await grab(`${tag}_${k}`); await sleep(5000); }
  }
} finally {
  await instances.stopAll();
}
fs.writeFileSync(path.join(shotsDir, 'crops.json'), JSON.stringify({ cw: 1280, crops }, null, 1));
console.log(`shots ${crops.length}, golfer tags ${crops.reduce((n, c) => n + c.tags.length, 0)}`);

// Evidence for the ball look (card task-61): 4K crops of the ball old size against the new at the game's three
// zooms, several golfers' colours, and the trail in flight as a strip of frames. Hidden desktop, muted.
//
//   node tests/native/ball_look_evidence.mjs [which]     which: size, colours, trail (default all)
// Output goes to evidence/task-61/ (PNG media are gitignored).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { connect } from '../../tools/mcp/simgolf/lib/client.js';
import { BridgeClient } from '../../tools/mcp/simgolf/lib/bridge.js';

const root = path.resolve(import.meta.dirname, '..', '..');
const rev = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const which = process.argv[2] || 'all';
const save = path.join(root, 'game', 'Saved Games', "Ocean's Edge 12 June 2001.sve");
const out = path.join(root, 'evidence', 'task-61');
const work = path.join(root, 'build', 'shots', 'ballook');
fs.mkdirSync(out, { recursive: true });
fs.mkdirSync(work, { recursive: true });
fs.mkdirSync(path.join(root, 'build', 'tmp'), { recursive: true });
const fwd = (p) => p.replaceAll('\\', '/');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const K = process.argv[3] === "1080" ? 1.5 : 3;   // canvas to target scale (3 at 4K, 1.5 at 1080p)
const RES = process.argv[3] === '1080' ? '1080' : '4k';   // second argument: 1080 for 1080p stills (default 4k)
const DISPLAY4K = RES === '1080' ? 'display=windowed;window=1920x1080;vsync=0;fps=60' : 'display=windowed;window=1920x1080;vsync=0;fps=60;render=3840x2160';
const rows = (log, tag) => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter((l) => l.startsWith(tag + ',')).map((l) => l.split(',')) : []);

const sheetPy = path.join(root, 'build', 'tmp', 'ball_look_sheet.py');
fs.writeFileSync(sheetPy, `
import sys, json
from PIL import Image, ImageDraw, ImageFont
spec = json.load(open(sys.argv[1]))
# spec: {out, scale, cols:[{label, bmp, box:[x0,y0,x1,y1]}...], rows:[[col...]...]}  one row of tiles per list
tiles = spec["tiles"]
sc = spec["scale"]
try:
    font = ImageFont.truetype("arial.ttf", 22)
except Exception:
    font = ImageFont.load_default()
ims = []
for t in tiles:
    im = Image.open(t["bmp"]).convert("RGB")
    x0, y0, x1, y1 = t["box"]
    im = im.crop((max(0, x0), max(0, y0), min(im.width, x1), min(im.height, y1)))
    if t.get("paint"):
        # keep only crops where the ball really shows (covered balls, HUD over them, are left out)
        pr, pg, pb = (int(t["paint"][i:i + 2], 16) for i in (0, 2, 4))
        near = sum(1 for (r, g, b) in im.getdata() if abs(r - pr * 0.9) + abs(g - pg * 0.9) + abs(b - pb * 0.9) < 90)
        if near < 10:
            continue
    im = im.resize((im.width * sc, im.height * sc), Image.NEAREST)
    ims.append((t["label"], im))
n = spec.get("cols", len(ims))
rowsn = (len(ims) + n - 1) // n
tw = max(i.width for _, i in ims)
th = max(i.height for _, i in ims)
sheet = Image.new("RGB", (n * (tw + 8) + 8, rowsn * (th + 40) + 8), (24, 24, 28))
d = ImageDraw.Draw(sheet)
for k, (lab, im) in enumerate(ims):
    cx, cy = k % n, k // n
    x = 8 + cx * (tw + 8)
    y = 8 + cy * (th + 40)
    sheet.paste(im, (x, y + 32))
    d.text((x + 4, y + 4), lab, fill=(235, 235, 240), font=font)
sheet.save(spec["out"])
`);
function sheet(name, tiles, scale, cols) {
  const spec = path.join(work, `${name}.json`);
  fs.writeFileSync(spec, JSON.stringify({ out: path.join(out, name), scale, tiles, cols }));
  execFileSync('python', [sheetPy, spec]);
  console.log('wrote', path.join(out, name));
}

async function waitFlight(b, minZ = 200, secs = 120) {
  const t0 = Date.now();
  while (Date.now() - t0 < secs * 1000) {
    const z = (await b.request('peek', { addr: '0x579594', type: 'i32', count: 152, stride: 256 })).value;
    const hi = z.findIndex((v) => v > minZ);
    if (hi >= 0) return hi;
    await sleep(80);
  }
  return -1;
}
const lastBalls = (log) => {
  const g = rows(log, 'G');
  if (!g.length) return [];
  const last = Math.max(...g.map((f) => Number(f[1])));
  return g.filter((f) => Number(f[1]) === last).map((f) => ({ slot: Number(f[3]), z: Number(f[7]), gx: Number(f[8]), gy: Number(f[9]), lift: Number(f[10]) }));
};

// ------------------------------------------------------------------ size and colours (one 4K game)
async function sizeAndColours() {
  const log = path.join(work, 'sizes.csv');
  fs.rmSync(log, { force: true });
  const c = await connect();
  try {
    const g = (await c.call('launch', { env: { SIMGOLF_DISPLAY: DISPLAY4K, SIMGOLF_BALL_LOG: fwd(log) } })).json;
    const i = g.instance;
    const b = await new BridgeClient(g.port).connect();
    await c.call('load_game', { instance: i, name: save }, { allowError: true });
    for (let k = 0; k < 120 && new Set(rows(log, 'P').map((f) => f[3])).size < 8; k++) await sleep(1000);
    const fly = await waitFlight(b);
    await b.request('pause');
    await sleep(1200);
    const shot = async (label, size) => {
      await c.call('mods_set', { instance: i, key: 'ui.ball_size', value: String(size) });
      await sleep(900);
      const f = path.join(work, `${label}.bmp`);
      await b.request('hdshot', { path: fwd(f) });
      return f;
    };
    const balls = lastBalls(log);
    const flyer = balls.find((x) => x.slot === fly) || balls.find((x) => x.z > 100);
    const rest = balls.filter((x) => x.z === 0 && x.slot !== (flyer ? flyer.slot : -1));
    const view = (ball, h = 36) => [Math.round(ball.gx * K - h), Math.round((ball.gy - ball.lift) * K - h * 0.9), Math.round(ball.gx * K + h), Math.round((ball.gy - ball.lift) * K + h * 0.9)];
    const f100 = await shot('z4-100', 100);
    const f75 = await shot('z4-75', 75);
    const f60 = await shot('z4-60', 60);
    const tiles = [];
    if (rest[0]) for (const [lab, f] of [['100% (before)', f100], ['75% (new default)', f75], ['60% (Tiny)', f60]]) tiles.push({ label: `${RES === "1080" ? "1080p" : "4K"}, zoom 4, at rest, ${lab}`, bmp: f, box: view(rest[0]) });
    if (flyer) for (const [lab, f] of [['100% (before)', f100], ['75% (new default)', f75], ['60% (Tiny)', f60]]) tiles.push({ label: `${RES === "1080" ? "1080p" : "4K"}, zoom 4, in flight, ${lab}`, bmp: f, box: view(flyer, 44) });
    if (tiles.length) sheet(`size-${RES}-zoom4-${rev}.png`, tiles, 6, 3);
    // the colours: crop every distinct colour's ball (75%)
    await c.call('mods_set', { instance: i, key: 'ui.ball_size', value: '75' });
    const pmap = new Map();
    for (const f of rows(log, 'P')) pmap.set(Number(f[2]), { person: f[3], paint: f[4] });
    const seen = new Set();
    const ctiles = [];
    for (const bl of lastBalls(log)) {
      const p = pmap.get(bl.slot);
      if (!p || seen.has(p.paint)) continue;
      seen.add(p.paint);
      ctiles.push({ label: `golfer ${p.person}  #${p.paint}`, bmp: f75, box: view(bl, 28), paint: p.paint });
    }
    if (ctiles.length) sheet(`colours-${RES}-${rev}.png`, ctiles, 7, 4);
    console.log('R lines', rows(log, 'R').map((f) => f.slice(2).join(' ')).join(' | '));
    fs.copyFileSync(f75, path.join(work, 'full75.bmp'));
    // the other zooms (x zooms out): the same rest ball at 100 and 75 percent
    for (const zoom of [2, 1]) {
      await b.request('resume');
      await b.request('poke', { addr: '0x822b9c', type: 'i32', value: 120 });
      await sleep(1800);
      await b.request('pause');
      await sleep(900);
      const fa = await shot(`z${zoom}-100`, 100);
      const fb = await shot(`z${zoom}-75`, 75);
      const rb = lastBalls(log).filter((x) => x.z === 0);
      if (rb[0]) sheet(`size-${RES}-zoom${zoom}-${rev}.png`, [
        { label: `${RES === "1080" ? "1080p" : "4K"}, zoom ${zoom}, 100% (before)`, bmp: fa, box: view(rb[0], 70) },
        { label: `${RES === "1080" ? "1080p" : "4K"}, zoom ${zoom}, 75% (new default)`, bmp: fb, box: view(rb[0], 70) },
      ], 5, 2);
    }
    b.close();
    await c.call('stop', { instance: 'all' });
  } finally { await c.close(); }
}

// ------------------------------------------------------------------ the trail as a strip of frames
async function trailStrip(mode, label, poke) {
  const dir = path.join(work, `cap-${label}`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const c = await connect();
  try {
    const g = (await c.call('launch', { mods: `[ui]\nball_trail=${mode}\n`, env: { SIMGOLF_DISPLAY: DISPLAY4K, SIMGOLF_BALL_CAPTURE: `dir=${fwd(dir)};w=520;h=300;every=3;max=1500` } })).json;
    const b = await new BridgeClient(g.port).connect();
    await c.call('load_game', { instance: g.instance, name: save }, { allowError: true });
    const t0 = Date.now();
    let marked = 0;
    while (Date.now() - t0 < (poke ? 60000 : 50000)) {
      if (poke) {
        // evidence only: golf's own trail shows on the shots it flags (record flags +0xc8 bit 0x400000); flag every ball in flight
        const z = (await b.request('peek', { addr: '0x579594', type: 'i32', count: 152, stride: 256 })).value;
        const f = (await b.request('peek', { addr: '0x5794c8', type: 'u32', count: 152, stride: 256 })).value;
        for (let s = 0; s < 152; s++) if (z[s] > 40 && !(f[s] & 0x400000)) { await b.request('poke', { addr: '0x' + (0x5794c8 + s * 256).toString(16), type: 'u32', value: (f[s] | 0x400000) >>> 0 }); marked++; }
        await sleep(40);
      } else await sleep(1000);
    }
    b.close();
    await c.call('stop', { instance: 'all' });
    console.log(label, 'flagged', marked);
  } finally { await c.close(); }
  // one ball followed through a flight: the longest run of captured frames whose crop centre moves smoothly
  // (a jump of more than 90 px means the capture switched to another ball), fast part first
  const csv = fs.readFileSync(path.join(dir, 'frames.csv'), 'utf8').split('\n').slice(1).filter(Boolean).map((l) => l.split(','));
  const fr =csv.map((r) => ({ clip: Number(r[0]), frame: Number(r[1]), t: Number(r[2]), cx: Number(r[3]), cy: Number(r[4]) }));
  let best = null, run = [];
  const close = () => {
    if (run.length >= 8) {
      const steps = run.slice(1).map((f, n) => Math.hypot(f.cx - run[n].cx, f.cy - run[n].cy));
      const speed = steps.reduce((a, b) => a + b, 0) / steps.length;
      const score = speed * Math.min(run.length, 14);
      if (speed > 12 && (!best || score > best.score)) best = { run, score, speed };
    }
    run = [];
  };
  for (const f of fr) {
    const l = run[run.length - 1];
    if (l && (f.clip !== l.clip || f.frame !== l.frame + 1 || Math.hypot(f.cx - l.cx, f.cy - l.cy) > 90)) close();
    run.push(f);
  }
  close();
  if (!best) { console.log(label, 'no flight clip'); return; }
  const picks = [];
  let lastT = -1e9;
  for (const f of best.run) if (f.t - lastT >= 95 && picks.length < 6) { picks.push(f); lastT = f.t; }
  const tiles = picks.map((f) => ({ label: `${label} +${Math.round(f.t - picks[0].t)} ms`, bmp: path.join(dir, `c${String(f.clip).padStart(2, '0')}_f${String(f.frame).padStart(4, '0')}.bmp`), box: [110, 55, 410, 245] }));
  for (const t of tiles) if (!fs.existsSync(t.bmp)) { console.log('missing', t.bmp); return; }
  sheet(`trail-${label}-${rev}.png`, tiles, 2, 3);
  console.log(label, 'run of', best.run.length, 'frames, mean step', best.speed.toFixed(0), 'px');
}

if (which === 'all' || which === 'size' || which === 'colours') await sizeAndColours();
if (which === 'all' || which === 'trail') {
  await trailStrip('all', 'smooth-all');
  await trailStrip('original', 'original', true);
  await trailStrip('off', 'off', true);
}

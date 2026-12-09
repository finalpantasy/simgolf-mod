// tests/native/stuck_tag.mjs (card task-59): no text is left standing on the course, and
// every name tag belongs to a golfer or staff member. Hidden desktop, muted.
//   node tests/native/stuck_tag.mjs <label> <golfers: frosted_mint|original> <shots-dir>
//
// The bug: with the new HUD (jwe) and the Plus Jakarta Sans text (ui.font), the old build
// trays still run under the hidden HUD and draw their tooltips ("Tropical bush"). The
// text path of that font ignored the bottom-anchored view of a taller canvas, so the
// tooltips landed 120 px too high, outside the rectangle the new HUD puts back, and sat on
// the course for good. The Showcase Resort save shows it at once: white text over the
// pond at window pixel (1060..1150, 728..748) of a 1920x1080 window (canvas 1280x720).
//
// Checks: the label's box holds almost no white pixels (stuck: 179, clean: about 20) at load
// and after the pointer swept the course; every tag recorded by the golfer hooks (the
// "golfers:" lines of golf.log, SIMGOLF_GOLFERS_LOG=1) is a golfer or staff slot with its own
// name, and the same slot always carries the same name.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const lib = (f) => import(pathToFileURL(path.join(root, 'tools/mcp/simgolf/lib', f)).href);
const { Instances } = await lib('instances.js');
const { Symbols } = await lib('symbols.js');
const { UI } = await lib('ui.js');
const { bmpToPng } = await lib('png.js');

const [label, golfers, shotsDir] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}: ${what}`); if (!ok) fails++; };
const save = path.join(root, 'game', 'Saved Games', 'Showcase Resort.sve');
if (!fs.existsSync(save)) { console.log(`skip: ${save} missing`); process.exit(3); }
fs.mkdirSync(shotsDir, { recursive: true });

const instances = new Instances(root);
const inst = await instances.launch({
  mods: `[ui]\nfrontend=original\nhud=frosted_mint\nhud_density=jwe\ngolfers=${golfers}\n${process.env.STUCK_UI || ''}[art]\nart=${process.env.STUCK_ART || 'upscaled'}\n`,
  env: { SIMGOLF_DISPLAY: 'display=windowed;window=1920x1080' + (process.env.STUCK_DISPLAY || ''), SIMGOLF_GOLFERS_LOG: '1' },
});
const B = inst.bridge;
try {
  await instances.waitTitle(inst);
  const symbols = new Symbols(path.join(root, 'data', 'symbols.json'));
  const ui = new UI(inst, symbols);
  await ui.load(save);
  const logLines = () => fs.readFileSync(inst.log, 'utf8').split(/\r?\n/);
  await sleep(8000);

  // the presented picture (window pixels) as a BMP; saves a PNG too
  async function shot(name) {
    const bmp = path.resolve(shotsDir, name + '.bmp').replaceAll('\\', '/');
    await B.request('hdshot', { path: bmp });
    const buf = fs.readFileSync(bmp);
    fs.rmSync(bmp);
    fs.writeFileSync(path.join(shotsDir, name + '.png'), bmpToPng(buf));
    return buf;
  }
  // near-white pixels in a window rectangle of a BMP
  function whiteIn(buf, x0, y0, x1, y1) {
    const off = buf.readUInt32LE(10), w = buf.readInt32LE(18), h = buf.readInt32LE(22), bpp = buf.readUInt16LE(28) / 8;
    const stride = Math.ceil(w * bpp / 4) * 4;
    let n = 0;
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const row = h > 0 ? h - 1 - y : y, o = off + row * stride + x * bpp;
        if (buf[o] > 235 && buf[o + 1] > 235 && buf[o + 2] > 235) n++;
      }
    return n;
  }
  const LABEL = [1060, 728, 1150, 748];
  const MAX_WHITE = 80;

  const before = await shot('before');
  const wb = whiteIn(before, ...LABEL);
  check(wb <= MAX_WHITE, `no label left over the pond at load (white pixels ${wb}, stuck 179, clean about 20)`);

  // the tags of the latest recorded frame
  const lastTags = () => {
    const ls = logLines();
    let i = ls.length - 1;
    while (i >= 0 && !/golfers: frame \d+:/.test(ls[i])) i--;
    const tags = [];
    for (let j = i + 1; j < ls.length && !/golfers: frame \d+:/.test(ls[j]); j++) {
      const m = /tag slot (-?\d+) "([^"]*)" at (-?\d+),(-?\d+)/.exec(ls[j]);
      if (m) tags.push({ slot: +m[1], name: m[2], x: +m[3], y: +m[4] });
    }
    return tags;
  };
  const byName = new Map();   // slot -> names seen
  const odd = [];
  for (let y = 120; y <= 800; y += 90) {
    for (let x = 200; x <= 1800; x += 100) {
      await B.request('wmove', { x, y });
      await sleep(250);
      for (const t of lastTags()) {
        if (!byName.has(t.slot)) byName.set(t.slot, new Set());
        byName.get(t.slot).add(t.name);
        if (t.slot < 0 || (t.slot >= 152 && t.slot < 1000) || !t.name) odd.push({ at: [x, y], ...t });
      }
    }
  }
  await B.request('wmove', { x: 300, y: 300 });
  await sleep(1500);
  const after = await shot('after');
  const wa = whiteIn(after, ...LABEL);
  check(wa <= MAX_WHITE, `no label left over the pond after the pointer swept the course (white pixels ${wa})`);
  check(odd.length === 0, `every tag has a golfer or staff slot and a name (${odd.length} odd: ${JSON.stringify(odd.slice(0, 3))})`);
  const multi = [...byName].filter(([, n]) => n.size > 1);
  check(multi.length === 0, `each slot keeps one name (${multi.map(([s, n]) => `${s}: ${[...n].join('/')}`).join('; ')})`);
} finally {
  try { await instances.stop(inst.id); } catch { /* best effort */ }
}
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);

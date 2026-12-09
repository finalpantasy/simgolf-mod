// task-112 item 5: how fast do weeds spread with our defaults versus the original settings? Showcase Resort, every
// turf zone cleared (nobody covers anything), game speed raised by the bridge, weedy tiles (flag 0x800 of 0x53caf0)
// counted against the game tick. Hidden desktop, muted. Prints weedy tiles per sample and the gain per 1000 ticks.
//   node tests/native/weeds.mjs [seconds per variant]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const lib = (f) => import(pathToFileURL(path.join(root, 'tools/mcp/simgolf/lib', f)).href);
const { Instances } = await lib('instances.js');
const { Symbols } = await lib('symbols.js');
const { UI } = await lib('ui.js');
const secs = Number(process.argv[2] || 90);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const save = path.join(root, 'game', 'Saved Games', 'Showcase Resort.sve');
const all = { d: ['mod defaults', undefined], o: ['original settings', '[ui]'+String.fromCharCode(10)+'hud=original'+String.fromCharCode(10)+'golfers=original'+String.fromCharCode(10)+'reports=original'+String.fromCharCode(10)+'dialogs=original'+String.fromCharCode(10)] };
const variants = (process.argv[3] || 'do').split('').map((k) => all[k]);
const instances = new Instances(root);
for (const [name, mods] of variants) {
  const inst = await instances.launch({ mods, env: { SIMGOLF_DISPLAY: 'display=windowed;window=1280x720' } });
  const B = inst.bridge;
  try {
    await instances.waitTitle(inst);
    const symbols = new Symbols(path.join(root, 'data', 'symbols.json'));
    await new UI(inst, symbols).load(save);
    await sleep(3000);
    for (let r = 0; r < 64; r++) {
      await B.request('poke', { addr: 0x585850 + r * 0x4c + 0x10, type: 'u8', value: 255 });
      await B.request('poke', { addr: 0x585850 + r * 0x4c + 0x11, type: 'u8', value: 255 });
    }
    await sleep(Math.floor(Math.random() * 4000));   // a different random draw each run (the original runs are otherwise identical)
    await B.request('speed', { speed: 10 });
    const count = async () => {
      const v = (await B.request('peek', { addr: 0x53caf0, type: 'u16', count: 2500, stride: 2 })).value;
      return v.filter((x) => (x & 0x800) !== 0).length;
    };
    const tick = async () => Number(await symbols.read(B, 'tick'));
    const samples = [];
    const t0 = Date.now();
    while (Date.now() - t0 < secs * 1000) {
      samples.push([await tick(), await count()]);
      await B.request('key', { name: 'Return' });   // an end-of-month report waits for a key
      await sleep(10000);
    }
    samples.push([await tick(), await count()]);
    const [a, b] = [samples[0], samples[samples.length - 1]];
    console.log(`${name}: ${samples.map((s) => `t${s[0]}:${s[1]}`).join(' ')}  gain ${((b[1] - a[1]) / ((b[0] - a[0]) / 1000)).toFixed(3)} weedy tiles per 1000 ticks`);
  } finally {
    await instances.stopAll();
  }
}

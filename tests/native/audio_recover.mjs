// Card task-114c: when the sound device goes away the game opens the default one again ([fixes] audio_recover=1,
// default) instead of staying silent until restart. Muted runs use SDL's dummy driver, so the test sends the event
// SDL would send (bridge "audio_device") and reads golf.log.
//   node tests/native/audio_recover.mjs     (two hidden, muted games one after another; run inside the game lock)
// Pass, recover=1: "device was removed; opening the default one again", "device open again", and the mixer keeps
//   counting mixed seconds after it. recover=0 (original): the removal is logged and no device is opened again (the
//   faked event does not stop the dummy device, so the mixer itself is not checked there).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const lib = (f) => import(pathToFileURL(path.join(root, 'tools/mcp/simgolf/lib', f)).href);
const { Instances } = await lib('instances.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ' (' + detail + ')' : ''}`); if (!ok) failed++; };
const instances = new Instances(root);
const mixed = (log) => log.filter((l) => /^sound: mixed /.test(l)).map((l) => +/mixed ([\d.]+) s/.exec(l)[1]);
for (const recover of [1, 0]) {
  const inst = await instances.launch({ mods: `[fixes]\naudio_recover=${recover}\n` });
  const B = inst.bridge;
  try {
    await instances.waitTitle(inst);
    const lines = () => fs.readFileSync(inst.log, 'utf8').split(/\r?\n/);
    await sleep(11000);   // a first "mixed" line
    const r = await B.request('audio_device', { event: 'removed' });
    await sleep(23000);   // two more ten-second totals
    const log = lines();
    const tag = `recover=${recover}`;
    check(`${tag}: the removal reached the game`, log.some((l) => /sound: the audio device was removed/.test(l)), `device ${r.device}`);
    const again = log.findIndex((l) => /sound: device open again/.test(l));
    const m = mixed(log), atRemove = log.findIndex((l) => /device was removed/.test(l));
    const after = log.slice(Math.max(0, atRemove)).filter((l) => /^sound: mixed /.test(l)).map((l) => +/mixed ([\d.]+) s/.exec(l)[1]);
    if (recover) {
      check(`${tag}: a device is open again`, again >= 0, log[again] || '');
      check(`${tag}: the mixer runs on after it`, after.length >= 2 && after.at(-1) > after[0], after.join(' -> '));
    } else {
      check(`${tag}: no device opened again (original)`, again < 0);
    }
    console.log(`${tag}: totals ${m.join(', ')}`);
  } finally {
    await instances.stop(inst.id).catch(() => {});
  }
}
console.log(`audio recover: ${failed} failed`);
process.exit(failed ? 1 : 0);

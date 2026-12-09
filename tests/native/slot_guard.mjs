// tests/native/slot_guard.mjs (card task-87): the course view with the Landscape panel open
// runs without a crash and without wild reads. Hidden desktop, muted.
//   node tests/native/slot_guard.mjs <seconds> [exe]
//
// The bug: FUN_00462020 (golfer portrait drawing) indexes the 0x58-byte object table at
// 0x81ca6c with stack slots the decompiler lost (stack and return addresses). Natively that
// read lands on free address space (host_win32.c commits a zero page and logs "memory: the
// game read unmapped") or, for some stack positions, above 2 GB, where nothing can be
// committed: "crash: exception c0000005 ... (read ff1c3c46)" (the owner's tropical course, 0.1.1).
// gs_slot() (golf.slotguard.json) makes those reads null, so the log must hold neither line.
// Drives: Showcase Resort save, 3840x2160 render, Landscape dock button, hover and click
// the tiles and the course for <seconds>.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const lib = (f) => import(pathToFileURL(path.join(root, 'tools/mcp/simgolf/lib', f)).href);
const { Instances } = await lib('instances.js');
const { Symbols } = await lib('symbols.js');
const { UI } = await lib('ui.js');

const seconds = Number(process.argv[2] || 40);
const exe = process.argv[3];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) fails++; };
const save = path.join(root, 'game', 'Saved Games', 'Showcase Resort.sve');
if (!fs.existsSync(save)) { console.log(`skip: ${save} missing`); process.exit(3); }

const instances = new Instances(root);
const inst = await instances.launch({
  exe,
  mods: `[ui]\nfrontend=original\nhud=frosted_mint\nhud_density=jwe\ngolfers=frosted_mint\n[art]\nart=upscaled\n`,
  env: { SIMGOLF_DISPLAY: 'display=windowed;window=1920x1080;render=3840x2160' },
});
const B = inst.bridge;
let alive = true;
try {
  await instances.waitTitle(inst);
  const ui = new UI(inst, new Symbols(path.join(root, 'data', 'symbols.json')));
  await ui.load(save);
  await sleep(6000);
  await B.request('wclick', { x: 908, y: 1003 });   // Landscape dock button
  await sleep(2000);
  const t0 = Date.now();
  let step = 0;
  while (Date.now() - t0 < seconds * 1000) {
    const tile = 786 + 116 * (step % 5);
    await B.request('wmove', { x: tile, y: 860 });
    await sleep(300);
    await B.request('wclick', { x: tile, y: 860 });
    for (let k = 0; k < 6; k++) {
      await B.request('wmove', { x: 300 + ((step * 211 + k * 173) % 1400), y: 150 + ((step * 97 + k * 131) % 560) });
      await sleep(350);
    }
    await B.request('wclick', { x: 400 + ((step * 137) % 1100), y: 300 + ((step * 71) % 300) });
    await sleep(500);
    step++;
  }
} catch (e) {
  alive = false;
  console.log(`run error: ${e.message}`);
}
const log = fs.existsSync(inst.log) ? fs.readFileSync(inst.log, 'utf8') : '';
const crash = log.split(/\r?\n/).find((l) => l.startsWith('crash:'));
const wild = log.split(/\r?\n/).filter((l) => l.startsWith('memory: the game'));
check(alive, `the drive ran to the end (${seconds} s)`);
check(!crash, `no crash${crash ? ': ' + crash : ''}`);
check(wild.length === 0, `no wild reads or writes (${wild.length}${wild[0] ? ', first: ' + wild[0] : ''})`);
try { await instances.stop(inst.id); } catch { /* best effort */ }
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);

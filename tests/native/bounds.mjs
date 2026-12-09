// Card task-118: golf's unchecked table code ([fixes] bounds, port/src/port/golf/bounds_fixes.c).
//   node tests/native/bounds.mjs        (two hidden, muted games: bounds=1 then bounds=0; run inside the game lock)
// Through the bridge, on golf's own functions:
//   staff   all 64 staff/walker records marked in use, then FUN_00402970: bounds=1 gives -1 and the 76 bytes after
//           the table stay as they were; bounds=0 (original) writes a 65th record there.
//   files   130 saves in the instance's Saved Games, then FUN_0043d2a0 ("Saved Games\*.sve"): bounds=1 lists 100
//           and leaves the memory after the list and after the text buffer alone; bounds=0 lists all 130.
//   sprites FUN_0043d6f0 with a negative id, a negative frame and a cell past the table: bounds=1 gives the empty
//           cell 0x53ba48 each time; a normal sprite gives the same cell in both modes.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const lib = (f) => import(pathToFileURL(path.join(root, 'tools/mcp/simgolf/lib', f)).href);
const { Instances } = await lib('instances.js');
const { UI } = await lib('ui.js');
const { Symbols } = await lib('symbols.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ' (' + detail + ')' : ''}`); if (!ok) failed++; };
const instances = new Instances(root);
const symbols = new Symbols(path.join(root, 'data', 'symbols.json'));
const SAVE = path.join(root, 'game', 'Saved Games', 'Showcase Resort.sve');
const normal = {};
for (const bounds of [1, 0]) {
  const inst = await instances.launch({ mods: `[fixes]\nbounds=${bounds}\nre_bounds=${bounds}\n`, env: { SIMGOLF_PRO_SETUP: 'original' } });
  const B = inst.bridge;
  const tag = `bounds=${bounds}`;
  const peek = async (addr, count) => (await B.request('peek', { addr, type: 'u8', count })).value;
  const call = async (addr, args) => (await B.request('call', { addr, args }, 60000)).result | 0;
  try {
    await instances.waitTitle(inst);
    await new UI(inst, symbols).load(SAVE);
    await sleep(3000);
    await B.request('pause', {}).catch(() => {});
    // ---- staff
    const staff = await B.request('staff'), base = staff.base, capacity = staff.capacity, stride = staff.stride;
    const table = await peek(base, capacity * stride), after = await peek(base + capacity * stride, stride);
    for (let i = 0; i < capacity; i++) {
      await B.request('poke', {addr:base+i*stride+0x12,type:'u8',value:1});
      await B.request('poke', {addr:base+i*stride+0x13,type:'u8',value:1});
    }
    const r = await call(0x402970, [0xfa]);
    const after2 = await peek(base + capacity * stride, stride);
    const same = after.every((v, i) => v === after2[i]);
    check(`${tag}: relocated staff pool full, allocator refuses`, r === -1, `returned ${r}`);
    check(`${tag}: nothing written after relocated staff storage`, same);
    for (let i = 0; i < capacity * stride; i += 256) await B.request('poke', { addr: base + i, type: 'bytes', value: Buffer.from(table.slice(i, i + 256)).toString('hex') });
    // ---- files
    const saves = path.join(inst.dir, 'user', 'Saved Games');
    const have = fs.readdirSync(saves).filter((f) => /\.sve$/i.test(f)).length;
    for (let i = 0; have + i < 130; i++) fs.writeFileSync(path.join(saves, `Bounds ${String(i).padStart(3, '0')}.sve`), 'x');
    const listEnd = await peek(0x80b130 + 10000, 64), textEnd = await peek(0x51a068 + 4096, 64);
    await B.request('poke', { addr: 0x51a068, type: 'str', value: 'Saved Games\\*.sve' });
    const n = await call(0x43d2a0, [0x51a068, 0x4e9a84, 0x4e9a84]);
    const listEnd2 = await peek(0x80b130 + 10000, 64), textEnd2 = await peek(0x51a068 + 4096, 64);
    const untouched = listEnd.every((v, i) => v === listEnd2[i]) && textEnd.every((v, i) => v === textEnd2[i]);
    if (bounds) {
      check(`${tag}: the file list stops at 100`, n === 100, `${n} listed`);
      check(`${tag}: nothing written past the list or the text buffer`, untouched);
    } else check(`${tag}: the original lists every file (130 or more)`, n >= 130, `${n} listed, memory after ${untouched ? 'untouched' : 'overwritten'}`);
    // ---- sprites
    const empty = 0x53ba48;
    const bad = [await call(0x43d6f0, [-5, 0, 0]), await call(0x43d6f0, [0x1ec, -1, 0]), await call(0x43d6f0, [0x1ec, 0, 100000])];
    const good = await call(0x43d6f0, [0x1ec, 0, 1]);
    if (bounds) check(`${tag}: bad sprite indices give the empty cell`, bad.every((v) => v === empty), bad.map((v) => (v >>> 0).toString(16)).join(' '));
    else console.log(`${tag}: bad sprite indices give ${bad.map((v) => (v >>> 0).toString(16)).join(' ')} (the original: other memory)`);
    normal[bounds] = good;
    if (!bounds) check('a normal sprite gives the same cell in both modes', normal[0] === normal[1] && good !== empty, `${(normal[1] >>> 0).toString(16)} / ${(good >>> 0).toString(16)}`);
  } catch (e) {
    check(`${tag}: ran`, false, e.message);
  } finally {
    await instances.stop(inst.id).catch(() => {});
  }
}
console.log(`bounds: ${failed} failed`);
process.exit(failed ? 1 : 0);

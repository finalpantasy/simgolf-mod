// tests/native/hole_time.mjs (card task-114, GitHub issue 2 by cvanderlinden): Time to Play climbs every year
// because hole 1's start tick read one byte of the game clock. Hidden desktop, muted.
//
//   node tests/native/hole_time.mjs <label> [exe]       exe: another golf.exe (the build before the fix)
//
// 1. Start ticks: play the Showcase Resort save 4000 frames in turbo; every golfer who is on hole 1 must carry a
//    start tick within 3000 ticks of the clock (the bug stamped -128..127).
// 2. Repair: hole 1 gets 50 rounds averaging 600 minutes, hole 2 and 3 average 17 and 14; the load pass
//    (FUN_00449540, called through the bridge) must bring hole 1 down to the median of the others (17 minutes).
//    Minutes = time total (0x575c9c + h * 0x208) / rounds (0x575ad0 + h * 0x208) / 40.
// Prints ok / FAIL lines. Exit 0 pass, 1 fail, 3 cannot run.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const lib = (f) => import(pathToFileURL(path.join(root, 'tools/mcp/simgolf/lib', f)).href);
const { Instances } = await lib('instances.js');
const { Symbols } = await lib('symbols.js');
const { UI } = await lib('ui.js');
const [label, exe, fixArg] = process.argv.slice(2);
const repairEnabled = fixArg !== '0';
const testMods = ['[fixes]', 'hole_time=' + (repairEnabled ? 1 : 0), '[ui]', 'frontend=original', 'hud=original'].join('\n');
const save = process.env.SIMGOLF_HOLE_TIME_SAVE || path.join(root, 'game', 'Saved Games', 'Showcase Resort.sve');
if (!fs.existsSync(save)) { console.log(`cannot run: ${save} missing`); process.exit(3); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const check = (ok, what) => { checks++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}: ${what}`); if (!ok) fails++; };

const instances = new Instances(root);
const inst = await instances.launch({ mods: testMods, exe, env: { SIMGOLF_MUTE: '1', SIMGOLF_DISPLAY: 'hd=0;art=original;vsync=0;fps=0' } });
const B = inst.bridge;
const pk = async (addr, type, extra = {}) => (await B.request('peek', { addr, type, ...extra })).value;
try {
  await instances.waitTitle(inst);
  const symbols = new Symbols(path.join(root, 'data', 'symbols.json'));
  const ui = new UI(inst, symbols);
  await ui.load(save);
  await sleep(2000);
  await B.request('speed', { turbo: true });
  let seenOn1 = 0, allStartsNormal = true;
  for (let left = repairEnabled ? 4000 : 0; left > 0; left -= 500) {
    await B.request('step', { frames: Math.min(500, left) });
    const sampleTick = await pk(0x834170, 'u32');
    const holes = await pk(0x5794b8 + 0x21, 'i8', { count: 152, stride: 256 });
    const starts = await pk(0x5794b8 + 0xc0, 'i32', { count: 152, stride: 256 });
    const on1 = starts.filter((_, i) => holes[i] === 1);
    seenOn1 += on1.length;
    allStartsNormal &&= on1.every((s) => Math.abs(sampleTick - s) < 3000);
    console.log(`clock ${sampleTick}; ${on1.length} golfers on hole 1, start ticks ${JSON.stringify(on1.slice(0, 8))}`);
  }
  const tick = await pk(0x834170, 'u32');
  check(tick > 1000, `the clock is past a byte (${tick})`);
  if (repairEnabled) {
    check(seenOn1 > 0, 'golfers are on hole 1 during the 4000-frame run');
    check(allStartsNormal, 'every observed start tick on hole 1 is close to the clock');
  }

  // repair
  const REC = 0x208, R = 0x575ad0, T = 0x575c9c;
  const setHole = async (h, rounds, minutes) => {
    await B.request('poke', { addr: R + h * REC, type: 'i32', value: rounds });
    await B.request('poke', { addr: T + h * REC, type: 'i32', value: rounds * minutes * 40 });
  };
  await setHole(1, 50, 600); await setHole(2, 50, 17); await setHole(3, 50, 14);
  for (let h = 4; h <= 18; h++) await setHole(h, 0, 0);
  await B.request('call', { addr: 0x449540, args: [] });
  const r1 = await pk(R + REC, 'i32'), t1 = await pk(T + REC, 'i32');
  const min1 = Math.round(t1 / r1 / 40);
  console.log(`hole 1 after the load pass: ${min1} minutes per round`);
  check(repairEnabled ? min1 >= 14 && min1 <= 17 : min1 === 600, repairEnabled ? `hole 1 repaired from 600 to ${min1} minutes (the median of the others)` : 'hole_time=0 leaves the historical 600-minute total alone');
  // a normal hole 1 stays as it is
  await setHole(1, 50, 20);
  await B.request('call', { addr: 0x449540, args: [] });
  const t1b = await pk(T + REC, 'i32');
  check(Math.round(t1b / 50 / 40) === 20, 'a normal hole 1 (20 minutes) is left alone');
  // PR #3: a real save can retain a golfer's old truncated start tick even after
  // the accumulated course total was repaired. Keep that golfer waiting while
  // the menus serialize the fixture, then load it in a fresh hidden game.
  await B.request('pause');
  const base = 0x5794b8, stride = 0x100;
  const fixtureHoles = await pk(base + 0x21, 'i8', { count: 152, stride });
  const modes = await pk(base + 0x18, 'u8', { count: 152, stride });
  const flags = await pk(base + 0x19, 'u8', { count: 152, stride });
  const partners = await pk(base + 0xa2, 'i16', { count: 152, stride });
  const slot = fixtureHoles.findIndex((h, i) => {
    const p = partners[i];
    return h >= 1 && h <= 18 && modes[i] === 0 && !(flags[i] & 0xf0) &&
      p >= 0 && p < 152 && partners[p] === i && fixtureHoles[p] >= 1 && fixtureHoles[p] <= 18;
  });
  check(slot >= 0, 'a regular active golfer is available for the poked hole-1 fixture');
  if (slot < 0) throw new Error('no regular hole-1 golfer for the fixture');
  const record = base + slot * stride;
  const partner = partners[slot], partnerRecord = base + partner * stride;
  // A long negative wait holds both linked golfers through the save menus.
  await B.request('poke', { addr: partnerRecord + 0x9e, type: 'i16', value: -32767 });
  await B.request('poke', { addr: record + 0x21, type: 'i8', value: 1 });
  await B.request('poke', { addr: record + 0x9e, type: 'i16', value: -32767 });
  await B.request('poke', { addr: record + 0xc0, type: 'i32', value: -87 });
  await B.request('resume');
  const fixture = await ui.save('Hole Time Golfer Fixture');
  await B.request('pause');
  check(fixture.bytes > 100000, 'the corrupted golfer fixture was serialized by the real save path');
  check(await pk(record + 0x21, 'i8') === 1 && await pk(record + 0xc0, 'i32') === -87,
    'the waiting golfer still carries hole 1 and start -87 when saved');
  await instances.stop(inst.id);

  const loaded = await instances.launch({ mods: testMods, exe,
    env: { SIMGOLF_MUTE: '1', SIMGOLF_DISPLAY: 'hd=0;art=original;vsync=0;fps=0' } });
  const back = loaded.bridge;
  const read = async (addr, type) => (await back.request('peek', { addr, type })).value;
  await instances.waitTitle(loaded);
  await new UI(loaded, symbols).load(fixture.saved);
  await back.request('pause');
  const loadedTick = await read(0x834170, 'i32');
  const loadedStart = await read(record + 0xc0, 'i32');
  const loadedHole = await read(record + 0x21, 'i8');
  const loadedPartner = await read(record + 0xa2, 'i16');
  const partnerHole = await read(partnerRecord + 0x21, 'i8');
  check(loadedPartner === partner && partnerHole >= 1 && partnerHole <= 18,
    'the real load preserves an active linked partner for the hole-2 transition');
  console.log(`saved golfer ${slot}: loaded clock ${loadedTick}, hole ${loadedHole}, start ${loadedStart}`);
  check(loadedTick > 255 && loadedHole === 1, 'the real load restores the waiting hole-1 golfer past clock 255');
  check(repairEnabled ? loadedStart > 127 && loadedStart <= loadedTick && loadedTick - loadedStart < 3000 : loadedStart === -87,
    repairEnabled ? 'load re-stamps the saved -87 start near the current clock' : 'hole_time=0 preserves the saved -87 start');

  // Exercise golf's actual hole-completion routine. This direct invocation
  // proves timing/accounting, not a visually played stroke or walking animation.
  const timeBeforeFinish = await read(T + REC, 'i32');
  const finishTick = loadedTick + 80;
  await back.request('poke', { addr: 0x834170, type: 'i32', value: finishTick });
  await back.request('poke', { addr: record + 0x9e, type: 'i16', value: 0 });
  await back.request('call', { addr: 0x427380, args: [slot] });
  const finishedHole = await read(record + 0x21, 'i8');
  const roundsAfter = await read(R + REC, 'i32');
  const timeAfterFinish = await read(T + REC, 'i32');
  const minutesAfter = timeAfterFinish / Math.max(1, roundsAfter) / 40;
  console.log(`golfer ${slot} after completion: hole ${finishedHole}, rounds ${roundsAfter}, ` +
    `time added ${timeAfterFinish - timeBeforeFinish}, hole-1 minutes ${minutesAfter.toFixed(3)}`);
  check(finishedHole === 2, 'the loaded golfer actually completes hole 1 and advances to hole 2');
  check(timeAfterFinish - timeBeforeFinish === Math.floor((finishTick - loadedStart) / 2),
    'completion adds only the elapsed time since the loaded start');
  check(repairEnabled ? minutesAfter > 0 && minutesAfter <= 21 : minutesAfter > 21,
    repairEnabled ? 'hole 1 minutes stay normal after that golfer finishes' : 'hole_time=0 exposes the old inflated completion time');
  // Exact repair boundaries, using the same real post-load hook while paused.
  const boundary = async (clock, hole, start, expected, what) => {
    await back.request('poke', { addr: 0x834170, type: 'i32', value: clock });
    await back.request('poke', { addr: record + 0x21, type: 'i8', value: hole });
    await back.request('poke', { addr: record + 0xc0, type: 'i32', value: start });
    await back.request('call', { addr: 0x449540, args: [] });
    check(await read(record + 0xc0, 'i32') === expected, what);
  };
  await boundary(255, 1, -87, -87, 'clock 255 does not trigger the golfer repair');
  await boundary(finishTick, 1, -129, -129, 'start -129 lies outside the signed-byte repair range');
  await boundary(finishTick, 1, -128, repairEnabled ? finishTick : -128, 'start -128 follows the switch at the lower boundary');
  await boundary(finishTick, 1, 127, repairEnabled ? finishTick : 127, 'start 127 follows the switch at the upper boundary');
  await boundary(finishTick, 1, 128, 128, 'start 128 is left alone');
  await boundary(finishTick, 2, -87, -87, 'a golfer on hole 2 is left alone');
} catch (e) {
  console.log(`ERROR ${label}: ${e.stack || e}`);
  console.log(instances.tail(inst, 20));
  fails++;
} finally {
  await instances.stopAll();
}
console.log(`${fails ? 'FAIL' : 'PASS'} ${label}: ${checks - fails}/${checks} checks`);
process.exit(fails ? 1 : 0);

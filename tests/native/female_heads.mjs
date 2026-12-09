// tests/native/female_heads.mjs (card task-6): the official v1.03 fix, "a crash when selecting
// female golfer heads (theme packs, imported heads)". Hidden desktop, muted, through the game bridge,
// on the Showcase Resort save. Run by tests/native/female_heads.sh; not for hand use.
//
//   node tests/native/female_heads.mjs <label> <fix 1|0> <shots-dir>
//
// FUN_00462020 builds a golfer's palette and writes its default colours back into the golfer record.
// v1.02 takes the default skin from a per head table (stride 0x44, 19 male entries at 0x4d55e8, then
// the female ones 20 entries on at 0x4d5b38) with no bound: a custom head (index 19 and up, the
// heads\F*.pcx of theme packs and imports) reads past the table, and that byte is stored as the
// golfer's skin and used as a palette object index (the crash). v1.03 takes `record % 4` for those.
//
// For every female head the game lists (and every custom index up to the cap 0x48, a full theme pack),
// slot 0x99 (the customisation screen's preview golfer) is pointed at a golfer record with that head,
// not yet customised (+0x0a == 0), the function is called, and the skin it wrote (+0x05) is checked:
//   fix 1  built-in heads keep the table skin, custom heads get record % 4 (v1.03), all in range
//   fix 0  [fixes] female_heads=0: every head gets the table byte, as in v1.02
// The game must answer the bridge after every call and golf.log must show no crash.
// Prints "ok" / "FAIL" lines; exit 0 when none failed, 1 otherwise, 3 when it cannot run.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const lib = (f) => import(pathToFileURL(path.join(root, 'tools/mcp/simgolf/lib', f)).href);
const { Instances } = await lib('instances.js');
const { Symbols } = await lib('symbols.js');
const { UI } = await lib('ui.js');

const [label, fixArg, shotsDir] = process.argv.slice(2);
const fix = fixArg !== '0';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}: ${what}`); if (!ok) fails++; };

const save = path.join(root, 'game', 'Saved Games', 'Showcase Resort.sve');
if (!fs.existsSync(save)) { console.log(`skip: ${save} missing`); process.exit(3); }
fs.mkdirSync(shotsDir, { recursive: true });

let SLOT = 0x99;                   // a golfer slot whose record index is not a multiple of 4 (picked below)
const REC = 0x4d60a9;              // golfer record +0x00: flags (bit 7 = female), record stride 0x230
const HEAD = 0x4d60aa, SKIN = 0x4d60af, CUSTOM = 0x4d60b4;
const TABLE_M = 0x4d55e8, TABLE_F = 0x4d5b38, STRIDE = 0x44;
const BUILTIN = 0x13, CAP = 0x48;

const instances = new Instances(root);
const inst = await instances.launch({ mods: `[fixes]\nfemale_heads=${fix ? 1 : 0}\n` });
const B = inst.bridge;
try {
  await instances.waitTitle(inst);
  const symbols = new Symbols(path.join(root, 'data', 'symbols.json'));
  const ui = new UI(inst, symbols);
  await ui.load(save);
  await symbols.write(B, 'paused_in_game', 1);
  await sleep(1500);
  const logLines = () => fs.readFileSync(inst.log, 'utf8').split(/\r?\n/);

  const peek = async (a, type, count) => (await B.request('peek', { addr: a, type, ...(count ? { count } : {}) })).value;
  const poke = (a, type, value) => B.request('poke', { addr: a, type, value });
  const s8 = (v) => (v << 24) >> 24;

  const femaleCount = await peek(0x59b76c, 'i32');
  const maleCount = await peek(0x59b770, 'i32');
  const rec = await peek(0x57956e + SLOT * 0x100, 'i16');
  console.log(`${label}: fix ${fix ? 'on' : 'off'}, heads female ${femaleCount} male ${maleCount}, slot 0x99 record ${rec}`);
  check(femaleCount >= BUILTIN && femaleCount <= CAP, `the game lists ${femaleCount} female heads (19 built in plus heads\\F*.pcx)`);
  // slot 0x99 (the customisation preview) is reset by the game, so use a placed golfer: a record with
  // record % 4 != 0 makes the v1.03 rule distinguishable from a constant 0
  let r = -1;
  for (let sl = 0; sl < 0x99 && r < 0; sl++) {
    const rr = await peek(0x57956e + sl * 0x100, 'i16');
    if (rr > 0 && rr < 0x200 && rr % 4 !== 0) { SLOT = sl; r = rr; }
  }
  check(r > 0, `a golfer slot with record % 4 != 0 (slot ${SLOT}, record ${r})`);
  await poke(0x5794d0 + SLOT * 0x100, 'u8', 0);   // not a celebrity (they take fixed colours)
  const o = r * 0x230;

  // the built-in skins: the range a skin may have
  const builtin = [];
  for (let h = 0; h < BUILTIN; h++) builtin.push(s8(await peek(TABLE_F + h * STRIDE, 'u8')), s8(await peek(TABLE_M + h * STRIDE, 'u8')));
  const lo = Math.min(...builtin), hi = Math.max(...builtin, 3);
  console.log(`${label}: built-in skins ${lo}..${hi}`);

  const heads = [];
  for (let h = 0; h < Math.max(femaleCount, CAP); h++) heads.push(h);
  let bad = 0, wrong = 0, dead = 0;
  const outOfTable = [];
  for (const female of [1, 0]) {
    const table = female ? TABLE_F : TABLE_M;
    const flags = await peek(REC + o, 'u8');
    await poke(REC + o, 'u8', female ? flags | 0x80 : flags & 0x7f);
    for (const h of female ? heads : heads.filter((x) => x >= BUILTIN)) {
      await poke(HEAD + o, 'u8', h);
      await poke(CUSTOM + o, 'i32', 0);
      await poke(SKIN + o, 'u8', 0x55);
      const res = await B.request('call', { addr: 0x462020, args: [SLOT] });
      if (!res || !res.ok) { dead++; check(false, `${female ? 'female' : 'male'} head ${h}: the game stopped answering`); break; }
      const skin = s8(await peek(SKIN + o, 'u8'));
      const tableByte = s8(await peek(table + h * STRIDE, 'u8'));
      const expect = fix && h >= BUILTIN ? r % 4 : tableByte;
      if (skin !== expect) { wrong++; if (wrong <= 6) console.log(`${label}:   ${female ? 'female' : 'male'} head ${h}: skin ${skin}, expected ${expect}`); }
      if (skin < lo || skin > hi) { bad++; if (female) outOfTable.push(`${h}:${skin}`); }
    }
  }
  const tag = fix ? 'v1.03 rule' : 'v1.02 rule (table byte for every head)';
  check(wrong === 0, `every head's skin follows the ${tag} (${wrong} differ)`);
  if (fix) check(bad === 0, `no head leaves a skin outside ${lo}..${hi} (${bad})`);
  else console.log(`${label}: v1.02 leaves ${bad} heads with a skin outside ${lo}..${hi}; female ${outOfTable.slice(0, 12).join(' ')}${outOfTable.length > 12 ? ' ...' : ''}`);
  check(dead === 0 && (await B.request('ping', {})).ok, 'the game answers after every head');

  // a real frame with the edited golfer on screen, then no crash in the log
  await symbols.write(B, 'paused_in_game', 0);
  await sleep(3000);
  try {
    const bmp = path.resolve(shotsDir, 'after.bmp').replaceAll('\\', '/');
    await B.request('screenshot', { path: bmp, fresh: 3 });
  } catch (e) { console.log(`${label}: (shot failed: ${e.message})`); }
  check((await B.request('ping', {})).ok, 'the game still runs after unpausing');
  check(logLines().filter((l) => /crash|exception|FATAL/i.test(l)).length === 0, 'no crash in golf.log');
} catch (e) {
  console.log(`FAIL ${label}: ${e.stack || e.message}`);
  fails++;
} finally {
  try { await instances.stop(inst.id); } catch { /* gone */ }
}
process.exit(fails ? 1 : 0);

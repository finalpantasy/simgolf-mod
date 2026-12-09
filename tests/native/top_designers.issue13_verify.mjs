// Issue 13: open Top Ten Designers from the Reports dock, verify its native snapshot and local Escape,
// then switch reports off and verify the original board remains reachable. Run under tools/gamelock.sh.
//   node tests/native/top_designers.issue13_verify.mjs
// Optional: SIMGOLF_GAME_DIR and ISSUE13_SAVE select a private game mirror and read-only fixture save.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { Instances } from '../../tools/mcp/simgolf/lib/instances.js';
import { Symbols } from '../../tools/mcp/simgolf/lib/symbols.js';
import { UI } from '../../tools/mcp/simgolf/lib/ui.js';
import { visibleWindows } from '../../tools/mcp/simgolf/lib/visible.js';

if (!process.env.GAMELOCK_SLOT) {
  console.log('NOT_RUN: shared game lock required');
  process.exit(3);
}

const root = path.resolve(import.meta.dirname, '../..');
const gameDir = path.resolve(process.env.SIMGOLF_GAME_DIR || path.join(root, 'build', 'native_run', 'game'));
const save = path.resolve(process.env.ISSUE13_SAVE || path.join(gameDir, 'Saved Games', 'Showcase Resort.sve'));
const exe = path.resolve(process.env.ISSUE13_EXE || path.join(root, 'build', 'native', 'golf.exe'));
const out = path.join(root, 'build', 'issue13-top-designers', new Date().toISOString().replaceAll(':', '-'));
fs.mkdirSync(out, { recursive: true });
const hash = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const sourceSaveHash = fs.existsSync(save) ? hash(save) : null;
const sourceFiles = ['port/src/port/ghidra_prelude.h', 'port/src/port/golf/reports_hooks.c', 'port/src/port/reports_frosted.h',
  'port/src/port/reports_game.c', 'port/src/port/ui/ui_gallery.c', 'port/src/port/ui/ui_pages.c', 'port/tools/translate/golf.reports.json'];
const lines = [];
const say = (s) => { console.log(s); lines.push(s); };
let checks = 0, failed = false, inst;
const check = (ok, name, detail = '') => {
  checks++;
  say(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` (${detail})` : ''}`);
  if (!ok) failed = true;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Preserve evidence belonging to other test controllers.
Instances.prototype.sweep = function () {};
const instances = new Instances(root);
const watchdog = setTimeout(async () => {
  say('FAIL: 240-second watchdog');
  await instances.stopAll();
  fs.writeFileSync(path.join(out, 'result.txt'), lines.join('\n') + '\n');
  process.exit(1);
}, 240000);

const wait = async (fn, ms = 20000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const value = await fn();
    if (value) return value;
    await sleep(150);
  }
  return null;
};

try {
  if (!fs.existsSync(path.join(gameDir, 'Data'))) throw new Error(`game mirror missing Data folder: ${gameDir}`);
  if (!fs.existsSync(save)) throw new Error(`fixture save missing: ${save}`);
  if (!fs.existsSync(exe)) throw new Error(`native executable missing: ${exe}`);
  fs.writeFileSync(path.join(out, 'identity.json'), JSON.stringify({ scenario: 'Reports dock item 11, native page and original fallback',
    game_dir: gameDir, save, source_save_sha256: sourceSaveHash, verifier_sha256: hash(import.meta.filename),
    exe: { path: exe, sha256: hash(exe) }, sources: Object.fromEntries(sourceFiles.map((f) => [f, hash(path.join(root, f))])) }, null, 2) + '\n');

  inst = await instances.launch({ gameDir, exe,
    mods: '[ui]\nfrontend=original\nhud=frosted_mint\ndialogs=frosted_mint\nreports=frosted_mint\n',
    env: { SIMGOLF_FRONTEND: 'original', SIMGOLF_DIALOGS: 'frosted_mint', SIMGOLF_REPORTS: 'frosted_mint',
      SIMGOLF_ART_DEFAULT: 'original', SIMGOLF_PRO_SETUP: 'original', SIMGOLF_REPORTS_LOG: '1', SIMGOLF_SEED: '12345',
      SIMGOLF_DISPLAY: 'display=windowed;window=1920x1080', SIMGOLF_MUTE: '1', SIMGOLF_HEADLESS: '1' } });
  const B = inst.bridge, ui = new UI(inst, new Symbols(path.join(root, 'data', 'symbols.json')));
  const logLines = () => fs.readFileSync(inst.log, 'utf8').split(/\r?\n/);
  const mark = () => Math.max(0, logLines().length - 1);
  const waitLog = (from, re, ms = 20000) => wait(() => logLines().slice(from).find((line) => re.test(line)), ms);
  const shot = async (name) => {
    const result = await instances.screenshot(inst, path.join(out, `${name}.png`), 2, true);
    check(fs.statSync(result.path).size > 1000, `${name} screenshot captured`);
  };
  const click = async (x, y, ms = 800) => {
    await B.request('wmove', { x, y });
    await sleep(180);
    await B.request('wclick', { x, y });
    await sleep(ms);
  };
  const openDock = async ({ clearPriorUi = true } = {}) => {
    // A freshly loaded course starts with the tray open, so clear it before the first route.
    // After closing the native page locally, the bar is still active; two Escapes there
    // collapse the bar and then open the game menu instead of returning to the course.
    if (clearPriorUi) {
      await B.request('key', { name: 'Escape' }); await sleep(400);
      await B.request('key', { name: 'Escape' }); await sleep(500);
    } else {
      await B.request('key', { name: 'Escape' }); await sleep(400);
    }
    await click(36, 1044, 800);   // expand the course toolbar
    await click(236, 1044, 900); // Reports
  };
  const selectDesigners = async (from) => {
    await click(960, 222 + 56 * 11, 1200); // Reports > item 11, Top Ten Designers
    if (!await waitLog(from, /reports: open 36 native 1/, 20000)) return null;
    // Layout diagnostics are emitted only when geometry changes, so reopening
    // the same page can reuse its geometry while requiring a fresh open event.
    return wait(() => logLines().findLast((line) => /reports: layout kind 36 target /.test(line)), 10000);
  };

  check(visibleWindows([inst.pid]).length === 0, 'game stays on the hidden desktop');
  const priority = execFileSync('powershell.exe', ['-NoProfile', '-Command', `(Get-Process -Id ${inst.pid}).PriorityClass.ToString()`], { encoding: 'utf8', windowsHide: true }).trim();
  check(priority === 'BelowNormal', 'game process runs BelowNormal', priority);
  await instances.waitTitle(inst);
  const loaded = await ui.load(save);
  check(!!loaded, 'Showcase Resort save loads into the private test user folder');
  await sleep(1600);

  let from = mark();
  await openDock();
  await shot('reports-dock-open');
  say('DOCK DIAGNOSTIC ' + logLines().slice(from).filter((line) => /hud: (click|state|bar|tray)/.test(line)).join(' | '));
  let layout = await selectDesigners(from);
  await shot('after-item-11-click');
  check(!!layout, 'Reports dock item 11 opens native Top Ten Designers');
  if (!layout) throw new Error('native Top Ten Designers page did not publish a layout');
  const table = /target (\d+)x(\d+) panel (-?\d+),(-?\d+),(\d+),(\d+)/.exec(layout);
  check(!!table, 'native page publishes its rendered panel bounds');
  if (table) {
    const [, sw, sh, px, py, pw, ph] = table.map((v) => v === undefined ? v : Number(v));
    check(+px >= 0 && +py >= 0 && +px + +pw <= +sw && +py + +ph <= +sh,
      'native panel fits the actual render target', `${sw}x${sh} panel ${px},${py},${pw},${ph}`);
  }
  const dataLines = logLines().slice(from).filter((line) => /reports: designer row \d+ /.test(line));
  const rows = dataLines.map((line) => {
    const m = /reports: designer row (\d+) name="([^"]*)" course="([^"]*)" fun=(-?\d+) skill=(-?\d+) cash=(-?\d+) multiplier=(-?\d+) score=(-?\d+)/.exec(line);
    return m && { rank: +m[1], name: m[2], course: m[3], fun: +m[4], skill: +m[5], cash: +m[6], multiplier: +m[7], score: BigInt(m[8]) };
  });
  check(rows.length > 0 && rows.length <= 10 && rows.every(Boolean), 'page snapshot contains up to ten parsed ranked records', String(rows.length));
  for (const row of rows.filter(Boolean)) {
    const expected = BigInt((row.fun + Math.trunc(row.cash / 10) + row.skill) * row.multiplier);
    check(row.name.length > 0 && row.course.length > 0 && row.score === expected,
      `row ${row.rank} uses the legacy Fun + Skill + Cash/10 score, weighted by difficulty`,
      `${row.name}: ${row.fun}+${row.skill}+${Math.trunc(row.cash / 10)} x${row.multiplier} = ${row.score}`);
  }
  say('SNAPSHOT ' + JSON.stringify(rows.filter(Boolean).map((r) => ({ ...r, score: r.score.toString() }))));
  await sleep(600);
  await shot('native-top-ten');
  from = mark();
  await B.request('key', { name: 'Escape' });
  const closed = await waitLog(from, /reports: closed 36 \(/, 10000);
  check(!!closed, 'Escape closes the native page locally');
  await sleep(500);
  await shot('after-native-escape');

  // Display fixture only: preserve raw legacy and UTF-8 name bytes, including
  // fields that occupy all 64 bytes without a terminator. Never save this table.
  const accented = Buffer.from('Ren\xe9e', 'latin1');
  const utf8Name = Buffer.from('Jos\u00e9', 'utf8');
  const bounded = Buffer.from('BOUND'.padEnd(64, 'X'), 'ascii');
  for (let rank = 0; rank < 10; rank++) {
    const record = Buffer.alloc(0x9c);
    const name = rank === 0 ? accented : rank === 1 ? utf8Name : rank === 2 ? bounded : Buffer.from(`Fixture ${rank + 1}`);
    name.copy(record, 0, 0, 64);
    (rank === 2 ? Buffer.alloc(64, 67) : Buffer.from(`Private Course ${rank + 1}`)).copy(record, 0x40);
    record.writeInt32LE(1000000 - rank * 1000, 0x80);
    record.writeInt32LE(1234, 0x84);
    record.writeInt32LE(123450, 0x88);
    record.writeInt16LE(3, 0x96);
    await B.request('poke', { addr: 0x541ce0 + rank * 0x9c, type: 'bytes', value: record.toString('hex') });
  }
  from = mark();
  await openDock({ clearPriorUi: false });
  layout = await selectDesigners(from);
  check(!!layout, 'native page reopens through the actual Reports item');
  if (!layout) throw new Error('fixture Top Ten page did not open');
  const rawLog = fs.readFileSync(inst.log);
  check(rawLog.includes(Buffer.concat([Buffer.from('name="'), accented, Buffer.from('"')])), 'legacy accented name bytes survive the snapshot');
  check(rawLog.includes(Buffer.concat([Buffer.from('name="'), utf8Name, Buffer.from('"')])), 'UTF-8 accented name bytes survive the snapshot');
  check(rawLog.includes(Buffer.concat([Buffer.from('name="'), bounded, Buffer.from('" course="'), Buffer.alloc(64, 67), Buffer.from('"')])),
    'unterminated designer and course fields remain bounded to 64 bytes');
  check(logLines().slice(from).filter((line) => /reports: designer row \d+ /.test(line)).length === 10, 'fixture publishes exactly ten records');
  await shot('native-top-ten-accented-bounded-fixture');
  const closeCoords = /close (\d+),(\d+)/.exec(layout);
  check(!!closeCoords, 'page publishes actual Close coordinates');
  if (!closeCoords) throw new Error('missing Close coordinates');
  from = mark();
  await click(+closeCoords[1], +closeCoords[2], 600);
  check(!!await waitLog(from, /reports: closed 36 \(/, 10000), 'Close button dismisses the native page locally');
  await shot('after-native-close');

  const switched = await B.request('mods_set', { key: 'ui.reports', value: 'original', persist: 0 });
  say('REPORTS MODE ' + String(switched.text || switched.result || 'original requested'));
  const reportMode = await B.request('mods_get', { key: 'ui.reports' });
  say('REPORTS MODE READBACK ' + JSON.stringify(reportMode));
  await sleep(400);
  from = mark();
  await openDock({ clearPriorUi: false });
  await shot('fallback-reports-dock-open');
  await click(960, 222 + 56 * 11, 1200);
  say('FALLBACK NAV DIAGNOSTIC ' + logLines().slice(from).filter((line) => /hud: (click|state|bar|tray|esc)|reports:/.test(line)).join(' | '));
  const fallback = await waitLog(from, /reports: Top Ten Designers uses the original board/, 15000);
  check(!!fallback, 'the same Reports item falls back to the original board when reports are off');
  if (fallback) {
    await sleep(800);
    await shot('original-top-ten-fallback');
    await B.request('key', { name: 'Return' }); // the original board waits for Return/click
    await sleep(1000);
    check(!logLines().slice(from).some((line) => /reports: layout kind 36 target/.test(line)),
      'original-mode fallback does not publish the native page');
  }
} catch (error) {
  say(`FAIL: ${error.stack || error.message}`);
  failed = true;
} finally {
  if (inst && fs.existsSync(inst.log)) fs.copyFileSync(inst.log, path.join(out, 'runtime.log'));
  if (inst && instances.list.has(inst.id)) {
    const stopped = await instances.stop(inst.id);
    check(stopped.exit === 0, 'owned game exits cleanly', String(stopped.exit));
  }
  await instances.stopAll();
  if (sourceSaveHash) check(hash(save) === sourceSaveHash, 'source save remains unchanged');
  clearTimeout(watchdog);
  fs.writeFileSync(path.join(out, 'result.txt'), lines.join('\n') + '\n');
}
say(`RESULT: ${checks} checks, ${failed ? 'FAIL' : 'PASS'}; evidence ${out}`);
fs.writeFileSync(path.join(out, 'result.txt'), lines.join('\n') + '\n');
process.exit(failed ? 1 : 0);

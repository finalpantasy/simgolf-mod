// Task-105: downstream accomplishment page, Continue, three skill points, and board review.
// node tests/native/accomplishments.mjs [1080|4k]
// One hidden, muted, BelowNormal game. Synthetic award uses golf's own award function, not a played tournament.
// The 9-minute watchdog stops only this script's instances. Requires its own shared game lease.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { Instances } from '../../tools/mcp/simgolf/lib/instances.js';
import { Symbols } from '../../tools/mcp/simgolf/lib/symbols.js';
import { UI } from '../../tools/mcp/simgolf/lib/ui.js';

const root = path.resolve(import.meta.dirname, '../..');
const resolution = process.argv[2] || '1080';
if (!['1080', '4k'].includes(resolution)) throw new Error('Use 1080 or 4k');
if (!process.env.GAMELOCK_SLOT) throw new Error('Run inside the shared game lease');
const out = path.join(root, 'evidence/task-105', resolution);
fs.mkdirSync(out, { recursive: true });
const instances = new Instances(root), messages = [];
const say = s => { console.log(s); messages.push(s); };
let inst, checks = 0, failed = false;
const check = (ok, name) => { checks++; say(`${ok ? 'PASS' : 'FAIL'}: ${name}`); if (!ok) throw new Error(name); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const writeResult = () => fs.writeFileSync(path.join(out, 'accomplishments.txt'), messages.join('\n') + '\n');
const watchdog = setTimeout(async () => {
  say('FAIL: 540-second watchdog');
  writeResult();
  await instances.stopAll();
  process.exit(1);
}, 540000);

// The bridge encodes 8-bit RGB PNGs with filter zero. Sample the course strip outside the centered native panel.
function stripLight(file) {
  const buf = fs.readFileSync(file), idat = [];
  let p = 8, w = 0, h = 0;
  while (p < buf.length) {
    const n = buf.readUInt32BE(p), type = buf.toString('ascii', p + 4, p + 8);
    if (type === 'IHDR') w = buf.readUInt32BE(p + 8), h = buf.readUInt32BE(p + 12);
    if (type === 'IDAT') idat.push(buf.subarray(p + 8, p + 8 + n));
    p += n + 12;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  let sum = 0, n = 0;
  for (let y = Math.floor(h * 0.1); y < h * 0.9; y += 4) {
    if (raw[y * (w * 3 + 1)] !== 0) throw new Error('Unsupported screenshot PNG filter');
    for (let x = Math.floor(w * 0.9); x < w; x += 4) {
      const k = y * (w * 3 + 1) + 1 + x * 3;
      sum += raw[k] + raw[k + 1] + raw[k + 2]; n += 3;
    }
  }
  if (!w || !h || !n) throw new Error('Empty screenshot');
  return sum / n;
}

try {
  const exe = process.env.ACCOMP_EXE || path.join(root, 'build/native/golf.exe');
  const sourceFiles = ['port/src/port/ghidra_prelude.h', 'port/src/port/golf/reports_hooks.c', 'port/src/port/reports_game.c',
    'port/src/port/ui/ui_gallery.c', 'port/src/port/ui/ui_pages.c', 'port/tools/translate/golf.pages.json', 'tests/native/accomplishments.mjs'];
  const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  fs.writeFileSync(path.join(out, 'identity.json'), JSON.stringify({ scenario: 'synthetic award, real window clicks', resolution,
    exe: { path: exe, sha256: hash(exe) }, sources: Object.fromEntries(sourceFiles.map(f => [f, hash(path.join(root, f))])) }, null, 2) + '\n');
  inst = await instances.launch({ exe, ...(process.env.SIMGOLF_GAME_DIR ? { gameDir: process.env.SIMGOLF_GAME_DIR } : {}),
    mods: '[ui]\nfrontend=original\nreports=frosted_mint\ndialogs=frosted_mint\n',
    env: { SIMGOLF_FRONTEND: 'original', SIMGOLF_REPORTS: 'frosted_mint', SIMGOLF_DIALOGS: 'frosted_mint',
      SIMGOLF_PRO_SETUP: 'start', SIMGOLF_REPORTS_LOG: '1', SIMGOLF_REPORTS_DUMP: 'texts', SIMGOLF_SEED: '12345',
      SIMGOLF_MUTE: '1', SIMGOLF_HEADLESS: '1',
      SIMGOLF_DISPLAY: `display=windowed;window=1920x1080${resolution === '4k' ? ';render=3840x2160' : ''}` } });
  const priority = execFileSync('powershell.exe', ['-NoProfile', '-Command', `(Get-Process -Id ${inst.pid}).PriorityClass.ToString()`], { encoding: 'utf8', windowsHide: true }).trim();
  check(priority === 'BelowNormal', 'game priority is BelowNormal');
  const B = inst.bridge, ui = new UI(inst, new Symbols(path.join(root, 'data/symbols.json')));
  const lines = () => fs.readFileSync(inst.log, 'utf8').split(/\r?\n/);
  const mark = () => Math.max(0, lines().length - 1);
  const logs = from => lines().slice(from).join('\n');
  async function waitFor(fn, ms = 15000) {
    const end = Date.now() + ms;
    while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(150); }
    return null;
  }
  const waitLog = (from, re, ms) => waitFor(() => lines().slice(from).find(l => re.test(l)), ms);
  function layout(kind, from = 0) {
    const line = lines().slice(from).filter(l => l.startsWith(`reports: layout kind ${kind} `)).pop();
    if (!line) return null;
    const target = /target (\d+)x(\d+)/.exec(line), scale = 1920 / Number(target[1]), result = { target: [+target[1], +target[2]] };
    for (const m of line.matchAll(/ ([A-Za-z0-9+\-=]+) (-?\d+),(-?\d+)/g)) result[m[1]] = [Math.round(+m[2] * scale), Math.round(+m[3] * scale)];
    return result;
  }
  const waitLayout = (kind, from = 0) => waitFor(() => layout(kind, from));
  async function click(point) {
    check(!!point && point[0] >= 0 && point[0] < 1920 && point[1] >= 0 && point[1] < 1080, 'control has an on-screen window target');
    await B.request('wmove', { x: point[0], y: point[1] }); await sleep(180);
    await B.request('wclick', { x: point[0], y: point[1] });
  }
  const peek = (addr, type = 'i32') => B.request('peek', { addr, type }).then(r => r.value);
  const skills = async () => { const a = []; for (let i = 0; i < 10; i++) a.push(await peek(0x5a5a04 + i, 'u8')); return a; };
  const total = async () => (await skills()).reduce((a, b) => a + b, 0);
  const shot = async name => { const r = await instances.screenshot(inst, path.join(out, `${name}.png`), 3, true); check(fs.existsSync(r.path) && fs.statSync(r.path).size > 1000, `capture ${name} exists`); return r.path; };

  await instances.waitTitle(inst);
  await ui.newGame('standard', 'hard');
  const profile = await waitLayout(30);
  check(!!profile?.done, 'Hard career opened Frosted pro creation');
  await click(profile.done);
  const setup = await waitLayout(33);
  check(!!setup?.done, 'starting skill page opened');
  for (let i = 0; i < 10; i++) { await click(setup[`sk${i}+`]); check(!!(await waitFor(async () => (await peek(0x5a5a04 + i, 'u8')) === 1)), `starting point ${i} taken`); }
  let m = mark(); await click(setup.done);
  check(!!(await waitLog(m, /hud: pro done/, 20000)), 'pro creation finished');
  await sleep(2000);
  check((await total()) === 10, 'ten starting points persisted');
  await shot('1-course-before-award');

  // This injects the award only. All subsequent page actions are actual window mouse clicks.
  m = mark();
  await B.request('call', { addr: 0x46e7b0, args: [3, 0x8200, 0x8200] });
  await sleep(2500);
  if (!layout(31, m)) await B.request('click', { x: 400, y: 300 });
  const board = await waitLayout(31, m);
  check(!!board?.continue, 'accomplishment opened the Frosted page with Continue');
  check(board.target[0] === (resolution === '4k' ? 3840 : 1920), 'page uses requested render width');
  const trophy = '1st Tournament';   // verified award id 3, independent of the cleared runtime plaque table
  check(!!trophy && logs(m).includes(`reports: board photo 3 '${trophy}'`), `actual trophy name captured: ${trophy}`);
  check(!!(await waitLog(m, /reports: picture 0 200x160 from page/)), 'actual game accomplishment photo captured');
  for (const [axis, size] of [['width', 200], ['height', 160]]) {
    const match = new RegExp(`reports: photo source ${axis} (\\d+) crop limit (\\d+)`).exec(logs(m));
    check(!!match && +match[2] === +match[1] - size, `photo ${axis} clamp follows actual source surface`);
    check(+match[1] > (axis === 'width' ? 800 : 600), `photo ${axis} source is expanded beyond vanilla`);
  }
  const light = [];
  for (let i = 0; i < 8; i++) { light.push(stripLight(await shot(`2-board-stability-${i}`))); await sleep(120); }
  check(Math.max(...light) - Math.min(...light) < 3, 'course strip beside board stays stable across eight presented captures');
  check((logs(m).match(/reports: picture 0 200x160 from page/g) || []).length === 1, 'static accomplishment photo is not recaptured from restored course');

  const wonFrom = m;
  m = mark(); await click(board.continue);
  check(!!(await waitLog(m, /reports: closed 31/)), 'Continue closes the accomplishment page');
  const awardSkills = await waitLayout(33, m);
  check(!!awardSkills?.done, 'Continue opens the Frosted skill page');
  check(/3 points, who 156, native 1/.test(logs(m)), 'award supplies three new skill points');
  const transition = logs(m);
  check(transition.indexOf('reports: closed 31') < transition.indexOf('reports: open 33'), 'board ends before skill page saves its background');
  const caption = lines().slice(wonFrom).find(l => /reports: text .*a0 c2108 '.+\d.*'/.test(l));
  check(!!caption, 'course and dated caption recorded from the actual board');
  say(caption);
  await shot('3-three-skill-points');
  for (let i = 0; i < 3; i++) { await click(awardSkills[`sk${i}+`]); check(!!(await waitFor(async () => (await peek(0x5a5a04 + i, 'u8')) === 2)), `award point ${i} taken on first click`); }
  check((await total()) === 13, 'three award points added through the native page');
  await shot('4-award-points-spent');
  m = mark(); await click(awardSkills.done);
  check(!!(await waitLog(m, /reports: closed 33/)), 'Done returns to the course');
  check(!!(await waitFor(async () => (await peek(0x4e3db8)) === -1)), 'pending award cleared');
  await sleep(1500); await shot('5-course-after-award');
  check((await total()) === 13, 'thirteen points persisted after leaving');

  // Review is golf's own board opener. It must close without offering three more points.
  m = mark(); await B.request('call', { addr: 0x46f180, args: [], async: 1 });
  const review = await waitLayout(31, m);
  check(!!review?.continue, 'existing accomplishments open for review');
  await shot('6-board-review');
  await click(review.continue);
  check(!!(await waitLog(m, /reports: closed 31/)), 'review Continue returns to the course');
  check(!!(await waitFor(async () => (await peek(0x4e3db8)) === -1)), 'review opener returned');
  check(!/reports: open 33/.test(logs(m)) && (await total()) === 13, 'review awards no extra points and opens no skill page');
  await shot('7-course-after-review');

  // Capacity fixture: populate all 22 dated records and reuse the generated award photo in this instance's private
  // snapshot folder. This tests complete history access and selection, not 22 naturally earned trophies/photos.
  say('FIXTURE: full 22-award board uses copied generated photo and synthetic dated records');
  const snapshots = path.join(inst.dir, 'user', 'Snapshots');
  const snapshotName = fs.readdirSync(snapshots).find(f => /^accomp3\./i.test(f));
  check(!!snapshotName, 'generated accomplishment snapshot is in the isolated user folder');
  const date = await peek(0x4c15a0 + 3 * 0x30), course = await peek(0x4c15a4 + 3 * 0x30);
  const extension = path.extname(snapshotName);
  for (let i = 0; i < 22; i++) {
    if (i !== 3) fs.copyFileSync(path.join(snapshots, snapshotName), path.join(snapshots, `accomp${i}${extension}`));
    await B.request('poke', { addr: 0x4c15a0 + i * 0x30, type: 'i32', value: i === 3 ? date : date + i + 1 });
    await B.request('poke', { addr: 0x4c15a4 + i * 0x30, type: 'i32', value: course });
  }
  m = mark(); await B.request('call', { addr: 0x46f180, args: [], async: 1 });
  let full = await waitLayout(31, m);
  check(!!full?.historydown, 'full history offers scroll controls');
  check(!!(await waitLog(m, /reports: board selected \d+ of 22 photo 1/)), 'all 22 awards published with an available selected photo');
  check((logs(m).match(/reports: board photo \d+ '/g) || []).length === 22, 'all 22 accomplishment names captured');
  check((logs(m).match(/reports: picture 0 200x160 from page/g) || []).length === 22, 'every fixture photo captured before overlap');
  await shot('8-full-history-top');
  const reached = new Set();
  for (let step = 0; step < 9; step++) {
    for (const name of Object.keys(full)) if (/^award\d+$/.test(name)) reached.add(Number(name.slice(5)));
    if (reached.size === 22) break;
    const scrollFrom = mark(); await click(full.historydown);
    full = await waitLayout(31, scrollFrom);
    check(!!full, `history scroll ${step + 1} changes available rows`);
  }
  check(reached.size === 22, 'all 22 earned rows have reachable visible click targets');
  const selectFrom = mark(); await click(full.award3);
  check(!!(await waitLog(selectFrom, /reports: board selected 3 of 22 photo 1/)), 'oldest accomplishment selection changes the main photo');
  const selectedLine = lines().slice(selectFrom).find(l => /reports: board selected 3 of 22/.test(l));
  check(selectedLine.includes(`'${trophy}'`) && /caption '.+\d.*'/.test(selectedLine), 'selected oldest name and dated course caption match its record');
  await shot('9-full-history-oldest-selected');
  const fixtureExit = mark(); await click(full.continue);
  check(!!(await waitLog(fixtureExit, /reports: closed 31/)), 'full history Continue returns to the course');
  check(!!(await waitFor(async () => (await peek(0x4e3db8)) === -1)), 'full history review opener returned');
  check(!/reports: open 33/.test(logs(fixtureExit)) && (await total()) === 13, 'full history inspection changes no skills');
  await shot('10-course-after-full-history');
  check(!/DROPPED/.test(lines().join('\n')), 'no native page clicks dropped');
  say(`PASS: ${checks} checks. Captures require parent visual review; synthetic award does not prove a played tournament.`);
} catch (e) {
  failed = true; say(`FAIL: ${e.stack || e}`);
} finally {
  if (inst && fs.existsSync(inst.log)) fs.copyFileSync(inst.log, path.join(out, 'golf.log'));
  writeResult();
  await instances.stopAll();
  clearTimeout(watchdog);
}
process.exit(failed ? 1 : 0);

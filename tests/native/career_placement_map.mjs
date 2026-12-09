// Remastered Career route and map closure, then actual clubhouse Rotate/place input.
// node tests/native/career_placement_map.mjs [1080|4k]
// One hidden, muted, BelowNormal game; 540-second watchdog; no outcome injection.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { Instances } from '../../tools/mcp/simgolf/lib/instances.js';
import { Symbols } from '../../tools/mcp/simgolf/lib/symbols.js';
import { UI } from '../../tools/mcp/simgolf/lib/ui.js';
import { visibleWindows } from '../../tools/mcp/simgolf/lib/visible.js';

const root = path.resolve(import.meta.dirname, '../..'), resolution = process.argv[2] || '1080';
if (!['1080', '4k'].includes(resolution)) throw new Error('Use 1080 or 4k');
const active = execFileSync('powershell.exe', ['-NoProfile', '-Command', '@(Get-Process golf -ErrorAction SilentlyContinue).Count'], { encoding: 'utf8', windowsHide: true }).trim();
if (Number(active)) { console.log('NOT_RUN: another golf process is running'); process.exit(3); }
const out = path.join(root, 'evidence/task-96', `career-map-${resolution}`);
fs.mkdirSync(out, { recursive: true });
const instances = new Instances(root), messages = [];
let inst, failed = false, checks = 0;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const say = s => { console.log(s); messages.push(s); };
const check = (ok, name) => { checks++; say(`${ok ? 'PASS' : 'FAIL'}: ${name}`); if (!ok) throw new Error(name); };
const writeResult = () => fs.writeFileSync(path.join(out, 'result.txt'), messages.join('\n') + '\n');
const watchdog = setTimeout(async () => { say('FAIL: 540-second watchdog'); writeResult(); await instances.stopAll(); process.exit(1); }, 540000);
try {
  const exe = process.env.MAP_EXE || path.join(root, 'build/native/golf.exe');
  const files = ['port/src/port/frontend_game.c', 'port/src/port/ui/ui_frontend.c', 'port/src/port/ui/ui_map_medallions.inc',
    'port/src/port/ui/ui_hud.c', 'art/manifests/ui-map-globe-medallions.json', 'tests/native/career_placement_map.mjs'];
  const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  fs.writeFileSync(path.join(out, 'identity.json'), JSON.stringify({ scenario: 'actual remastered Career, map input, clubhouse placement', resolution,
    exe: { path: exe, sha256: hash(exe) }, sources: Object.fromEntries(files.map(f => [f, hash(path.join(root, f))])) }, null, 2) + '\n');
  inst = await instances.launch({ exe, ...(process.env.SIMGOLF_GAME_DIR ? { gameDir: process.env.SIMGOLF_GAME_DIR } : {}),
    env: { SIMGOLF_FRONTEND: 'frosted_mint', SIMGOLF_FRONTEND_LOG: '1', SIMGOLF_REPORTS_LOG: '1', SIMGOLF_REPORTS: 'frosted_mint',
      SIMGOLF_DIALOGS: 'frosted_mint', SIMGOLF_PRO_SETUP: 'original', SIMGOLF_SEED: '12345', SIMGOLF_MUTE: '1', SIMGOLF_HEADLESS: '1',
      SIMGOLF_DISPLAY: `display=windowed;window=1920x1080${resolution === '4k' ? ';render=3840x2160' : ''}` } });
  const B = inst.bridge, symbols = new Symbols(path.join(root, 'data/symbols.json')), ui = new UI(inst, symbols);
  const priority = execFileSync('powershell.exe', ['-NoProfile', '-Command', `(Get-Process -Id ${inst.pid}).PriorityClass.ToString()`], { encoding: 'utf8', windowsHide: true }).trim();
  check(priority === 'BelowNormal', 'game priority is BelowNormal');
  check(visibleWindows([inst.pid]).length === 0, 'game has no visible windows on the normal desktop');
  const lines = () => fs.readFileSync(inst.log, 'utf8').split(/\r?\n/);
  const mark = () => Math.max(0, lines().length - 1);
  const peek = addr => B.request('peek', { addr, type: 'i32' }).then(r => r.value);
  async function waitFor(fn, ms = 15000) {
    const end = Date.now() + ms;
    while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(150); }
    return null;
  }
  const waitLog = (from, re, ms) => waitFor(() => lines().slice(from).find(l => re.test(l)), ms);
  function layout(screen, from = 0) {
    const line = lines().slice(from).filter(l => l.startsWith(`frontend: layout screen ${screen} `)).pop();
    if (!line) return null;
    const target = /target (\d+)x(\d+)/.exec(line), k = 1920 / +target[1], result = { target: [+target[1], +target[2]] };
    const metadata = /selected=(-?\d+) state=(\d+) tags=([\d,]+)/.exec(line);
    if (metadata) Object.assign(result, { selected: +metadata[1], state: +metadata[2], tags: metadata[3].split(',').map(Number) });
    for (const m of line.matchAll(/ ([a-z]+\d*) (-?\d+),(-?\d+)/g)) result[m[1]] = [Math.round(+m[2] * k), Math.round(+m[3] * k)];
    return result;
  }
  const waitLayout = (screen, from = 0) => waitFor(() => layout(screen, from));
  async function click(p) {
    check(!!p && p[0] >= 0 && p[0] < 1920 && p[1] >= 0 && p[1] < 1080, 'control has an on-screen window click target');
    await B.request('wmove', { x: p[0], y: p[1] }); await sleep(250);
    await B.request('wclick', { x: p[0], y: p[1] });
  }
  const key = name => B.request('key', { name });
  const shot = async name => { const r = await instances.screenshot(inst, path.join(out, `${name}.png`), 3, true); check(fs.existsSync(r.path) && fs.statSync(r.path).size > 1000, `capture ${name} exists`); };

  check(!!(await waitLayout(1)), 'remastered title opens');
  let m = mark(); await click(layout(1).btn1);
  const difficulty = await waitLayout(2, m);
  check(!!difficulty, 'actual New game opens Career difficulty');
  m = mark(); await click(difficulty.btn0);
  let world = await waitLayout(3, m);
  check(!!world, 'Career property map opens');
  check(world.target[0] === (resolution === '4k' ? 3840 : 1920), 'map uses requested render width');
  check(((await peek(0x59e7b8)) & 0x1000000) === 0, 'Career route excludes Sandbox flag');
  for (let i = 0; i < 16; i++) {
    check(!!world[`row${i}`] && world[`row${i}`][1] >= 100 && world[`row${i}`][1] < 900, `property row ${i} is visible above fixed footer`);
  }
  await shot('1-career-map-all-properties');
  const ys = Array.from({ length: 16 }, (_, i) => world[`row${i}`][1]);
  check(new Set(ys).size === 16 && ys.every((y, i) => i === 0 || y > ys[i - 1]), 'all 16 list positions are distinct and ordered');
  // Inspect every row through native input. Too expensive rows still expose details, while Build stays disabled.
  for (let i = 0; i < 16; i++) {
    const expected = world.tags[i], changed = mark();
    await click(world[`row${i}`]);
    world = await waitFor(() => { const current = layout(3, changed); return current?.selected === expected ? current : null; });
    check(!!world, `property ${i} selects original tag ${expected} in the footer`);
    check(!!(await waitLog(changed, new RegExp(`frontend: state world tags 16 available \\d+ hover ${expected} `))), `property ${i} supplies matching original details`);
    check(!!world.ok && world.ok[1] > ys.at(-1) && world.ok[1] < 1080, `property ${i} has its purchase button in the visible footer`);
  }
  await shot('2-career-map-last-property');
  check(world.state === 0, 'last inspected property is explicitly unavailable');
  const stillMap = mark(); await click(world.ok); await sleep(1000);
  check(!lines().slice(stillMap).some(l => /frontend: loading pct/.test(l)), 'too expensive last property cannot enter a course');
  check(layout(3, stillMap)?.selected === world.selected && layout(3, stillMap)?.state === 0, 'disabled purchase retains the selected map property');
  check(((await peek(0x59e7b8)) & 0x1000000) === 0, 'inspection keeps Career mode');
  m = mark(); await click(world.row0); await sleep(1200);
  world = layout(3); await shot('3-career-map-selected-affordable');
  await click(world.ok); await ui.waitCourse(120000);
  check(!!(await waitLog(m, /frontend: world closed/)), 'property purchase removes the map layer');
  say(`STATE before instruction: tool=${await peek(0x4c2854)} flags=${(await peek(0x59e7b8)).toString(16)}`);
  await shot('4a-before-clubhouse-instruction');
  await key('Return'); await sleep(1800); // acknowledge the game's clubhouse instruction
  check(((await peek(0x59e7b8)) & 0x1000000) === 0, 'new course remains Career');
  say(`STATE after instruction: tool=${await peek(0x4c2854)} flags=${(await peek(0x59e7b8)).toString(16)}`);
  await shot('4-clubhouse-placement-cue');
  check((await peek(0x4c2854)) === 15 && ((await peek(0x59e7b8)) & 0x800) !== 0, 'clubhouse placement tool and cue are armed');
  const rotateLine = await waitLog(0, /hud: clubhouse rotate at/);
  check(!!rotateLine, 'clubhouse Rotate button has a logged native target');
  const rm = / at (\d+),(\d+) target (\d+)x(\d+)/.exec(rotateLine), rk = 1920 / +rm[3];
  const before = await peek(0x5a34f0);
  await click([Math.round(+rm[1] * rk), Math.round(+rm[2] * rk)]);
  check(!!(await waitFor(async () => (await peek(0x5a34f0)) !== before)), 'Rotate changes clubhouse orientation through native input');
  await shot('5-clubhouse-rotated');

  // Use the game's current tile projection cache, selecting only visible central course terrain, and actual clicks.
  const ping = await B.request('ping'), sx = await symbols.read(B, 'tile_screen_x'), sy = await symbols.read(B, 'tile_screen_y'), terrain = await symbols.read(B, 'map_tiles');
  const candidates = sx.map((x, i) => ({ x, y: sy[i], tile: terrain[i] })).filter(p => p.x > ping.canvas_w * 0.25 && p.x < ping.canvas_w * 0.7 && p.y > 100 && p.y < ping.canvas_h * 0.5 && [2, 3, 4, 5, 11].includes(p.tile));
  candidates.sort((a, b) => Math.hypot(a.x - ping.canvas_w * 0.5, a.y - ping.canvas_h * 0.35) - Math.hypot(b.x - ping.canvas_w * 0.5, b.y - ping.canvas_h * 0.35));
  check(candidates.length > 0, 'owned course terrain supplies placement candidates');
  let placed = false;
  for (const p of candidates.slice(0, 8)) {
    await B.request('move', { x: p.x, y: p.y }); await sleep(300);
    await B.request('click', { x: p.x, y: p.y });
    placed = !!(await waitFor(async () => ((await peek(0x59e7b8)) & 0x800) === 0, 1800));
    if (placed) break;
  }
  check(placed, 'clubhouse is placed by a real course click and its cue flag clears');
  await sleep(1500); await shot('6-course-after-clubhouse');
  check(((await peek(0x59e7b8)) & 0x800) === 0, 'placement cue stays cleared');

  for (let pass = 0; pass < 2; pass++) {
    m = mark(); await key('F6');
    check(!!(await waitLog(m, /frontend: world opened in_game 1/)), `in-game map opens, pass ${pass + 1}`);
    await sleep(800); await shot(`7-map-open-${pass}`);
    await key('Escape');
    check(!!(await waitLog(m, /frontend: world closed/)), `map closes with Escape, pass ${pass + 1}`);
    check(!!(await waitFor(async () => (await peek(0x569498)) === 0)), 'map Escape restores course state');
    m = mark(); await key('F8');
    check(!!(await waitLog(m, /reports: open 5 native 1/)), 'shortcuts report opens after map close');
    await sleep(700); await shot(`8-shortcuts-after-map-${pass}`);
    check(!lines().slice(m).some(l => /frontend: world opened/.test(l)), 'stale map action cannot reopen map over shortcuts');
    await key('Escape'); check(!!(await waitLog(m, /reports: closed 5/)), 'shortcuts closes');
  }
  check(visibleWindows([inst.pid]).length === 0, 'game remains hidden through all input scenarios');
  say(`PASS: ${checks} checks; captures still require parent visual review and player art approval.`);
} catch (e) {
  failed = true; say(`FAIL: ${e.stack || e}`);
} finally {
  if (inst && fs.existsSync(inst.log)) fs.copyFileSync(inst.log, path.join(out, 'golf.log'));
  writeResult(); await instances.stopAll(); clearTimeout(watchdog);
}
process.exit(failed ? 1 : 0);

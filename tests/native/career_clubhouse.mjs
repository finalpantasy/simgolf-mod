// Remastered Career route and map closure, then actual clubhouse Rotate/place input.
// node tests/native/career_clubhouse.mjs [1080|4k] [auto|manual]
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
if(!process.env.GAMELOCK_SLOT)throw Error('Machine lock required');
execFileSync('powershell.exe',['-NoProfile','-Command',`(Get-Process -Id ${process.pid}).PriorityClass='BelowNormal'`],{windowsHide:true});
const mode = process.argv[3] || 'auto';
if (!['auto','manual'].includes(mode)) throw Error('Use auto or manual');
const out = path.join(root, 'evidence/task-95', `career-clubhouse-${resolution}-${mode}`);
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
    'port/src/port/ui/ui_hud.c', 'art/manifests/ui-map-globe-medallions.json', 'tests/native/career_clubhouse.mjs'];
  const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  fs.writeFileSync(path.join(out, 'identity.json'), JSON.stringify({ scenario: 'actual remastered Career, map input, clubhouse placement', resolution,
    exe: { path: exe, sha256: hash(exe) }, sources: Object.fromEntries(files.map(f => [f, hash(path.join(root, f))])) }, null, 2) + '\n');
  inst = await instances.launch({ exe, ...(process.env.SIMGOLF_GAME_DIR ? { gameDir: process.env.SIMGOLF_GAME_DIR } : {}),
    env: { SIMGOLF_FRONTEND: 'frosted_mint', SIMGOLF_FRONTEND_LOG: '1', SIMGOLF_OPTIONS_LOG: '1', SIMGOLF_REPORTS_LOG: '1', SIMGOLF_REPORTS: 'frosted_mint',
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
  check(/manual_clubhouse=0/.test(fs.readFileSync(inst.modsFile,'utf8')), 'automatic placement is the default mod setting');
  if (mode === 'manual') {
    await click(layout(1).btn6);
    let ol = await waitLog(0,/options: layout tab 0 /);
    const t=/target (\d+)x(\d+)/.exec(ol), tab=/ tab1 (\d+),(\d+)/.exec(ol), k=1920/+t[1];
    await click([Math.round(+tab[1]*k),Math.round(+tab[2]*k)]);
    const ml=await waitLog(0,/options: clubhouse target /);
    check(!!ml,'manual clubhouse option has a native input target');
    const mm=/target (\d+)x(\d+) automatic (\d+),(\d+) manual (\d+),(\d+)/.exec(ml), mk=1920/+mm[1];
    await click([Math.round(+mm[5]*mk),Math.round(+mm[6]*mk)]);
    check(!!(await waitFor(()=>/manual_clubhouse=1/.test(fs.readFileSync(inst.modsFile,'utf8')))), 'manual option writes gameplay.manual_clubhouse=1 to mods.ini');
    await shot('0-manual-option'); await key('Escape'); await sleep(400);
  }
  let m = mark(); await click(layout(1).btn1);
  const difficulty = await waitLayout(2, m);
  check(!!difficulty, 'actual New game opens Career difficulty');
  m = mark(); await click(difficulty.btn0);
  let world = await waitLayout(3, m);
  check(!!world, 'Career property map opens');
  check(world.target[0] === (resolution === '4k' ? 3840 : 1920), 'map uses requested render width');
  check(((await peek(0x59e7b8)) & 0x1000000) === 0, 'Career route excludes Sandbox flag');
  m = mark(); await click(world.row0); await sleep(1200);
  world = layout(3); await shot('3-career-map-selected-affordable');
  await click(world.ok); await ui.waitCourse(120000);
  check(!!(await waitLog(m, /frontend: world closed/)), 'property purchase removes the map layer');
  await shot('1-career-start');
  check(((await peek(0x59e7b8)) & 0x1000000) === 0, 'real new course remains Career');
  const buildings=(await B.request('peek',{addr:0x58bcb8,type:'i16',count:256,stride:16})).value;
  if (mode === 'auto') {
    check((await peek(0x4c2854)) !== 15 && ((await peek(0x59e7b8)) & 0x800) === 0,
      'fresh Career has an automatically placed clubhouse and no manual-placement cue');
    const slot=buildings.indexOf(15);check(slot>=0,'fresh Career contains a real clubhouse building record');
    // Original demolition is a fixture only for the automatic-start scenario.
    await B.request('call',{addr:0x40e400,args:[slot]});await sleep(1200);
  } else {
    check(!buildings.includes(15),'manual fresh Career contains no preplaced clubhouse');
    check(!!(await waitLog(m,/clubhouse: manual Career placement ready/)),'generator enables manual placement through original demolition state');
  }
  check((await peek(0x4c2854)) === 15 && ((await peek(0x59e7b8)) & 0x800) !== 0,
    mode === 'manual' ? 'fresh manual Career naturally arms clubhouse cue and Rotate' : 'Career demolition fixture naturally arms manual clubhouse placement');
  if (mode === 'manual') {
    await B.request('pause');
    await B.request('poke',{addr:0x838eac,type:'str',value:'Pending Clubhouse'});
    const saved=await B.request('call',{addr:0x40b4a0,args:[0x838eac]});
    check(saved.result===0,'manual placement pending game saves successfully');
    await B.request('mods_set',{key:'gameplay.manual_clubhouse',value:'0'});
    await B.request('poke',{addr:0x838eac,type:'str',value:'Pending Clubhouse.sve'});
    await B.request('call',{addr:0x40b9b0,args:[0x838eac,0,0,0]});
    check(((await peek(0x59e7b8)) & 0x800)!==0,'pending clubhouse cue survives save/load even with automatic setting');
    const pending=(await B.request('peek',{addr:0x58bcb8,type:'i16',count:256,stride:16})).value;
    check(!pending.includes(15),'pending manual save reload does not create a clubhouse');
    await B.request('resume');await sleep(800);
  }
  await shot('2-career-manual-clubhouse-cue');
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
  const afterRecords=(await B.request('peek',{addr:0x58bcb8,type:'i16',count:256,stride:16})).value;
  check(afterRecords.filter(k=>k===15).length===1,'real placement creates exactly one clubhouse building record');
  const newSlot=afterRecords.indexOf(15);
  const newX=(await B.request('peek',{addr:0x58bcba+newSlot*16,type:'i16'})).value;
  const newY=(await B.request('peek',{addr:0x58bcbc+newSlot*16,type:'i16'})).value;
  const mapWidth=(await B.request('ping')).map_w||50;
  check((await B.request('peek',{addr:0x5722e8+newX*50+newY,type:'u8'})).value===22,'new clubhouse anchor has building terrain');
  say(`PLACED clubhouse at ${newX},${newY}, record ${newSlot}`);
  // Centre the test camera for evidence after placement; this does not place it.
  await B.request('poke',{addr:0x4c2ba0,type:'i32',value:newX+1});
  await B.request('poke',{addr:0x4c2ba4,type:'i32',value:newY+1});
  await sleep(1500); await shot('6-course-after-clubhouse');
  check(((await peek(0x59e7b8)) & 0x800) === 0, 'placement cue stays cleared');

  check(visibleWindows([inst.pid]).length === 0, 'game remains hidden through all input scenarios');
  say(`PASS: ${checks} checks; captures still require parent visual review and player art approval.`);
} catch (e) {
  failed = true; say(`FAIL: ${e.stack || e}`);
} finally {
  if (inst && fs.existsSync(inst.log)) fs.copyFileSync(inst.log, path.join(out, 'golf.log'));
  writeResult(); await instances.stopAll(); clearTimeout(watchdog);
}
process.exit(failed ? 1 : 0);

// Card task-109: the painted property badges in the Career map list, then [ui] map_badges=original.
// node tests/native/property_badges_map.mjs [1080|4k]
// Two short hidden, muted, BelowNormal games in turn (one at a time); 240-second watchdog.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Instances } from '../../tools/mcp/simgolf/lib/instances.js';
import { visibleWindows } from '../../tools/mcp/simgolf/lib/visible.js';

const root = path.resolve(import.meta.dirname, '../..'), resolution = process.argv[2] || '1080';
if (!['1080', '4k'].includes(resolution)) throw new Error('Use 1080 or 4k');
// run under tools/gamelock.sh (gamelock_take/gamelock_free), which limits how many games run at once
const out = path.join(root, 'evidence/task-109', `map-${resolution}`);
fs.mkdirSync(out, { recursive: true });
const instances = new Instances(root), messages = [];
let failed = false;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const say = s => { console.log(s); messages.push(s); };
const check = (ok, name) => { say(`${ok ? 'PASS' : 'FAIL'}: ${name}`); if (!ok) throw new Error(name); };
const writeResult = () => fs.writeFileSync(path.join(out, 'result.txt'), messages.join('\n') + '\n');
const watchdog = setTimeout(async () => { say('FAIL: 240-second watchdog'); writeResult(); await instances.stopAll(); process.exit(1); }, 240000);

async function mapShot(label, mods) {
  const exe = process.env.MAP_EXE || path.join(root, 'build/native/golf.exe');
  const inst = await instances.launch({ exe, ...(mods ? { mods } : {}),
    env: { SIMGOLF_FRONTEND: 'frosted_mint', SIMGOLF_FRONTEND_LOG: '1', SIMGOLF_DIALOGS: 'frosted_mint', SIMGOLF_SEED: '12345',
      SIMGOLF_MUTE: '1', SIMGOLF_HEADLESS: '1', SIMGOLF_DISPLAY: `display=windowed;window=1920x1080${resolution === '4k' ? ';render=3840x2160' : ''}` } });
  try {
    const B = inst.bridge;
    const priority = execFileSync('powershell.exe', ['-NoProfile', '-Command', `(Get-Process -Id ${inst.pid}).PriorityClass.ToString()`], { encoding: 'utf8', windowsHide: true }).trim();
    check(priority === 'BelowNormal', `${label}: game priority is BelowNormal`);
    check(visibleWindows([inst.pid]).length === 0, `${label}: no visible windows on the normal desktop`);
    const lines = () => fs.readFileSync(inst.log, 'utf8').split(/\r?\n/);
    const mark = () => Math.max(0, lines().length - 1);
    async function waitFor(fn, ms = 15000) {
      const end = Date.now() + ms;
      while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(150); }
      return null;
    }
    function layout(screen, from = 0) {
      const line = lines().slice(from).filter(l => l.startsWith(`frontend: layout screen ${screen} `)).pop();
      if (!line) return null;
      const target = /target (\d+)x(\d+)/.exec(line), k = 1920 / +target[1], result = {};
      for (const m of line.matchAll(/ ([a-z]+\d*) (-?\d+),(-?\d+)/g)) result[m[1]] = [Math.round(+m[2] * k), Math.round(+m[3] * k)];
      return result;
    }
    const waitLayout = (screen, from = 0) => waitFor(() => layout(screen, from));
    async function click(p) {
      await B.request('wmove', { x: p[0], y: p[1] }); await sleep(250);
      await B.request('wclick', { x: p[0], y: p[1] });
    }
    check(!!(await waitLayout(1)), `${label}: title opens`);
    let m = mark(); await click(layout(1).btn1);
    const difficulty = await waitLayout(2, m);
    check(!!difficulty, `${label}: Career difficulty opens`);
    m = mark(); await click(difficulty.btn0);
    check(!!(await waitLayout(3, m)), `${label}: Career property map opens`);
    await sleep(1500);
    const loaded = lines().find(l => l.startsWith('frontend: property badges '));
    say(`${label}: ${loaded || 'no badge load line'}`);
    check(mods ? /badges 0 loaded/.test(loaded || '') : /badges 16 loaded/.test(loaded || ''), `${label}: ${mods ? 'no badges loaded' : 'all 16 badges loaded'}`);
    const r = await instances.screenshot(inst, path.join(out, `${label}.png`), 3, true);
    check(fs.existsSync(r.path) && fs.statSync(r.path).size > 1000, `${label}: capture exists`);
  } finally {
    await instances.stop(inst.id).catch(() => instances.stopAll());
  }
}

try {
  await mapShot('badges-new');
  await mapShot('badges-original', '[ui]\nmap_badges=original\n');
} catch (e) {
  failed = true;
  say(`ERROR: ${e.message}`);
} finally {
  writeResult(); await instances.stopAll(); clearTimeout(watchdog);
}
process.exit(failed ? 1 : 0);

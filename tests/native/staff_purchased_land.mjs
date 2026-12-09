// Issue 4: buy an expanded-map tract through the original purchase screen,
// then place a staff member on a real tile inside that tract.
// Run with a game lease. The input save is copied into the isolated instance.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { randomUUID, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Instances } from '../../tools/mcp/simgolf/lib/instances.js';
import { Symbols } from '../../tools/mcp/simgolf/lib/symbols.js';
import { UI } from '../../tools/mcp/simgolf/lib/ui.js';
import { canvasInfo, tileToScreen } from '../../tools/mcp/simgolf/lib/tiles.js';

if (!process.env.GAMELOCK_SLOT) throw new Error('Machine lock required');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const exe = process.env.SIMGOLF_STAFF_PROBE_EXE || path.join(root, 'build', 'native', 'golf.exe');
const sha256 = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const saveArg = process.argv[2] || process.env.SIMGOLF_STAFF_PURCHASE_SAVE;
const save = saveArg ? path.resolve(root, saveArg) : path.join(root, 'build', 'staff-large-map-fixture.sve');
if (!fs.existsSync(save)) {
  console.log(`skip: expanded-map save missing: ${save}`);
  process.exit(3);
}

const runId = `${new Date().toISOString().replace(/[:.]/g, '-')}-staff-purchased-land-${process.pid}-${randomUUID().slice(0, 8)}`;
const out = path.join(root, 'build', 'integration', 'issues016', 'runs', runId);
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'identity.json'), JSON.stringify({exe, exe_sha256:sha256(exe), save, save_sha256:sha256(save)}, null, 2));

// Keep this probe's instance folders private and never sweep the shared pool.
// Registered handles survive a partial launch that throws before assignment.
class ProbeInstances extends Instances {
  sweep() {}

  constructor(projectRoot, runDir) {
    super(runDir);
    this.root = projectRoot;
    this.dir = path.join(runDir, 'instances');
    fs.mkdirSync(this.dir, { recursive: true });
    this.registered = new Map();
    const registered = this.registered;
    this.list.set = function (id, instance) {
      registered.set(id, instance);
      return Map.prototype.set.call(this, id, instance);
    };
  }

  async stop(id) {
    const instance = this.registered.get(id);
    if (!instance) throw new Error(`Unknown owned instance ${id}`);
    if (instance.stopPromise) return instance.stopPromise;

    instance.stopPromise = (async () => {
      const launcherOutput = path.join(instance.dir, 'launcher-output.txt');
      try {
        if (instance.exited === null) {
          try { await instance.bridge?.request('quit', { code: 0 }, 3000); } catch { /* already gone */ }
          const gracefulEnd = Date.now() + 30000;
          while (instance.exited === null && Date.now() < gracefulEnd) await sleep(100);
          if (instance.exited === null) {
            try {
              execFileSync('taskkill.exe', ['/PID', String(instance.ps.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
            } catch { /* the owned launcher may have exited between checks */ }
            const killEnd = Date.now() + 5000;
            while (instance.exited === null && Date.now() < killEnd) await sleep(100);
          }
        }
        if (instance.exited === null) throw new Error(`Owned launcher ${id} did not exit after cleanup`);
        if (instance.exited !== 0) throw new Error(`Owned launcher ${id} exited with code ${instance.exited}`);
        return { id, exit: instance.exited, log: instance.log, launcher_output: launcherOutput };
      } finally {
        instance.bridge?.close();
        this.list.delete(id);
        fs.writeFileSync(launcherOutput, instance.launcherOut || '');
      }
    })();
    return instance.stopPromise;
  }
}

const instances = new ProbeInstances(root, out);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const lines = [];
const say = (message) => { console.log(message); lines.push(message); };
let checks = 0;
let inst;
let failed;

function check(ok, message) {
  checks++;
  say(`${ok ? 'PASS' : 'FAIL'}: ${message}`);
  if (!ok) throw new Error(message);
}

async function waitFor(fn, timeoutMs = 12000, stepMs = 100) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const value = await fn();
    if (value) return value;
    await sleep(stepMs);
  }
  return null;
}

try {
  inst = await instances.launch({
    exe,
    mods: '[ui]\nfrontend=original\nhud=frosted_mint\nreports=original\n',
    env: {
      SIMGOLF_DISPLAY: 'display=windowed;window=1920x1080;vsync=0;fps=60',
      SIMGOLF_FRONTEND: 'original',
      SIMGOLF_REPORTS_LOG: '1',
      SIMGOLF_MUTE: '1',
    },
  });
  await instances.waitTitle(inst);
  const B = inst.bridge;
  const symbols = new Symbols(path.join(root, 'data', 'symbols.json'));
  const ui = new UI(inst, symbols);
  const logText = () => fs.existsSync(inst.log) ? fs.readFileSync(inst.log, 'utf8') : '';
  const logLines = () => logText().split(/\r?\n/);
  const peek = async (addr, type = 'i32') => (await B.request('peek', { addr, type })).value;
  const money = async () => peek(0x571fd4);
  // The close log is emitted only by the native report replacement. `ping.modal`
  // also tracks the original report loop used by this probe.
  const reportModalActive = async () => !!(await B.request('ping')).modal;
  const windowClick = async (x, y, settleMs = 700) => {
    await B.request('wmove', { x, y });
    await sleep(120);
    await B.request('wclick', { x, y });
    await sleep(settleMs);
  };
  const shot = (name) => instances.screenshot(inst, path.join(out, `${name}.png`), 2, true);
  const pageOpenSince = (mark) => logLines().slice(mark).some((line) => /reports: open 32 native 0/.test(line));
  const openTracts = async () => {
    const mark = logLines().length;
    await B.request('call', { addr: 0x4587a0, args: [], async: 1 });
    check(!!(await waitFor(() => pageOpenSince(mark))), 'original Tracts for sale screen opens');
    check(!!(await waitFor(reportModalActive)), 'original Tracts for sale page is active in the game modal state');
    return mark;
  };

  check(!!(await ui.load(save)), `loaded copied expanded-map save ${path.basename(save)}`);
  const grid = await B.request('grid');
  check(grid.w === 158 && grid.h === 158, `live course dimensions are ${grid.w}x${grid.h}`);

  // Keep the purchase price stable while the game processes the real modal.
  await symbols.write(B, 'paused_in_game', 1);
  await openTracts();
  await shot('tracts-for-sale');

  // The original page numbers tracts by column, then row. Only candidates
  // touching the final row or column can prove an unsigned coordinate >=128.
  const candidates = [8, 7, 6, 5, 2];
  const tractX = [140, 400, 656];
  const tractY = [88, 156, 224];
  const tractStart = (part) => 1 + Math.floor(part * (grid.w - 2) / 3);
  let purchased = null;

  for (const tract of candidates) {
    const col = Math.floor(tract / 3);
    const row = tract % 3;
    const x0 = tractStart(col);
    const x1 = tractStart(col + 1) - 1;
    const y0 = tractStart(row);
    const y1 = tractStart(row + 1) - 1;
    const tile = [Math.floor((x0 + x1) / 2), Math.floor((y0 + y1) / 2)];
    const before = await money();
    const activeBefore = await reportModalActive();
    check(activeBefore, `original Tracts for sale page remains active before tract ${tract + 1}`);
    say(`purchase attempt: tract ${tract + 1}, bounds ${x0}..${x1},${y0}..${y1}, target ${tile.join(',')}`);
    await windowClick(Math.round(tractX[col] * 1.5), Math.round(tractY[row] * 1.5));
    const returnedToCourse = !!(await waitFor(async () => !(await reportModalActive()), 4500));
    const activeAfter = await reportModalActive();
    const after = await money();
    say(`tract ${tract + 1} state: modal ${activeBefore} -> ${activeAfter}, cash ${before} -> ${after}`);
    if (after < before) {
      check(returnedToCourse && !activeAfter, `tract ${tract + 1} purchase returns from the original screen (game modal state clears)`);
      check(after < before, `tract ${tract + 1} purchase reduces cash (${before} -> ${after}, $100 units)`);
      purchased = { tract, col, row, x0, x1, y0, y1, tile, before, after };
      say(`purchased tract ${tract + 1}; target tile ${tile.join(',')}`);
      break;
    }
    say(`tract ${tract + 1} was unavailable or unaffordable; cash ${before} -> ${after}`);
    if (returnedToCourse) await openTracts();
  }
  check(!!purchased, 'a high-coordinate parcel is actually purchased through its tract card');

  const [parcelX, parcelY] = purchased.tile;
  check(parcelX >= 128 || parcelY >= 128, `purchased parcel target ${parcelX},${parcelY} reaches a high coordinate`);
  await shot('purchased-parcel');

  await windowClick(36, 1044, 1500);
  await windowClick(196, 1044, 1500);
  await windowClick(305, 939, 1500);
  check(!!(await waitFor(() => logLines().some((line) => line.includes('hud: people panel up: Staff')))), 'Staff tab opens through real window clicks');

  const staffNow = await B.request('staff');
  if (staffNow.paid === 0) {
    const hire = logLines().map((line) => /hud: people Hire at (-?\d+),(-?\d+) size (\d+)x(\d+)/.exec(line)).filter(Boolean).pop();
    check(!!hire, 'Hire control is visible when the expanded course has no employees');
    await windowClick(Math.round(+hire[1] + +hire[3] / 2), Math.round(+hire[2] + +hire[4] / 2));
    await sleep(1000);
    await B.request('click', { x: 400, y: 252 });
    check(!!(await waitFor(async () => (await B.request('staff')).paid === staffNow.paid + 1, 12000)), 'a real Hire dialog creates one employee');
  }

  const row = await waitFor(() => {
    const match = logLines().map((line) => /hud: people staff first row (\d+) at (-?\d+),(-?\d+) size (\d+)x(\d+)/.exec(line)).filter(Boolean).pop();
    return match ? { index: +match[1], x: +match[2], y: +match[3], w: +match[4], h: +match[5] } : null;
  });
  check(!!row, 'a real employee row is visible in the Staff tab');
  await windowClick(Math.round(row.x + row.w / 2), Math.round(row.y + row.h / 2), 1500);

  const selected = await waitFor(() => {
    const match = logLines().map((line) => /hud: people golfers \d+ staff \d+ selected (-?\d+) moving (-?\d+)/.exec(line)).filter(Boolean).pop();
    return match && +match[1] >= 0 ? { record: +match[1], moving: +match[2] } : null;
  });
  check(!!selected, 'clicking a Staff row selects an employee');
  const staffInfo = await B.request('staff');
  const record = staffInfo.base + selected.record * staffInfo.stride;
  const beforeZone = [await peek(record + 0x10, 'u8'), await peek(record + 0x11, 'u8')];
  const targetCandidates = [
    [parcelX + 2, parcelY + 2], [parcelX - 2, parcelY + 2],
    [parcelX + 2, parcelY - 2], [parcelX - 2, parcelY - 2],
    [parcelX + 4, parcelY], [parcelX - 4, parcelY],
    [parcelX, parcelY + 4], [parcelX, parcelY - 4],
  ];
  const targetTile = targetCandidates.find(([x, y]) =>
    x >= purchased.x0 && x <= purchased.x1 && y >= purchased.y0 && y <= purchased.y1 &&
    (x >= 128 || y >= 128) && (x !== beforeZone[0] || y !== beforeZone[1]));
  check(!!targetTile, `a high-coordinate tile inside tract ${purchased.tract + 1} differs from the employee's current zone ${beforeZone.join(',')}`);
  const [targetX, targetY] = targetTile;
  check(beforeZone[0] !== targetX || beforeZone[1] !== targetY, `employee starts at ${beforeZone.join(',')}, distinct from move target ${targetX},${targetY}`);

  // Selecting an employee can move the camera. Recenter only the camera after
  // selection; the employee and land fields are changed only by game controls.
  await symbols.write(B, 'paused_in_game', 1);
  await symbols.write(B, 'camera_tile_x', targetX);
  await symbols.write(B, 'camera_tile_y', targetY);
  await symbols.write(B, 'paused_in_game', 0);
  const target = await waitFor(async () => {
    const projected = await tileToScreen(symbols, B, targetX, targetY);
    return projected.screen && projected.clickable ? projected : null;
  }, 8000);
  check(!!target, `purchased tile ${targetX},${targetY} projects to a clickable course location`);

  const move = logLines().map((line) => /hud: people Move at (-?\d+),(-?\d+) size (\d+)x(\d+)/.exec(line)).filter(Boolean).pop();
  check(!!move, 'Move control is visible for the selected employee');
  await windowClick(Math.round(+move[1] + +move[3] / 2), Math.round(+move[2] + +move[4] / 2), 1000);
  check(!!(await waitFor(() => {
    const match = logLines().map((line) => /hud: people golfers \d+ staff \d+ selected (-?\d+) moving (-?\d+)/.exec(line)).filter(Boolean).pop();
    return match && +match[2] === selected.record;
  })), 'Move picks up the employee and waits for a course tile');
  await shot('move-armed');

  const canvas = await canvasInfo(B);
  const clickX = Math.round(target.screen[0] * 1920 / canvas.w);
  const clickY = Math.round(target.screen[1] * 1080 / canvas.h);
  await windowClick(clickX, clickY);
  const afterZone = [await peek(record + 0x10, 'u8'), await peek(record + 0x11, 'u8')];
  say(`staff record ${selected.record}: zone ${beforeZone.join(',')} -> ${afterZone.join(',')}; tract ${purchased.tract + 1}; click ${targetX},${targetY}`);
  check(afterZone[0] === targetX && afterZone[1] === targetY, `actual Staff Move stores the purchased tile ${targetX},${targetY} as unsigned bytes`);
  check(afterZone[0] !== beforeZone[0] || afterZone[1] !== beforeZone[1], `actual Staff Move changes the employee zone from ${beforeZone.join(',')} to ${afterZone.join(',')}`);
  check(afterZone[0] >= purchased.x0 && afterZone[0] <= purchased.x1 && afterZone[1] >= purchased.y0 && afterZone[1] <= purchased.y1, 'employee remains inside the tract purchased through the game screen');
  await shot('employee-on-purchased-land');

  check(checks >= 9, `${checks} focused purchased-land assertions completed`);
  say(`PASS: purchased tract ${purchased.tract + 1}, map ${grid.w}x${grid.h}, employee zone ${afterZone.join(',')}`);
} catch (error) {
  failed = error;
  say(`FAIL: ${error.stack || error.message}`);
} finally {
  const cleanup = [];
  for (const [id, owned] of instances.registered) {
    try { cleanup.push(await instances.stop(id)); }
    catch (error) {
      cleanup.push({ id, error: String(error), log: owned.log, launcher_output: path.join(owned.dir, 'launcher-output.txt') });
      failed ??= error;
      say(`FAIL: cleanup ${id}: ${error.stack || error.message}`);
    }
  }
  say(`Evidence: ${out}`);
  fs.writeFileSync(path.join(out, 'cleanup.json'), `${JSON.stringify(cleanup, null, 2)}\n`);
  fs.writeFileSync(path.join(out, 'result.txt'), `${lines.join('\n')}\n`);
}

if (failed) process.exitCode = 1;

// Card task-94 (and task-95): the People tray's Golfers and Staff lists in the Frosted Mint HUD.
// One hidden, muted game (the simgolf bridge, ghost desktop), the Showcase Resort save at 1920x1080 windowed.
//   node tests/native/people_tray.mjs [shots-dir]
// Golfers: the list shows every golfer on the course with mood counts; the wheel scrolls it; a click on a row
// selects that golfer and moves the camera to their tile (golf's own selection and camera variables).
// Staff: the list shows the hired; Hire adds one; Fire takes $2,500 and removes them; Rename changes the name
// golf holds; Move then a click on the course changes their tile. Each is checked in golf's memory.
// Prints PASS/FAIL lines; exit 0 when none failed, 1 otherwise, 3 cannot run.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const lib = (f) => import(pathToFileURL(path.join(root, 'tools/mcp/simgolf/lib', f)).href);
const { Instances } = await lib('instances.js');
const { Symbols } = await lib('symbols.js');
const { UI } = await lib('ui.js');
const { bmpToPng } = await lib('png.js');

const shotsDir = path.resolve(process.argv[2] || path.join(root, 'evidence', 'task-94'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const lines = [];
const say = (s) => { console.log(s); lines.push(s); };
const check = (ok, what) => { say(`${ok ? 'PASS' : 'FAIL'}: ${what}`); if (!ok) fails++; };

const save = path.join(root, 'game', 'Saved Games', 'Showcase Resort.sve');
if (!fs.existsSync(save)) { console.log(`skip: ${save} missing`); process.exit(3); }
fs.mkdirSync(shotsDir, { recursive: true });

const instances = new Instances(root);
const inst = await instances.launch({ env: { SIMGOLF_DISPLAY: 'display=windowed;window=1920x1080' } });
const B = inst.bridge;
try {
  await instances.waitTitle(inst);
  const symbols = new Symbols(path.join(root, 'data', 'symbols.json'));
  const ui = new UI(inst, symbols);
  await ui.load(save);

  const logText = () => fs.readFileSync(inst.log, 'utf8');
  const logLines = () => logText().split(/\r?\n/);
  const pk = async (addr, type = 'i32', len) => (await B.request('peek', { addr, type, len })).value;
  const money = async () => (await pk(0x571fd4)) * 100;
  const shot = async (name) => {
    const bmp = path.resolve(shotsDir, name + '.bmp').replaceAll('\\', '/');
    await B.request('hdshot', { path: bmp });
    fs.writeFileSync(path.join(shotsDir, name + '.png'), bmpToPng(fs.readFileSync(bmp)));
    fs.rmSync(bmp);
  };
  const last = (re) => { const l = logLines().filter((x) => re.test(x)).pop(); return l ? re.exec(l) : null; };
  const people = () => {
    const m = last(/hud: people golfers (\d+) staff (\d+) selected (-?\d+) moving (-?\d+) \(moods (\d+) (\d+) (\d+) (\d+) (\d+), waiting (\d+)\)/);
    return m ? { golfers: +m[1], staff: +m[2], sel: +m[3], moving: +m[4], moods: m.slice(5, 10).map(Number), waiting: +m[10] } : null;
  };
  const rect = (re) => { const m = last(re); return m ? { x: +m[1], y: +m[2], w: +m[3], h: +m[4], i: m[5] === undefined ? 0 : +m[5] } : null; };
  const firstRow = (kind) => { const m = last(new RegExp(`hud: people ${kind} first row (\\d+) at (-?\\d+),(-?\\d+) size (\\d+)x(\\d+)`)); return m ? { i: +m[1], x: +m[2], y: +m[3], w: +m[4], h: +m[5] } : null; };
  const tileAt = (name) => { const m = last(new RegExp(`hud: people ${name} at (-?\\d+),(-?\\d+) size (\\d+)x(\\d+)`)); return m ? { x: +m[1], y: +m[2], w: +m[3], h: +m[4] } : null; };
  const centre = (r) => [Math.round(r.x + r.w / 2), Math.round(r.y + r.h / 2)];
  const click = async (x, y) => { await B.request('wmove', { x, y }); await sleep(600); await B.request('wclick', { x, y }); await sleep(2500); };
  const waitFor = async (fn, ms, step = 400) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) return null; await sleep(step); } };

  const openTab = async (x, panel) => {   // bar, People, a tab; waits for its panel (tries again: the first window click after a long run can be lost)
    for (let attempt = 0; attempt < 3; attempt++) {
      const m = logLines().length;
      await click(36, 1044);
      await click(196, 1044);
      await click(x, 939);
      const up = await waitFor(() => logLines().slice(m).some((l) => l.includes(`hud: people panel up: ${panel}`)), 12000);
      say(`open ${panel}: attempt ${attempt + 1} ${up ? 'up' : 'not up'}`);
      if (up) { await sleep(1500); return true; }
    }
    return false;
  };

  await sleep(6000);
  // more golfers: the game at ten times speed until 30 are out (or 4 minutes), then paused
  await B.request('mods_set', { key: 'gameplay.speed', value: '10', persist: 0 });
  const many = await waitFor(() => { const p = people(); return p && p.golfers >= 30 ? p : null; }, 45000, 2000);
  await B.request('mods_set', { key: 'gameplay.speed', value: '1', persist: 0 });
  await symbols.write(B, 'paused_in_game', 1);
  await sleep(1500);
  const p0 = people();
  say(`golfers on the course: ${p0 ? p0.golfers : '?'}, staff ${p0 ? p0.staff : '?'}, moods ${p0 ? p0.moods.join('/') : '?'}`);
  say(many ? 'NOTE: 30 or more golfers on the course' : `NOTE: the save reaches ${p0 ? p0.golfers : '?'} golfers in this time (under 30); the list still scrolls past its visible rows`);

  // ---- Golfers tab: bar (36,1044), People (196,1044), Golfers tab (145,939)
  check(await openTab(145, 'Golfers'), 'the Golfers panel comes up');
  await shot('1-golfers-list');
  const p1 = people();
  check(p1 && p1.golfers === p0.golfers && p1.moods.reduce((a, b) => a + b, 0) === p1.golfers, `the mood counts add up to the ${p1 && p1.golfers} golfers (${p1 && p1.moods.join('/')})`);
  const row0 = firstRow('golfer');
  check(!!row0, 'the Golfers list is drawn (first row logged)');
  if (row0) {
    const [rx, ry] = centre(row0);
    await B.request('wwheel', { x: rx, y: ry, n: -6 });   // towards you: the list moves up
    await sleep(1500);
    const row1 = firstRow('golfer');
    say(`first row after the wheel: ${row1 && row1.i} (was ${row0.i})`);
    check(row1 && row1.i > row0.i, 'the wheel scrolls the golfer list');
    await shot('2-golfers-list-scrolled');
    await B.request('wwheel', { x: rx, y: ry, n: 12 });
    await sleep(1500);
    const row2 = firstRow('golfer');
    check(row2 && row2.i === 0, 'the wheel scrolls it back to the top');
    // click the third row: golf's selection and camera
    const camBefore = [await pk(0x4c2ba0), await pk(0x4c2ba4)];
    const m = logLines().length;
    const [cx, cy] = [rx, Math.round(ry + 2 * (row0.h + 4))];   // the list is at the top: the third row
    await click(cx, cy);
    await sleep(2500);
    const shown = logLines().slice(m).map((l) => /hud: show golfer (\d+)/.exec(l)).filter(Boolean).pop();
    check(!!shown, 'a click on a golfer row asks golf to show that golfer');
    if (shown) {
      const slot = +shown[1];
      const sel = await pk(0x53df54);
      const cam = [await pk(0x4c2ba0), await pk(0x4c2ba4)];
      const tile = [(await pk(0x5794b8 + slot * 0x100)) >> 10, (await pk(0x5794bc + slot * 0x100)) >> 10];
      say(`golfer slot ${slot}: selection ${sel}, camera ${cam.join(',')} (was ${camBefore.join(',')}), golfer tile ${tile.join(',')}`);
      check(sel === slot + 1, 'that golfer is selected (their card opens)');
      check(Math.abs(cam[0] - tile[0]) <= 2 && Math.abs(cam[1] - tile[1]) <= 2, 'the camera moved to the golfer');
      await shot('3-golfer-card');
    }
  }

  // ---- Staff tab: dock again, Staff tab (305,939)
  await symbols.write(B, 'paused_in_game', 1);
  await B.request('poke', { addr: '0x53df54', type: 'i32', value: 0 });
  await sleep(800);
  check(await openTab(305, 'Staff'), 'the Staff panel comes up');
  await shot('4-staff-list');
  let p2 = people();
  const staff0 = p2 ? p2.staff : -1;
  check(staff0 >= 3, `the Staff list shows the hired (${staff0})`);
  check(!!firstRow('staff') && !!tileAt('Hire'), 'the staff list and the Hire tile are drawn');

  // hire: the original menu's Ranger row
  const hire = tileAt('Hire');
  if (hire) {
    const [hx, hy] = centre(hire);
    const mny = await money();
    await click(hx, hy);
    await sleep(2500);
    await shot('5-hire-menu');
    await B.request('click', { x: 400, y: 252 });
    await sleep(3000);
    p2 = people();
    await shot('6-after-hire');
    check(p2 && p2.staff === staff0 + 1, `Hire adds an employee (${staff0} -> ${p2 && p2.staff})`);
  }

  // select the last employee in the list
  const sidx = (p2 ? p2.staff : 1) - 1;
  let r0 = firstRow('staff');
  if (r0) {
    await B.request('wwheel', { x: Math.round(r0.x + r0.w / 2), y: Math.round(r0.y + r0.h / 2), n: -30 });   // to the end of the list: Staff scrolls past 8
    await sleep(1500);
    r0 = firstRow('staff');
    say(`staff list scrolled: first row shown ${r0.i}`);
    check(r0.i > 0, 'the staff list scrolls past 8');
    await shot('6b-staff-scrolled');
    const [sx, sy] = [Math.round(r0.x + r0.w / 2), Math.round(r0.y + r0.h / 2 + (sidx - r0.i) * (r0.h + 4))];
    await click(sx, sy);
    await sleep(2000);
    p2 = people();
    check(p2 && p2.sel >= 0, `a click on an employee row selects them (record ${p2 && p2.sel})`);
    await shot('7-staff-selected');
    const rec = p2 ? p2.sel : -1;
    if (rec >= 0) {
      const staffInfo = await B.request('staff');
      const EMP = staffInfo.base + rec * staffInfo.stride;
      // rename
      const ren = tileAt('Rename');
      check(!!ren && !!tileAt('Fire') && !!tileAt('Move'), 'Fire, Move and Rename appear once an employee is selected');
      if (ren) {
        const [qx, qy] = centre(ren);
        await click(qx, qy);
        await sleep(2000);
        await shot('8-rename-box');
        await symbols.write(B, 'paused_in_game', 0);   // typing needs the game running
        await B.request('key', { name: 'Backspace', count: 30 });
        await B.request('text', { text: 'Zed Tester' }, 600000);
        await sleep(500);
        await B.request('key', { name: 'Return' });
        await sleep(2500);
        const nm = await pk(EMP + 0x2a, 'str', 24);
        say(`name held by golf: ${JSON.stringify(nm)}`);
        check(nm === 'Zed Tester', 'Rename changes the name golf holds');
        await shot('9-renamed');
        await symbols.write(B, 'paused_in_game', 1);
      }
      // move: the tile before, a click on the course, the tile after
      const mv = tileAt('Move');
      p2 = people();
      if (mv && p2 && p2.sel === rec) {
        const t0 = [await pk(EMP + 0x10, 'i8'), await pk(EMP + 0x11, 'i8')];
        const [qx, qy] = centre(mv);
        await click(qx, qy);
        await sleep(1500);
        p2 = people();
        check(p2 && p2.moving === rec, 'Move picks the employee up (golf is waiting for a tile)');
        await shot('10-move-armed');
        await click(760, 420);
        await sleep(2500);
        const t1 = [await pk(EMP + 0x10, 'i8'), await pk(EMP + 0x11, 'i8')];
        say(`employee tile ${t0.join(',')} -> ${t1.join(',')}`);
        check(t0[0] !== t1[0] || t0[1] !== t1[1], 'a click on the course moves them to that tile');
        await shot('11-moved');
      } else check(false, 'Move tile present with the employee selected');
      // fire: a click on the course tucked the tray away: open it again, select again, then Fire
      await openTab(305, 'Staff');
      p2 = people();
      const r1 = firstRow('staff');
      if (p2 && p2.sel !== rec && r1) {
        await click(Math.round(r1.x + r1.w / 2), Math.round(r1.y + r1.h / 2 + (sidx - r1.i) * (r1.h + 4)));
        await sleep(1500);
        p2 = people();
      }
      const fire = tileAt('Fire');
      if (fire && p2 && p2.sel === rec) {
        const staffBefore = p2.staff, mBefore = await money();
        const [qx, qy] = centre(fire);
        await click(qx, qy);
        await sleep(2500);
        p2 = people();
        const mAfter = await money();
        say(`money ${mBefore} -> ${mAfter}`);
        check(p2 && p2.staff === staffBefore - 1, `Fire removes the employee (${staffBefore} -> ${p2 && p2.staff})`);
        check(mBefore - mAfter === 2500, 'Fire takes $2,500');
        await shot('12-fired');
        await click(225, 939);   // the Your pro tab: its labels fit (task-92 tiles)
        await sleep(1500);
        await shot('12b-your-pro');
      } else check(false, 'Fire tile present with the employee selected');
    }
  }
  // ---- Membership roster (F9): arrows are drawn, the wheel scrolls it
  await B.request('poke', { addr: '0x53df54', type: 'i32', value: 0 });
  await symbols.write(B, 'paused_in_game', 0);
  await sleep(500);
  await B.request('key', { name: 'F9' });
  await sleep(3000);
  await shot('13-roster');
  const before = fs.readFileSync(path.join(shotsDir, '13-roster.png'));
  await B.request('wwheel', { x: 900, y: 500, n: -3 });
  await sleep(2500);
  await shot('14-roster-scrolled');
  const after = fs.readFileSync(path.join(shotsDir, '14-roster-scrolled.png'));
  check(!before.equals(after), 'the wheel scrolls the membership roster (the picture changes)');
  await B.request('key', { name: 'Escape' });
  await sleep(1000);
  check(logLines().filter((l) => /crash|exception|FATAL/i.test(l)).length === 0, 'no crash in golf.log');
} catch (e) {
  say(`FAIL: test error ${e && e.stack ? e.stack : e}`);
  fails++;
} finally {
  try { fs.copyFileSync(inst.log, path.join(shotsDir, 'people_tray-golf.log')); } catch { /* ignore */ }
  fs.writeFileSync(path.join(shotsDir, 'people_tray.txt'), lines.join('\n') + '\n');
  try { await instances.stop(inst.id); } catch { /* gone */ }
}
process.exit(fails ? 1 : 0);

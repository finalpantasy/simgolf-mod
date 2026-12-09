// Card task-102: a new HARD career opens the Frosted Mint pro profile page by itself. It must answer within a frame
// or two, not flicker, say what to do, let every chip be clicked once, and hand the 10 skill points on.
//   node tests/native/pro_profile.mjs        (one hidden, muted game, windowed 1920x1080, window-pixel clicks)
// Evidence: evidence/task-102/. Exit 0 when all checks pass. Sibling of tests/native/pro_setup.mjs (card task-92), which
// covers the skill points and the accomplishment board through golf's own dialogs.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { connect } from '../../tools/mcp/simgolf/lib/client.js';

const root = path.resolve(import.meta.dirname, '..', '..');
const ev = path.join(root, 'evidence', 'task-102');
fs.mkdirSync(ev, { recursive: true });
const lines = [];
const say = (s) => { console.log(s); lines.push(s); };
let failed = 0;
const check = (name, ok, detail = '') => { say(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ' (' + detail + ')' : ''}`); if (!ok) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const c = await connect();
const fpsFile = path.join(root, 'build', 'tmp', 'task102-fps.csv').replaceAll('\\', '/');
fs.mkdirSync(path.dirname(fpsFile), { recursive: true });
fs.rmSync(fpsFile, { force: true });
const fpsRows = () => { try { return fs.readFileSync(fpsFile, 'utf8').split('\n').slice(1).filter(Boolean).map((l) => l.split(',').map(Number)); } catch { return []; } };
// presented frame ms and game frames per second over a slice of fpslog rows
const stat = (rows) => {
  if (rows.length < 3) return { n: rows.length };
  const ms = rows.map((r) => r[1]).sort((x, y) => x - y);
  const dt = (rows.at(-1)[0] - rows[0][0]) / 1000, dg = rows.at(-1)[2] - rows[0][2];
  return { n: rows.length, mean_ms: +(ms.reduce((x, y) => x + y, 0) / ms.length).toFixed(2), p95_ms: ms[Math.floor(ms.length * 0.95)], max_ms: ms.at(-1), game_fps: +(dg / dt).toFixed(1), seconds: +dt.toFixed(1) };
};
let h;
const tag = process.env.PRO_TAG ? process.env.PRO_TAG + '-' : '';   // baseline- for the build before the fix
const shot = (n) => c.call('screenshot', { instance: h, hd: true, save_as: path.join(ev, tag + n + '.png') }, { allowError: true });
const logs = async () => (await c.call('logs', { instance: h, lines: 2000 }, { allowError: true })).text;
const waitLog = async (re, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (re.test(await logs())) return true; await sleep(500); } return false; };
const waitFor = async (fn, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await sleep(400); } return false; };
const pk = async (a, t) => (await c.call('peek', { instance: h, addr: a, type: t })).json.value;
const wclick = (x, y, button) => c.call('window_click', { instance: h, x: Math.round(x), y: Math.round(y), button });
const wmove = (x, y) => c.call('window_move', { instance: h, x: Math.round(x), y: Math.round(y) });
// the newest "reports: layout kind K ..." line as { name: [x, y] } (30 the profile page, 33 the skill points page)
const layout = async (kind = 30) => {
  const l = (await logs()).split('\n').filter((x) => x.includes(`reports: layout kind ${kind} `)).pop();
  if (!l) return null;
  const o = { _line: l };
  for (const m of l.matchAll(/ ([A-Za-z0-9+\-=]+) (\d+),(\d+)/g)) o[m[1]] = [+m[2], +m[3]];
  const t = /target (\d+)x(\d+)/.exec(l);
  if (t) o._target = [+t[1], +t[2]];
  return o;
};
const loopRates = async (kind = 30) => (await logs()).split('\n').filter((x) => x.includes(`reports: kind ${kind} loop`)).map((x) => +/loop ([\d.]+)\/s/.exec(x)[1]);
// in-game time from the page's click (the native action, when the mouse button comes up) to golf having taken it
// (golf's state changed): pairs each click action after the last line matching `after` (the page opening) with the
// next state change, the first `n` of them
const gameLatency = async (after, n) => {
  let ls = (await logs()).split('\n');
  const k = ls.findLastIndex((l) => after.test(l));
  if (k >= 0) ls = ls.slice(k + 1);
  const out = [];
  for (let i = 0; i < ls.length && out.length < n; i++) {
    const m = /reports: native action 3 arg \d+ at (\d+) ms/.exec(ls[i]);
    if (!m) continue;
    for (let j = i + 1; j < ls.length; j++) {
      const s = /reports: golf state changed at (\d+) ms/.exec(ls[j]);
      if (s) { out.push(+s[1] - +m[1]); break; }
    }
  }
  return out;
};
const diff = process.env.PRO_DIFFICULTY || 'hard';
// the screenshot tool's PNG (8-bit RGB, filter 0 on every row: tools/mcp/simgolf/lib/png.js encodePng)
function decodePng(buf) {
  let p = 8, w = 0, hgt = 0;
  const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString('ascii', p + 4, p + 8);
    if (type === 'IHDR') w = buf.readUInt32BE(p + 8), hgt = buf.readUInt32BE(p + 12);
    if (type === 'IDAT') idat.push(buf.subarray(p + 8, p + 8 + len));
    p += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const rgb = Buffer.alloc(w * hgt * 3);
  for (let y = 0; y < hgt; y++) raw.copy(rgb, y * w * 3, y * (w * 3 + 1) + 1, (y + 1) * (w * 3 + 1));
  return { width: w, height: hgt, rgb };
}
// task-102c: golf's OLD screen showing beside a Frosted page (the art pack's hi-res copies of its sprites): the strips
// left and right of the panel must have none of its colours (the skill screen's gold arrows, the lavender ones; under
// the scrim they are darker but keep their hue). The course there is greens, browns, water blue and sand.
const oldScreenPixels = async (name) => {
  const L = await layout(name === 'skills' ? 33 : 30);
  const pm = L && / panel (\d+),(\d+),(\d+),(\d+)/.exec(L._line);
  const r = await c.call('screenshot', { instance: h, hd: true }, { allowError: true });
  const img = r.images[0] ? decodePng(Buffer.from(r.images[0].data, 'base64')) : null;
  if (!img || !pm) return { gold: -1, lavender: -1 };
  const [px, py, pw, ph] = pm.slice(1).map(Number);
  let gold = 0, lavender = 0;
  for (let y = py; y < Math.min(img.height, py + ph); y += 2)
    for (let x = 0; x < img.width; x += 2) {
      if (x >= px - 4 && x < px + pw + 4) continue;
      const o = (y * img.width + x) * 3, R = img.rgb[o], G = img.rgb[o + 1], B = img.rgb[o + 2];
      if (R > 170 && G > 140 && B < 110 && G > R * 0.72) gold++;   // calibrated on the reported case: 4876 and 222 before, 3 and 4 after
      if (B > R + 20 && B > G + 20 && R > G + 8 && B > 140) lavender++;
    }
  return { gold, lavender };
};
const PART = process.env.PRO_PART || 'start';   // start: the career-start popup (SIMGOLF_PRO_SETUP=start); vanilla; practice
const artEnv = process.env.PRO_ART === 'original' ? {} : { SIMGOLF_ART_DEFAULT: 'hd' };   // as the game is played: the HD art pack on
const launch = async (env) => (await c.call('launch', {
  ...(process.env.SIMGOLF_GAME_DIR ? { game_dir: process.env.SIMGOLF_GAME_DIR } : {}),
  mods: '[ui]\nfrontend=original\n',
  ...(process.env.PRO_EXE ? { exe: process.env.PRO_EXE } : {}),
  env: { SIMGOLF_DIALOGS: 'frosted_mint', SIMGOLF_REPORTS_LOG: '1', SIMGOLF_SEED: '12345', ...artEnv,
    SIMGOLF_DISPLAY: `display=windowed;window=1920x1080;fpslog=${fpsFile}`, ...env },
})).json.instance;
// the Your pro tab of the People tray (tests/native/people_tray.mjs places), then a tile's centre from the log
const yourPro = async (tile) => {
  for (let tries = 0; tries < 2; tries++) {
    for (const [x, y] of [[36, 1044], [196, 1044], [225, 939]]) { await wmove(x, y); await sleep(500); await wclick(x, y); await sleep(2000); }
    const ls = (await logs()).split('\n').filter((l) => l.includes(`hud: people ${tile} at `));
    const m = ls.length ? / at (-?\d+),(-?\d+) size (\d+)x(\d+)/.exec(ls.at(-1)) : null;
    if (m) return [+m[1] + +m[3] / 2, +m[2] + +m[4] / 2];
  }
  return null;
};

if (PART === 'vanilla') try {
  // As in 2002: a new career on Hard opens on the course with nothing in front of it; the pro exists (Gary Golf)
  h = await launch({});
  await sleep(3000);
  await c.call('new_game', { instance: h, mode: 'standard', difficulty: diff }, { allowError: true });
  await sleep(12000);
  const lg = await logs();
  check('a new career opens on the course, no pro popup (as in 2002)', !/hud: pro create|reports: open 30/.test(lg));
  await shot('v1-new-career-course');
  const edit = await yourPro('Edit pro');
  check('People > Your pro shows the Edit pro tile', !!edit, edit ? edit.join(',') : '');
  check('and the Practice tile', !!(await yourPro('Practice')));
  await shot('v2-your-pro-tab');
  check('golf\'s pro is Gary Golf, not set up yet', /Gary/.test(String((await c.call('peek', { instance: h, addr: '0x4d6098', type: 'str', len: 32 })).json.value)));
} catch (e) {
  check('the vanilla part ran to the end', false, String(e));
} finally {
  await c.call('stop', { instance: 'all' }, { allowError: true });
}

if (PART === 'practice') try {
  // As in 2002: the skill points come before the pro's first round. A saved career with holes; the pro's skills cleared
  // (a pro not set up yet); People > Your pro > Practice must open the Frosted skill page with golf's points, then send
  // the pro out.
  h = await launch({});
  await sleep(3000);
  const save = path.join(root, 'game', 'Saved Games', "Ocean's Edge 12 June 2001.sve");
  const ld = await c.call('load_game', { instance: h, name: save }, { allowError: true });
  say('load: ' + ld.text.slice(0, 160));
  await sleep(4000);
  await c.call('poke', { instance: h, addr: '0x5a5a04', type: 'bytes', value: '000000000000000000000000' }, { allowError: true });
  await c.call('poke', { instance: h, addr: '0x4c2c9c', type: 'u16', value: 0 }, { allowError: true });
  await sleep(1500);
  const pt = await yourPro('Practice');
  check('People > Your pro shows Practice', !!pt);
  await shot('p1-your-pro-practice');
  if (pt) {
    await wmove(...pt); await sleep(500); await wclick(...pt);
    check('Practice opens the Frosted skill page (golf asks for the points first, as in 2002)', await waitLog(/reports: layout kind 33 /, 20000));
    const line = (await logs()).split('\n').filter((l) => /reports: skills page for/.test(l)).pop() || '';
    say('page: ' + line);
    const pts = +((/, (\d+) points/.exec(line) || [])[1] || 0);
    check('golf gives 10 points (plus 3 for each accomplishment of this career)', pts >= 10 && (pts - 10) % 3 === 0, String(pts));
    await sleep(1500);
    await shot('p2-practice-skill-page');
    const old = await oldScreenPixels('skills');
    check("no old skill screen beside the page (golf's gold and lavender arrows)", old.gold < 50 && old.lavender < 50, JSON.stringify(old));
    const L = await layout(33);
    for (let k = 0; k < pts; k++) { await wclick(...L['sk' + (k % 10) + '+']); await sleep(450); }
    await waitFor(async () => { let t = 0; for (let i = 0; i < 10; i++) t += await pk('0x' + (0x5a5a04 + i).toString(16), 'u8'); return t === pts; }, 8000);
    const sk = [];
    for (let i = 0; i < 10; i++) sk.push(await pk('0x' + (0x5a5a04 + i).toString(16), 'u8'));
    check(`all ${pts} points spent through the page`, sk.reduce((a, b) => a + b, 0) === pts, sk.join(','));
    await shot('p3-practice-points-spent');
    await wclick(...L.done);
    const out = await waitFor(async () => (await pk('0x5a59f8', 'i32')) !== -1, 30000);
    check('Done sends the pro out for the Practice Round', out, String(await pk('0x5a59f8', 'i32')));
    await sleep(3000);
    await shot('p4-pro-on-the-course');
  }
} catch (e) {
  check('the practice part ran to the end', false, String(e));
} finally {
  await c.call('stop', { instance: 'all' }, { allowError: true });
}

if (PART === 'start') try {
  h = (await c.call('launch', {
    ...(process.env.SIMGOLF_GAME_DIR ? { game_dir: process.env.SIMGOLF_GAME_DIR } : {}),   // default: this checkout's mirror of game/
    mods: '[ui]\nfrontend=original\n',
    ...(process.env.PRO_EXE ? { exe: process.env.PRO_EXE } : {}),   // A/B against another build
    env: { SIMGOLF_DIALOGS: 'frosted_mint', SIMGOLF_PRO_SETUP: 'start', SIMGOLF_REPORTS_LOG: '1', SIMGOLF_SEED: '12345', ...artEnv,
      SIMGOLF_DISPLAY: `display=windowed;window=1920x1080;fpslog=${fpsFile}` },
  })).json.instance;
  await sleep(3000);
  const ng = await c.call('new_game', { instance: h, mode: 'standard', difficulty: diff }, { allowError: true });
  say('new game: ' + ng.text.slice(0, 200));
  const rowsAtCourse = fpsRows().length;
  check(`a new ${diff} career opens the pro creation by itself`, await waitLog(/hud: pro create/, 120000));
  check('the Frosted pro profile page is up', await waitLog(/reports: layout kind 30 /, 20000));
  await sleep(4000);
  const rowsPageOpen = fpsRows().length;
  const L0 = await layout();
  say('layout: ' + (L0 ? L0._line : 'none'));
  await shot('1-profile-open');
  {
    const old = await oldScreenPixels('profile');
    check("no old profile page beside the panel (golf's gold and lavender buttons)", old.gold < 50 && old.lavender < 50, JSON.stringify(old));
  }
  const idle = stat(fpsRows().slice(rowsPageOpen - 60));
  const course = stat(fpsRows().slice(Math.max(0, rowsAtCourse - 60), rowsAtCourse));
  say('presenter, course view before the page: ' + JSON.stringify(course));
  say('presenter, page open and idle: ' + JSON.stringify(idle));
  say('golf loop rate of the page (per second): ' + (await loopRates()).join(' '));
  if (!L0) throw new Error('no layout');
  // flicker: 20 pictures of the presenter in a row; the strip left of the panel (the frosted course under the scrim)
  // must look the same in all of them (golf's old page showing through for a frame would jump its brightness)
  {
    const lum = [];
    for (let i = 0; i < 20; i++) {
      const r = await c.call('screenshot', { instance: h, hd: true }, { allowError: true });
      const img = r.images[0] ? decodePng(Buffer.from(r.images[0].data, 'base64')) : null;
      if (!img) continue;
      const x1 = Math.floor(img.width * 0.15), y0 = Math.floor(img.height * 0.1), y1 = Math.floor(img.height * 0.9);
      let s = 0, n = 0;
      for (let y = y0; y < y1; y += 2) for (let x = 0; x < x1; x += 2) { const o = (y * img.width + x) * 3; s += img.rgb[o] + img.rgb[o + 1] + img.rgb[o + 2]; n++; }
      lum.push(s / n / 3);
      await sleep(120);
    }
    const med = [...lum].sort((a, b) => a - b)[Math.floor(lum.length / 2)];
    const dev = Math.max(...lum.map((v) => Math.abs(v - med)));
    say('left strip brightness over 20 pictures: ' + lum.map((v) => v.toFixed(1)).join(' '));
    check('no flicker beside the page (20 pictures, the strip left of the panel keeps its brightness within 3 of 255)', lum.length >= 15 && dev < 3, `max deviation ${dev.toFixed(2)}`);
  }
  // each personality chip once: it must toggle on the first click
  const names = ['trait0', 'trait1', 'trait2', 'trait3', 'trait4'];
  say('personality bits at the start: ' + (await pk('0x4d60a8', 'u8')).toString(2));
  const lat = [];
  for (let i = 0; i < names.length; i++) {
    const L = await layout();
    const pt = L[names[i]];
    if (!pt) { check(`chip ${names[i]} is on the page`, false); continue; }
    const before = await pk('0x4d60a8', 'u8');
    const t0 = Date.now();
    await wclick(pt[0], pt[1]);
    let after = before, dt = -1;
    while (Date.now() - t0 < 6000) {
      await sleep(40);
      after = await pk('0x4d60a8', 'u8');
      if (after !== before) { dt = Date.now() - t0; break; }
    }
    lat.push(dt);
    check(`${names[i]} toggles on the first click`, after !== before, `${before.toString(2)} -> ${after.toString(2)}, ${dt} ms from the click`);
    await sleep(1200);
  }
  say('click to effect (ms): ' + lat.join(' '));
  const g1 = await gameLatency(/reports: open 30 /, 5);
  say('in the game, mouse up to golf taking the click (ms): ' + g1.join(' '));
  check('each chip click is taken within 200 ms of the mouse button coming up', g1.length === 5 && g1.every((v) => v < 200), g1.join(' '));
  await shot('2-profile-after-trait-clicks');
  say('golf loop rate of the page (per second): ' + (await loopRates()).join(' '));
  say('clicks dropped while another was being sent: ' + (await logs()).split('\n').filter((x) => /DROPPED/.test(x)).length);
  // Done, then the skill points
  // task-102c: every Look button changes golf's pro on the first click, and the portrait with it (golf's record of the pro
  // at 0x4d6098, the look bytes 0x4d60a8..0x4d60b7; the portrait is the picture golf draws, logged when it changes).
  // Hair colour is golf's for a woman only (as in 2002): the chip is off for Gary, and works after Gender.
  {
    const rec = async () => (await c.call('peek', { instance: h, addr: '0x4d60a8', type: 'bytes', len: 16 })).json.value;
    const pics = async () => (await logs()).split('\n').filter((l) => /reports: picture [01] /.test(l)).length;
    const seq = [['look1', 'Body type'], ['look2', 'Adult / child'], ['look2', 'Adult / child back'], ['look4', 'Skin tone'], ['look6', 'Shirt color'],
      ['look7', 'Pants color'], ['look5', 'Hair color (a man: off)'], ['look3', 'Gender'], ['look5', 'Hair color'], ['look3', 'Gender back']];
    const q0 = await pics();
    await sleep(1800);
    const idleNew = (await pics()) - q0;   // a portrait that changes by itself would make the picture count meaningless
    say(`portrait pictures while nothing is clicked (1.8 s): ${idleNew}`);
    for (const [ctl, name] of seq) {
      const L = await layout();
      const r0 = await rec(), p0 = await pics();
      await wclick(...L[ctl]);
      await sleep(900);
      const r1 = await rec(), p1 = await pics();
      if (name.includes('off')) check(`${name}: nothing changes, as in 2002`, r0 === r1, `${r0} -> ${r1}`);
      // shirt and pants: golf changes the pro but redraws nothing on this page (it applies them to the golfer on the
      // course as the page closes, as in 2002); the chip shows the colour number
      else if (/Shirt|Pants/.test(name)) check(`${name} changes the pro on the first click (shown on the chip; on the course after)`, r0 !== r1, `${r0} -> ${r1}`);
      else check(`${name} changes the pro on the first click, and the portrait`, r0 !== r1 && p1 > p0, `${r0} -> ${r1}, portrait pictures ${p0} -> ${p1}`);
    }
    await shot('2b-profile-after-look-clicks');
    // Face opens golf's face picker (its own screen, as in 2002); a right click leaves it
    const L = await layout();
    await wclick(...L.look0);
    check('Face opens the face picker', await waitLog(/reports: profile nested screen open/, 8000));
    await sleep(1500);
    await shot('2c-face-picker');
    await c.call('click', { instance: h, x: 400, y: 300, button: 'right' }, { allowError: true });
    check('a right click leaves the face picker', await waitLog(/reports: profile nested screen closed/, 8000));
    await sleep(1000);
  }
  const Lc = await layout();
  await wclick(...Lc.done);
  check('Next leaves the profile page', await waitLog(/reports: closed 30/, 30000));
  // the skill points: the Frosted page (kind 33) instead of golf's old screen with the yellow arrows
  const skOn = await waitLog(/reports: layout kind 33 /, 20000);
  check('the skill points open as the Frosted page', skOn);
  await sleep(1500);
  await shot('3-skill-points-page');
  {
    const old = await oldScreenPixels('skills');
    check("no old skill screen beside the page (golf's gold and lavender arrows)", old.gold < 50 && old.lavender < 50, JSON.stringify(old));
  }
  if (skOn) {
    const lv = async (i) => pk('0x' + (0x5a5a04 + i).toString(16), 'u8');
    const lat2 = [];
    for (let i = 0; i < 10; i++) {
      const L = await layout(33);
      const pt = L['sk' + i + '+'];
      if (!pt) { check(`skill ${i} has a + button`, false); continue; }
      const before = await lv(i);
      const t0 = Date.now();
      await wclick(pt[0], pt[1]);
      let after = before, dt = -1;
      while (Date.now() - t0 < 5000) { await sleep(30); after = await lv(i); if (after !== before) { dt = Date.now() - t0; break; } }
      lat2.push(dt);
      if (after === before) check(`skill ${i} + adds a level on the first click`, false, `${before} -> ${after}`);
    }
    const sk = [];
    for (let i = 0; i < 10; i++) sk.push(await lv(i));
    check('the 10 points are spent through the page, one per skill', sk.every((v) => v === 1), sk.join(','));
    say('skill click to effect (ms): ' + lat2.join(' '));
    const g2 = await gameLatency(/reports: open 33 /, 10);
    say('in the game, mouse up to golf taking the + (ms): ' + g2.join(' '));
    check('each + is taken within 200 ms of the mouse button coming up', g2.length === 10 && g2.every((v) => v < 200), g2.join(' '));
    say('golf loop rate of the skill page (per second): ' + (await loopRates(33)).join(' '));
    // one level taken back (golf gives the point back) and spent again
    const L = await layout(33);
    await wclick(...L['sk0-']);
    await sleep(800);
    check('- takes a level back', (await lv(0)) === 0, String(await lv(0)));
    await wclick(...L['sk0+']);
    await sleep(800);
    check('+ spends it again', (await lv(0)) === 1, String(await lv(0)));
    await shot('4-skill-points-spent');
    await wclick(...L.done);
    check('Done finishes the pro', await waitLog(/hud: pro done \(ready 1/, 20000));
    await sleep(2000);
    await shot('5-back-on-course');

    // task-102b: the HUD's People > Your pro > Skills tile opens the same page (no points: the levels and Done)
    const count = async (re) => (await logs()).split('\n').filter((l) => re.test(l)).length;
    const tileAt = async (name) => {
      const ls = (await logs()).split('\n').filter((l) => l.includes(`hud: people ${name} at `));
      const m = ls.length ? / at (-?\d+),(-?\d+) size (\d+)x(\d+)/.exec(ls.at(-1)) : null;
      return m ? [+m[1] + +m[3] / 2, +m[2] + +m[4] / 2] : null;
    };
    const opened0 = await count(/reports: open 33 /);
    let tile = null;
    for (let tries = 0; tries < 2 && !tile; tries++) {   // bar, People, Your pro (tests/native/people_tray.mjs places)
      for (const [x, y] of [[36, 1044], [196, 1044], [225, 939]]) { await wmove(x, y); await sleep(500); await wclick(x, y); await sleep(2000); }
      tile = await tileAt('Skills');
    }
    check('the Your pro tab shows its Skills tile', !!tile, tile ? tile.join(',') : 'no tile in the log');
    if (tile) {
      await wmove(...tile);
      await sleep(500);
      await wclick(...tile);
      check('the Skills tile opens the Frosted skill page', await waitLog(/hud: pro skills \(ready 1\)/, 10000) && (await waitFor(async () => (await count(/reports: open 33 /)) > opened0, 10000)));
      await sleep(1500);
      await shot('6-hud-skills-tile-page');
      const Lh = await layout(33);
      await wclick(...Lh.done);
      check('Done closes it and keeps the skills', await waitFor(async () => (await count(/hud: pro done \(ready 1/)) >= 2, 10000) &&
        (await Promise.all([...Array(10).keys()].map(lv))).reduce((a, b) => a + b, 0) === 10);
      await sleep(1500);
    }

    // task-102b: an accomplishment (golf's FUN_0046e7b0, as tests/native/pro_setup.mjs) goes straight to the skill page
    const opened1 = await count(/reports: open 33 /);
    await c.call('call_function', { instance: h, addr: '0x46e7b0', args: [3, 0x8200, 0x8200] }, { allowError: true });
    await sleep(3000);
    await c.call('click', { instance: h, x: 400, y: 300 }); await sleep(3000);   // the first click brings the board up
    await shot('7-accomplishment-board');
    await c.call('click', { instance: h, x: 400, y: 300 });   // the second ends its wait
    const acc = await waitFor(async () => (await count(/reports: open 33 /)) > opened1, 15000);
    check('an accomplishment goes straight to the Frosted skill page', acc);
    const pageLine = (await logs()).split('\n').filter((l) => /reports: skills page for/.test(l)).pop() || '';
    say('page: ' + pageLine);
    check('the page gives 3 new points (header "3 new skill points")', /3 points, who 156, native 1/.test(pageLine), pageLine);
    await sleep(1500);
    await shot('8-accomplishment-skill-page');
    if (acc) {
      const La = await layout(33);
      for (let i = 0; i < 3; i++) { await wclick(...La['sk' + i + '+']); await sleep(500); }
      await sleep(800);
      await shot('9-accomplishment-points-spent');
      const total = (await Promise.all([...Array(10).keys()].map(lv))).reduce((a, b) => a + b, 0);
      check('the 3 new points are spent through the page', total === 13, String(total));
      const closed = await count(/reports: closed 33/);
      await wclick(...La.done);
      check('Done goes back to the game', await waitFor(async () => (await count(/reports: closed 33/)) > closed, 10000));
      await sleep(2000);
      await shot('10-after-accomplishment');
    }
  }
  say('presenter, whole run: ' + JSON.stringify(stat(fpsRows())));
  fs.writeFileSync(path.join(ev, tag + 'golf-reports.log'), (await logs()).split('\n').filter((l) => /reports: |hud: pro/.test(l)).join('\n') + '\n');
  say('log tail: ' + (await logs()).split('\n').filter((l) => /hud: pro|reports: (layout|closed|open)|DROPPED/.test(l)).slice(-12).join(' | '));
} catch (e) {
  check('the test ran to the end', false, String(e));
} finally {
  await c.call('stop', { instance: 'all' }, { allowError: true });
}
fs.writeFileSync(path.join(ev, tag + 'pro_profile_' + PART + '_' + diff + '.txt'), lines.join('\n') + '\n');
await c.close();
process.exit(failed ? 1 : 0);

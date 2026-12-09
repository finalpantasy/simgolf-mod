// tests/native/updates.mjs (card task-80): the Updates panel, the update notice and "Check for updates",
// driven through the game bridge on a hidden desktop (muted). Run by tests/native/updates.sh.
//
//   node tests/native/updates.mjs <notice|off> <SIMGOLF_DISPLAY> <shots-dir>
//
//   notice: a stub release feed (a local file, SIMGOLF_UPDATE_FEED) names 0.9.9 with a zip and a .sha256
//           (local files too). The start menu shows "SimGolf Remastered 0.9.9 is out"; the Updates button
//           opens the panel (rows open and close, Esc and the X close it); Update now downloads the zip,
//           checks the hash and stops (SIMGOLF_UPDATE_NO_APPLY).
//   off:    [updates] check=0: no request is made, no notice (the log says so).
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const lib = (f) => import(pathToFileURL(path.join(root, 'tools/mcp/simgolf/lib', f)).href);
const { Instances } = await lib('instances.js');
const { bmpToPng } = await lib('png.js');

const [mode, display, shotsDir] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${mode}: ${what}`); if (!ok) fails++; };
fs.mkdirSync(shotsDir, { recursive: true });
const winW = +(/window=(\d+)x/.exec(display)?.[1] || 1920);

// the stub release: a zip with the one file the updater needs, its checksum, and the feed that names them
const stub = path.resolve(root, 'build', 'tmp', `updates-stub-${process.pid}`);
fs.rmSync(stub, { recursive: true, force: true });
fs.mkdirSync(path.join(stub, 'rel', 'SimGolf-Remastered-v0.9.9', 'app'), { recursive: true });
fs.writeFileSync(path.join(stub, 'rel', 'SimGolf-Remastered-v0.9.9', 'app', 'golf.exe'), 'stub');
const zip = path.join(stub, 'SimGolf-Remastered-v0.9.9-windows.zip');
execFileSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-a', '-cf', zip, '-C', path.join(stub, 'rel'), 'SimGolf-Remastered-v0.9.9']);
const sha = zip + '.sha256';
fs.writeFileSync(sha, crypto.createHash('sha256').update(fs.readFileSync(zip)).digest('hex') + '  ' + path.basename(zip) + '\n');
const feed = path.join(stub, 'latest.json');
fs.writeFileSync(feed, JSON.stringify({ tag_name: 'v0.9.9', assets: [
  { name: path.basename(zip), browser_download_url: zip }, { name: path.basename(sha), browser_download_url: sha }] }));

const instances = new Instances(root);
const inst = await instances.launch({
  mods: mode === 'off' ? '[updates]\ncheck=0\n' : undefined,
  env: { SIMGOLF_DISPLAY: display, SIMGOLF_FRONTEND_LOG: '1', SIMGOLF_UPDATE_FEED: feed, SIMGOLF_UPDATE_NO_APPLY: '1' },
});
const B = inst.bridge;
class Done extends Error {}
try {
  await instances.waitTitle(inst);
  const logLines = () => fs.readFileSync(inst.log, 'utf8').split(/\r?\n/);
  const mark = () => Math.max(0, logLines().length - 2);   // (the last entry is the empty text after the final newline)
  const logHas = (re, from = 0) => logLines().slice(from).some((l) => re.test(l));
  async function waitLog(from, re, ms = 15000) {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { if (logHas(re, from)) return true; await sleep(150); }
    return false;
  }
  const shot = async (name) => {
    const bmp = path.resolve(shotsDir, name + '.bmp').replaceAll('\\', '/');
    await B.request('hdshot', { path: bmp });
    fs.writeFileSync(path.join(shotsDir, name + '.png'), bmpToPng(fs.readFileSync(bmp)));
    fs.rmSync(bmp);
  };
  // the newest title layout after `from`: name -> window pixel; polls until every name in `need` is in it
  async function layout(from, need = [], ms = 12000) {
    const t0 = Date.now();
    for (;;) {
      const l = logLines().slice(from).filter((x) => /frontend: layout screen 1 /.test(x)).pop();
      if (l) {
        const t = /target (\d+)x/.exec(l), k = winW / +t[1], out = {};
        for (const m of l.matchAll(/ ([a-z]+\d*) (-?\d+),(-?\d+)/g)) out[m[1]] = [Math.round(+m[2] * k), Math.round(+m[3] * k)];
        if (need.every((n) => out[n])) return out;
      }
      if (Date.now() - t0 > ms) return null;
      await sleep(250);
    }
  }
  // the newest layout that lacks `gone` (a piece that must have disappeared)
  async function layoutWithout(from, gone, ms = 8000) {
    const t0 = Date.now();
    for (;;) {
      const L = await layout(from, ['upd'], 3000);
      if (L && !L[gone]) return L;
      if (Date.now() - t0 > ms) return null;
      await sleep(400);
    }
  }
  const click = async (p) => { await B.request('wmove', { x: p[0], y: p[1] }); await sleep(500); await B.request('wclick', { x: p[0], y: p[1] }); };

  if (mode === 'off') {
    await sleep(4000);
    check(logHas(/update: Check for updates is off, no network is used/), 'the log says no network is used');
    check(!logHas(/update: request/), 'no request was made');
    check(!logHas(/update: newest/), 'no answer was read');
    const T = await layout(0, ['upd']);
    check(!!T && !T.updnow, 'the menu has an Updates button and no notice');
    await shot('title_off');
    throw new Done();
  }

  const T = await layout(0, ['upd', 'updnow', 'updlater']);
  check(logHas(/update: request .*latest\.json/), 'one request was made, for the feed');
  check(logHas(/update: newest 0\.9\.9, this build \S+, notice on/), 'the stub names 0.9.9: the notice is on');
  check(!!T, 'the start menu shows the notice (Update now, Later) and the Updates button');
  if (!T) throw new Done();
  check(logHas(/updates: \d+ releases, this build \S+, last opened on .*new dot (on|off)/), 'the release list loaded');
  await shot('notice');

  let m = mark();
  await click(T.upd);
  const opened = await waitLog(m, /updates: panel opened/, 20000);
  if (!opened) console.log('  log from the click:', logLines().slice(m - 1).filter((l) => /updates|frontend: native|options/.test(l)).slice(0, 8).join(' | '), 'mark', m, 'lines', mark());
  check(opened, 'the Updates button opens the panel and marks it seen');
  let P = await layout(m, ['updclose', 'updrow0', 'updrow1']);
  check(!!P, 'the panel lists the releases with a close button');
  await shot('panel');
  m = mark();
  await click(P.updrow0);
  await sleep(1500);
  await shot('panel_open');
  await click(P.updrow0);   // the same row closes
  await sleep(1000);
  m = mark();
  await B.request('key', { name: 'Escape' });
  const after = await layoutWithout(m, 'updclose');
  check(!!after, 'Esc closes the panel');
  await shot('closed');
  m = mark();
  await click(after.upd);
  P = await layout(m, ['updclose']);
  m = mark();
  await click(P.updclose);
  const after2 = await layoutWithout(m, 'updclose');
  check(!!after2, 'the X closes the panel');

  m = mark();
  await click(after2.updnow);
  check(await waitLog(m, /update: Downloaded and checked/, 30000), 'Update now downloads the zip and the checksum matches');
  await shot('checked');
  const upd = path.join(root, 'build', 'native', 'updates');
  check(fs.existsSync(path.join(upd, 'stage-0.9.9', 'app', 'golf.exe')), 'the release is unpacked in the updates folder');
  throw new Done();
} catch (e) {
  if (!(e instanceof Done)) { console.log('FAIL', e.stack || e); fails++; }
} finally {
  try { await instances.stop(inst.id); } catch {}
  fs.rmSync(stub, { recursive: true, force: true });
}
console.log(fails ? `FAIL: ${fails} check(s) failed` : 'ok: all checks passed');
process.exit(fails ? 1 : 0);

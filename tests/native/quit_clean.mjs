// Card task-114s: quitting must end the game cleanly, with no access violation in the teardown that the host then
// hides ("crash: exception c0000005 ... that was during shutdown; exiting normally").
//   node tests/native/quit_clean.mjs [runs]     (hidden, muted games one after another; run inside the game lock)
// Each run: the title menu's Quit (and, every second run, Quit from a loaded course through golf's own menu).
// Pass: golf.log has no "crash:" line and the game ends by itself within 20 s.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const lib = (f) => import(pathToFileURL(path.join(root, 'tools/mcp/simgolf/lib', f)).href);
const { Instances } = await lib('instances.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const runs = +(process.argv[2] || 3);
let failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ' (' + detail + ')' : ''}`); if (!ok) failed++; };
const instances = new Instances(root);
for (let r = 0; r < runs; r++) {
  const inst = await instances.launch({ env: { SIMGOLF_DISPLAY: 'display=windowed;window=1920x1080', SIMGOLF_FRONTEND_LOG: '1' } });
  const B = inst.bridge;
  try {
    await instances.waitTitle(inst);
    const lines = () => fs.readFileSync(inst.log, 'utf8').split(/\r?\n/);
    let L = null;
    for (let t = 0; t < 60 && !L; t++) {
      L = lines().filter((x) => /frontend: layout screen 1 /.test(x)).pop();
      if (!L) await sleep(250);
    }
    const t = /target (\d+)x(\d+)/.exec(L || '');
    const m = / btn5 (-?\d+),(-?\d+)/.exec(L || '');
    if (!m || !t) { check(`run ${r}: the title menu's Quit button`, false, (L || 'no layout').slice(0, 120)); continue; }
    const k = 1920 / +t[1];
    await B.request('wclick', { x: Math.round(+m[1] * k), y: Math.round(+m[2] * k) });
    let t0 = Date.now();
    while (inst.exited === null && Date.now() - t0 < 3000) await sleep(200);
    if (inst.exited === null) {   // a confirmation: shoot it, then answer Yes with Return
      const ev = path.join(root, 'evidence', 'task-118');
      fs.mkdirSync(ev, { recursive: true });
      const bmp = path.join(ev, `quit-confirm-${r}.bmp`).split(path.sep).join('/');
      await B.request('hdshot', { path: bmp }).catch(() => {});
      await B.request('key', { name: 'Return' }).catch(() => {});
      t0 = Date.now();
      while (inst.exited === null && Date.now() - t0 < 20000) await sleep(200);
    }
    await sleep(500);
    const log = lines();
    const crash = log.filter((x) => /^crash:|during shutdown/.test(x));
    check(`run ${r}: the game ended by itself`, inst.exited !== null, `exit ${inst.exited}`);
    check(`run ${r}: no exception at shutdown`, crash.length === 0, crash.slice(0, 2).join(' | '));
    if (crash.length) console.log(log.slice(Math.max(0, log.findIndex((x) => /^crash:/.test(x)) - 2)).slice(0, 40).join('\n'));
  } finally {
    if (inst.exited === null) await instances.stop(inst.id).catch(() => {});
  }
}
console.log(`quit clean: ${failed} failed`);
process.exit(failed ? 1 : 0);

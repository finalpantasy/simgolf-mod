// The ball's shadow (card task-89), hidden desktop, muted: with the HD art pack on, golf's own ball and shadow
// sprites (a dark pixelated blob on the ground, that the owner saw as a black dot following the ball) are not drawn
// as hi-res copies under the round ball, and the round ball's own shadow stays faint and soft.
//   node tests/native/ball_shadow.mjs
// 1. a live game with the art pack upscaled and the ball log on: golf.log has the line "art: golf's ball and
//    shadow sprite copies hidden" (an art entry of a ball or shadow sprite was marked hidden), and
// 2. the shadow's peak alpha in the ball log (S rows, 0-255) never goes over 40 percent (0.55 before the card).
// 3. ui.ball=original: the same run has no such line (the original ball and its shadow, as before).
// Exit 0 pass, 1 fail, 3 cannot run.
import fs from 'node:fs';
import path from 'node:path';
import { connect } from '../../tools/mcp/simgolf/lib/client.js';

const root = path.resolve(import.meta.dirname, '..', '..');
const savesrc = path.join(root, 'game', 'Saved Games', "Ocean's Edge 12 June 2001.sve");
const art = process.env.SIMGOLF_ART_DIR || 'F:/dev/simgolf/art_local/upscaled';
if (!fs.existsSync(savesrc) || !fs.existsSync(path.join(art, 'index.tsv'))) { console.log('cannot run: save or art pack missing'); process.exit(3); }
fs.mkdirSync(path.join(root, 'build', 'tmp'), { recursive: true });
fs.mkdirSync(path.join(root, 'build', 'logs'), { recursive: true });
const fwd = (p) => p.replaceAll('\\', '/');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const HD = `display=windowed;window=1920x1080;vsync=0;fps=60;art_dir=${art};art=upscaled`;
let failed = 0;
const ok = (cond, s) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${s}`); if (!cond) failed++; };

async function run(mods, label) {
  const log = path.join(root, 'build', 'logs', `ball-shadow-${label}.csv`);
  fs.rmSync(log, { force: true });
  let c;
  for (let i = 0; ; i++) {
    try { c = await connect(); break; } catch (e) { if (i >= 6) throw e; await sleep(1500); }
  }
  let golfLog = '', text = '';
  try {
    const g = (await c.call('launch', { mods, env: { SIMGOLF_DISPLAY: HD, SIMGOLF_BALL_LOG: fwd(log) } })).json;
    golfLog = g.log;
    await c.call('load_game', { instance: g.instance, name: savesrc }, { allowError: true });
    const t0 = Date.now();
    for (;;) {
      await sleep(1500);
      const n = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter((l) => l.startsWith('S,')).length : 0;
      if (n >= 300 || Date.now() - t0 > 150000) break;
    }
    if (fs.existsSync(golfLog)) text = fs.readFileSync(golfLog, 'utf8');
    await c.call('stop', { instance: 'all' });
  } finally { await c.close(); }
  const s = (fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '').split('\n').filter((l) => l.startsWith('S,')).map((l) => Number(l.split(',')[2]));
  return { s, hid: /art: golf's ball and shadow sprite copies hidden/.test(text) };
}

try {
  const r = await run('[ui]\n', 'round');
  ok(r.s.length >= 100, `${r.s.length} shadow draws in flights and rolls`);
  ok(r.hid, "the art pack's copies of golf's ball and shadow sprites are hidden under the round ball");
  const peak = Math.max(0, ...r.s);
  ok(peak <= 0.4 * 255, `the shadow stays faint: peak alpha ${(peak / 255).toFixed(2)} (limit 0.40)`);
  const o = await run('[ui]\nball=original\n', 'orig');
  ok(!o.hid && o.s.length === 0, 'ui.ball=original: golf\'s own ball and shadow, nothing hidden, no round shadow');
} catch (e) {
  console.log(`FAIL error: ${e.stack || e}`);
  failed++;
}
console.log(failed ? `FAIL (${failed})` : 'PASS');
process.exit(failed ? 1 : 0);

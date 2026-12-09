// Card task-114f: saves are written to <name>.sve.tmp, flushed to the disk and moved over the old save in one step
// ([fixes] safe_saves=1, default), so a crash or a power cut in the middle never leaves a broken save.
//   node tests/native/safe_saves.mjs      (one hidden, muted game per mode; run it inside the game lock)
// Checks, safe_saves=1: the save lands, no .tmp is left, golf.log says "written safely", the save loads back, and a
// save over an existing one keeps the name. safe_saves=0 (original): the save lands with no such line.
import fs from 'node:fs';
import path from 'node:path';
import { connect } from '../../tools/mcp/simgolf/lib/client.js';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const c = await connect();
let failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ' (' + detail + ')' : ''}`); if (!ok) failed++; };
const SAVE = 'F:/dev/simgolf/game/Saved Games/Showcase Resort.sve';
let safePath = null;
for (const safe of [1, 0]) {
  let g;
  try {
    g = (await c.call('launch', { mods: `[fixes]\nsafe_saves=${safe}\n`, env: { SIMGOLF_PRO_SETUP: 'original' } })).json.instance;
    await c.call('load_game', { instance: g, name: SAVE }, { allowError: true });
    await sleep(6000);
    const r1 = await c.call('save_game', { instance: g, name: 'Safe Save Test' }, { allowError: true });
    await sleep(2500);
    const r2 = await c.call('save_game', { instance: g, name: 'Safe Save Test' }, { allowError: true });   // over the first one
    await sleep(2500);
    const log = (await c.call('logs', { instance: g, lines: 2000 }, { allowError: true })).text;
    let dir = null;
    try { dir = JSON.parse(r2.text).saved; } catch { /* reported below */ }
    const lines = log.split('\n').filter((l) => /save: .*Safe Save Test/.test(l));
    console.log(`safe_saves=${safe}: save replies ${(r1.text || '').slice(0, 160).replace(/\s+/g, ' ')} | ${(r2.text || '').slice(0, 60).replace(/\s+/g, ' ')}`);
    console.log(`safe_saves=${safe}: log ${lines.length} line(s): ${lines.slice(-1)[0] || '-'}`);
    const savePath = dir || null;
    if (safe) {
      check('safe: golf.log reports both saves written safely', lines.filter((l) => /written safely/.test(l)).length >= 2);
      if (savePath) {
        check('safe: the save is there', fs.existsSync(savePath) && fs.statSync(savePath).size > 10000, savePath);
        check('safe: no .tmp left behind', !fs.existsSync(savePath + '.tmp'));
      } else check('safe: the save path is known', false, (r1.text || '').slice(0, 200));
      safePath = path.join(path.resolve(import.meta.dirname, '..', '..'), 'build', 'tmp', 'Safe Save Test.sve');
      fs.mkdirSync(path.dirname(safePath), { recursive: true });
      if (savePath && fs.existsSync(savePath)) fs.copyFileSync(savePath, safePath);
    } else {
      check('original: no safe-save line', lines.length === 0);
      if (savePath) check('original: the save is there', fs.existsSync(savePath), savePath);
    }
  } finally {
    if (g) await c.call('stop', { instance: g }, { allowError: true });
  }
}
if (safePath) {   // the safely written save loads in a fresh game
  let g;
  try {
    g = (await c.call('launch', { env: { SIMGOLF_PRO_SETUP: 'original' } })).json.instance;
    const back = await c.call('load_game', { instance: g, name: safePath }, { allowError: true });
    check('safe: the save loads back in a new game', /"loaded"/.test(back.text || ''), (back.text || '').slice(0, 120).replace(/\s+/g, ' '));
  } finally {
    if (g) await c.call('stop', { instance: g }, { allowError: true });
  }
}
console.log(`safe saves: ${failed} failed`);
process.exit(failed ? 1 : 0);

// The built-in mod cut_content in the live game (card task-45): the original
// Landmark strip (14 designs) and Bench strip (5) next to the mod's (16 and 6),
// then the oriental house, the dinosaur tarpit and the lovers' bench placed on
// a course. Hidden desktops, muted (the simgolf MCP server). Screenshots go to
// evidence/task-45-*-<rev>.png (not committed), the summary to
// evidence/task-45-cut-content-<rev>.txt. Exit 1 when a check fails.
//
//   node tests/mods/cut_content.mjs
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { connect } from '../../tools/mcp/simgolf/lib/client.js';

const root = path.resolve(import.meta.dirname, '..', '..');
const rev = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const ev = (n) => `evidence/task-45-${n}-${rev}.png`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lines = [];
const say = (s) => { console.log(s); lines.push(s); };
let failed = 0;
const check = (ok, s) => { say(`${ok ? 'ok  ' : 'FAIL'} ${s}`); if (!ok) failed++; };
// the original screens: no HD presentation, original HUD and text
const ini = (on) => `[mods]\nhd_presentation=0\ncamera_controls=0\nui_font=0\nui_hud=0\ncut_content=${on ? 1 : 0}\n`;

// Building records (16 bytes from 0x58bcb8): type at +0, tile x +2, y +4, kind (landmarks) at +8.
async function records(c, g) {
  const r = (await c.call('peek', { instance: g, addr: '0x58bcb8', type: 'bytes', len: 4096 })).json;
  const hex = r.hex ?? r.bytes ?? r.value;
  const b = Buffer.from(String(hex).replace(/[^0-9a-fA-F]/g, ''), 'hex');
  const out = [];
  for (let i = 0; i < 256; i++) {
    const o = i * 16;
    out.push({ i, type: b.readUInt16LE(o), x: b.readInt16LE(o + 2), y: b.readInt16LE(o + 4), kind: b.readInt32LE(o + 8) });
  }
  return out;
}

async function session(on, fn) {
  const c = await connect();
  try {
    const g = (await c.call('launch', { mods: ini(on) })).json.instance;
    await c.call('poke', { instance: g, addr: '0x822d9c', type: 'u32', value: 0x5eed });   // same course every run
    await c.call('new_game', { instance: g, mode: 'sandbox' });
    await sleep(2500);
    await c.call('click', { instance: g, x: 45, y: 470 });     // Course Terrain
    await sleep(800);
    await c.call('click', { instance: g, x: 237, y: 525 });    // to Amenities
    await sleep(1200);
    return await fn(c, g);
  } finally {
    try { await c.call('stop', { instance: 'all' }, { allowError: true }); } catch { /* gone */ }
    await c.close();
  }
}

say(`task-45 cut_content in game, ${new Date().toISOString()}, ${rev}`);

for (const on of [false, true]) {
  const tag = on ? 'on' : 'off';
  await session(on, async (c, g) => {
    await c.call('click', { instance: g, x: 591, y: 575 });    // Landmarks
    await sleep(1500);
    await c.call('screenshot', { instance: g, save_as: ev(`landmarks-${tag}`) });
    await c.call('click', { instance: g, x: 470, y: 575 });    // Benches
    await sleep(1500);
    await c.call('screenshot', { instance: g, save_as: ev(`benches-${tag}`) });
    const log = (await c.call('logs', { instance: g, grep: '^data: trays|^data: mod cut', lines: 10 })).text.trim();
    say(`cut_content ${tag}: ${ev(`landmarks-${tag}`)}, ${ev(`benches-${tag}`)}`);
    if (log) say(`  ${log.split('\n').join('\n  ')}`);
    if (!on) return;

    // the oriental house (kind 14) and the tarpit (kind 15) from the strip onto the course
    const before = await records(c, g);
    const placed = [];
    for (const [kind, ex, ey, at] of [[14, 729, 500, [300, 220]], [15, 752, 527, [470, 300]]]) {
      await c.call('click', { instance: g, x: 591, y: 575 });
      await sleep(1000);
      await c.call('move', { instance: g, x: ex, y: ey });
      await sleep(1200);
      await c.call('screenshot', { instance: g, save_as: ev(`strip-hover-${kind}`) });
      await c.call('click', { instance: g, x: ex, y: ey });
      await sleep(800);
      await c.call('move', { instance: g, x: at[0], y: at[1] });
      await sleep(800);
      await c.call('click', { instance: g, x: at[0], y: at[1] });
      await sleep(1500);
      placed.push(kind);
    }
    await c.call('screenshot', { instance: g, save_as: ev('placed-landmarks') });
    const after = await records(c, g);
    const lm = (r) => r.filter((x) => x.type === 4).map((x) => x.kind);
    for (const k of placed) {
      check(lm(after).filter((x) => x === k).length > lm(before).filter((x) => x === k).length, `landmark kind ${k} placed (records: before ${JSON.stringify(lm(before))}, after ${JSON.stringify(lm(after))})`);
    }
    // the lovers' bench (design 5): the sixth bench on the strip. A bench needs a path beside it.
    const benchCells = async () => {   // cells with the bench flag 0x200 (50 x 50 map, shorts at 0x53caf0)
      const r = (await c.call('peek', { instance: g, addr: '0x53caf0', type: 'bytes', len: 5000 })).json;
      const b = Buffer.from(String(r.hex ?? r.bytes ?? r.value).replace(/[^0-9a-fA-F]/g, ''), 'hex');
      const out = [];
      for (let k = 0; k < 2500; k++) if (b.readUInt16LE(k * 2) & 0x200) out.push(k);
      return out;
    };
    await c.call('click', { instance: g, x: 333, y: 526 });    // Pathway
    await sleep(800);
    await c.call('drag', { instance: g, x: 380, y: 340, x2: 470, y2: 395 });
    await sleep(1000);
    await c.call('click', { instance: g, x: 470, y: 575 });    // Benches
    await sleep(1200);
    await c.call('move', { instance: g, x: 551, y: 527 });     // the sixth design: hover, then click
    await sleep(1200);
    await c.call('click', { instance: g, x: 551, y: 527 });
    await sleep(800);
    const c0 = await benchCells();
    let cell = -1;
    for (let by = 300; by <= 420 && cell < 0; by += 6) {
      for (let bx = 340; bx <= 500 && cell < 0; bx += 12) {
        await c.call('move', { instance: g, x: bx, y: by });
        await sleep(120);
        await c.call('click', { instance: g, x: bx, y: by });
        await sleep(250);
        const fresh = (await benchCells()).filter((k) => !c0.includes(k));
        if (fresh.length) cell = fresh[0];
      }
    }
    await c.call('move', { instance: g, x: 600, y: 150 });
    await sleep(800);
    await c.call('screenshot', { instance: g, save_as: ev('placed-bench') });
    check(cell >= 0, `a bench placed from the sixth strip entry (cell ${cell})`);
    if (cell >= 0) {
      const v = (await c.call('peek', { instance: g, addr: 0x56988c + cell, type: 'u8' })).json.value;
      check(v === 5, `its design is 5, the lovers' bench (the original keeps design modulo 5, so 0); stored ${v}`);
    }
  });
}

const outFile = process.env.CUT_CONTENT_OUT ?? path.join(root, 'evidence', `task-45-cut-content-${rev}.txt`);
fs.writeFileSync(outFile, lines.join('\n') + '\n');
console.log(`wrote ${outFile}`);
process.exit(failed ? 1 : 0);

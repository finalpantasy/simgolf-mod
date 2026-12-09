// Card task-115: placement ghost vs footprint, tee line, practice line. One hidden muted game at a time (gamelock outside).
//   T115_TAG=before node tests/native/place_lines.mjs [phases: place,tee,practice]
import fs from 'node:fs';
import path from 'node:path';
import { connect } from '../../tools/mcp/simgolf/lib/client.js';
const root = path.resolve(import.meta.dirname, '..', '..');
const ev = path.join(root, 'evidence', 'task-115');
fs.mkdirSync(ev, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const c = await connect();
const tag = process.env.T115_TAG ? process.env.T115_TAG + '-' : '';
const phases = (process.argv[2] || 'place,tee,practice').split(',');
const tex = process.env.T115_TEX || '';   // '' hd, 'original'
let g;
const shot = (n) => c.call('screenshot', { instance: g, hd: true, save_as: path.join(ev, tag + n + '.png') }, { allowError: true });
const logs = async () => (await c.call('logs', { instance: g, lines: 2000 }, { allowError: true })).text;
const pk = async (a, t) => (await c.call('peek', { instance: g, addr: a, type: t })).json.value;
const po = (a, t, v) => c.call('poke', { instance: g, addr: a, type: t, value: v });
const wmove = (x, y) => c.call('window_move', { instance: g, x, y });
try {
  const mods = process.env.T115_INI ? process.env.T115_INI.split('|').join('\n') + '\n' : tex ? '[art]\ntextures=' + tex + '\n' : undefined;
  g = (await c.call('launch', { mods, game_dir: 'F:/dev/simgolf/build/native_run/game', env: { SIMGOLF_SEED: '12345', SIMGOLF_PRO_SETUP: 'original', SIMGOLF_DISPLAY: 'display=windowed;window=1920x1080' } })).json.instance;
  await c.call('load_game', { instance: g, name: process.env.SAVE || 'F:/dev/simgolf/game/Saved Games/Showcase Resort.sve' }, { allowError: true });
  await sleep(9000);
  await shot('0-loaded');
  if (phases.includes('place')) {
    const wclick = (x, y) => c.call('window_click', { instance: g, x, y });
    for (const tool of (process.env.T115_TOOLS || '7,8,9,12').split(',').map(Number)) {
      for (let k = 0; k < 4 && (await pk('0x4c2854', 'i32')) !== tool; k++) {
        await wclick(49 + 55 * (tool - 6), 980); await sleep(1200);
        if ((await pk('0x4c2854', 'i32')) === tool) break;
        await c.call('key', { instance: g, name: 'Escape' }, { allowError: true }); await sleep(600);
        await wclick(36, 1044); await sleep(800); await wclick(116, 1044); await sleep(1000);
      }
      console.log('tool armed', await pk('0x4c2854', 'i32'));
      for (const lvl of (process.env.T115_LVLS || '0,1,2').split(',').map(Number)) {
        for (const shape of (process.env.T115_SHAPES || '0,1').split(',').map(Number)) {
          await po('0x5a34f0', 'i32', shape);
          await wmove(900, 520); await sleep(400); await wmove(960, 540); await sleep(700);
          console.log('tool', tool, 'lvl', await pk('0x' + (0x5a8c38 + tool * 4).toString(16), 'i32'), 'req', lvl, 'shape', shape, 'size', await pk('0x' + (0x4c26c0 + tool * 0x14).toString(16), 'i8'));
          await shot(`place${tex ? '-' + tex : ''}-t${tool}-l${lvl}-s${shape}`);
        }
      }
    }
    await po('0x4c2854', 'i32', -1);
  }
  if (phases.includes('big')) {
    // Big lots: golf keeps the highest built level per kind (0x5a8c38) from the building records, so the records'
    // level byte (+8) is set first; then the lot is armed through the tray, hovered, and shot with and without the
    // tool armed (the difference is the ghost). The footprint's tile centres come from golf's tile-to-screen cache.
    const wclick = (x, y) => c.call('window_click', { instance: g, x, y });
    const recs = (await c.call('peek', { instance: g, addr: '0x58bcb8', type: 'u8', count: 16 * 256 })).json.value;
    // T115_ZOOM: clicks on the camera pill's zoom button first (positive: zoom in at 1790,1046; negative: out at 1822,1046)
    const zs = +(process.env.T115_ZOOM || 0);
    for (let i = 0; i < Math.abs(zs); i++) { await wmove(900, 500); await c.call('key', { instance: g, name: zs > 0 ? 'z' : 'x' }, { allowError: true }); await sleep(1500); }
    console.log('zoom now', await pk('0x4c2844', 'f32'), await pk('0x4c2844', 'i32'));
    const meta = [];
    for (const tool of (process.env.T115_TOOLS || '8,9,13').split(',').map(Number)) {
      for (const lvl of (process.env.T115_LVLS || '0,1').split(',').map(Number)) {
        for (let i = 0; i < 256; i++) if ((recs[i * 16] | (recs[i * 16 + 1] << 8)) === tool) await po('0x' + (0x58bcb8 + i * 16 + 8).toString(16), 'u8', lvl);
        await sleep(800);
        const name0 = `big${tex ? '-' + tex : ''}-t${tool}-l${lvl}`;
        await po('0x4c2854', 'i32', -1); await c.call('key', { instance: g, name: 'Escape' }, { allowError: true }); await sleep(900);
        await shot(name0 + '-plain');
        for (let k = 0; k < 5 && (await pk('0x4c2854', 'i32')) !== tool; k++) {
          await wclick(49 + 55 * (tool - 6), 980); await sleep(1200);
          if ((await pk('0x4c2854', 'i32')) === tool) break;
          await c.call('key', { instance: g, name: 'Escape' }, { allowError: true }); await sleep(600);
          await wclick(36, 1044); await sleep(800); await wclick(116, 1044); await sleep(1000);
        }
        const armed = await pk('0x4c2854', 'i32');
        const size = (await pk('0x' + (0x4c26c0 + tool * 0x14).toString(16), 'i8')) + (await pk('0x' + (0x5a8c38 + tool * 4).toString(16), 'i32'));
        for (const pos of (process.env.T115_POS || '960:540').split(';')) {
          const [px, py] = pos.split(':').map(Number);
          await wmove(px - 40, py - 20); await sleep(400); await wmove(px, py); await sleep(900);
          const tx = await pk('0x543d08', 'i32'), ty = await pk('0x543d0c', 'i32');
          const corners = [];
          for (const [a, b] of [[0, 0], [size - 1, 0], [0, size - 1], [size - 1, size - 1]]) {
            const t = (await c.call('tile_to_screen', { instance: g, tx: tx + a, ty: ty + b }, { allowError: true })).json;
            corners.push(t && t.screen ? t.screen : null);
          }
          const name = `${name0}-p${px}x${py}`;
          await shot(name + '-ghost');
          meta.push({ name, plain: name0 + '-plain', tool, lvl, armed, pos: [px, py], tile: [tx, ty], size, corners });
          console.log('big:', JSON.stringify(meta.at(-1)));
        }
        await po('0x4c2854', 'i32', -1); await c.call('key', { instance: g, name: 'Escape' }, { allowError: true }); await sleep(500);
      }
    }
    console.log((await logs()).split('\n').filter((l) => /^art:|hd: game canvas/.test(l)).slice(-3).join('\n'));
    fs.writeFileSync(path.join(ev, tag + 'big' + (tex ? '-' + tex : '') + '.json'), JSON.stringify(meta, null, 1));
  }
  if (phases.includes('click')) {
    // arm the Snack Bar through the tray, hover, read the tile the preview uses, click, read the building golf records
    const wclick = (x, y) => c.call('window_click', { instance: g, x, y });
    const blds = async () => {
      const v = (await c.call('peek', { instance: g, addr: '0x58bcb8', type: 'u8', count: 16 * 256 })).json.value, out = [];
      for (let i = 0; i < 256; i++) { const o = i * 16, ty = v[o] | (v[o + 1] << 8); if (ty && ty !== 0xffff) out.push({ i, ty, r: v[o + 2] | (v[o + 3] << 8), c: v[o + 4] | (v[o + 5] << 8) }); }
      return out;
    };
    const CT = +(process.env.T115_CLICK_TOOL || 7);
    for (let k = 0; k < 4 && (await pk('0x4c2854', 'i32')) !== CT; k++) {
      await wclick(49 + 55 * (CT - 6), 980); await sleep(1200);
      if ((await pk('0x4c2854', 'i32')) === CT) break;
      await c.call('key', { instance: g, name: 'Escape' }, { allowError: true }); await sleep(600);
      await wclick(36, 1044); await sleep(800); await wclick(116, 1044); await sleep(1000);
    }
    const before = (await blds()).length;
    await wmove(900, 520); await sleep(500); await wmove(960, 540); await sleep(900);
    const tr = await pk('0x543d08', 'i32'), tc = await pk('0x543d0c', 'i32');
    await shot('click-hover');
    await wclick(960, 540); await sleep(1500);
    const after = await blds();
    const added = after.slice(before);
    console.log('click: hover tile', tr, tc, 'buildings', before, '->', after.length, 'new', JSON.stringify(added));
    console.log('click: placed at hover tile', added.length === 1 && added[0].r === tr && added[0].c === tc ? 'PASS' : 'FAIL');
    await shot('click-placed');
    await sleep(12000);
    await shot('click-placed-later');
  }
  console.log((await logs()).split('\n').filter((l) => /error|abort|fault/i.test(l)).slice(-3).join('\n'));
} finally {
  await c.call('stop', { instance: g }, { allowError: true });
}
process.exit(0);

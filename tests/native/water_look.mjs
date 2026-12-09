// Realistic water look test (task-78): stills and clips of the showcase course's water in each
// look, hidden desktop, muted. Each look runs in its own game:
//   calm, lively, painted, classic  display.water=hd with that water.look, HD art
//   (the owner 2026-10-12: one look, real physics-based water; the painterly variant is gone)
//   original   display.water=original, HD art (golf's own water and ripples)
// Stills are the presenter's picture (hdshot) at the render size; clips are recorded by the
// water pass itself (water.clip, ffmpeg) on a fixed clock (30 fps) with the game running.
//
//   node tests/native/water_look.mjs --out DIR [--looks realistic,painterly,original]
//        [--render 3840x2160] [--views x,y;x,y] [--clip 1920x1080] [--clip-frames 300] [--zooms 4]
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { connect } from '../../tools/mcp/simgolf/lib/client.js';
import { BridgeClient } from '../../tools/mcp/simgolf/lib/bridge.js';

const root = path.resolve(import.meta.dirname, '..', '..');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const out = path.resolve(arg('out', path.join(root, 'build', 'shots', 'water')));
const looks = arg('looks', 'calm,original').split(',');   // calm, lively, painted, classic (water.look) or original
const render = arg('render', '3840x2160');
const clipSize = arg('clip', '');
const clipFrames = Number(arg('clip-frames', '300'));
const views = arg('views', '').split(';').filter(Boolean).map((v) => v.split(',').map(Number));
const save = path.join(root, 'game', 'Saved Games', arg('save', 'Showcase Resort.sve'));
const fwd = (p) => p.replaceAll('\\', '/');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(out, { recursive: true });

const toPng = (bmp, png) => execFileSync('python', ['-c', 'import sys\nfrom PIL import Image\nImage.open(sys.argv[1]).convert("RGB").save(sys.argv[2])', bmp, png]);

async function run(look, size, wantClip) {
  const c = await connect();
  const water = look === 'original' ? 'original' : 'hd';
  const display = `display=windowed;window=1920x1080;vsync=0;fps=60;render=${size}`;
  const env = { SIMGOLF_DISPLAY: display, SIMGOLF_ART_DEFAULT: 'upscaled', SIMGOLF_WATER: water, SIMGOLF_WATER_LOOK: look === 'original' ? '' : look,
                SIMGOLF_WATER_DUMP: fwd(path.join(out, 'watermap.txt')) };
  const g = (await c.call('launch', { env })).json;
  const bridge = await new BridgeClient(g.port).connect();
  try {
    await c.call('load_game', { instance: g.instance, name: save }, { allowError: true });
    await sleep(4000);
    await bridge.request('pause');
    const list = views.length ? views : [[-1, -1]];
    for (let i = 0; i < list.length; i++) {
      const [tx, ty] = list[i];
      if (tx >= 0) {
        await c.call('set_state', { instance: g.instance, name: 'camera_tile_x', value: tx });
        await c.call('set_state', { instance: g.instance, name: 'camera_tile_y', value: ty });
        await bridge.request('resume');
        await sleep(1500);
        await bridge.request('pause');
      }
      await sleep(2500);   // ripples and the sim settle
      const tag = `${look}-v${i + 1}-${size}`;
      if (!wantClip) {
        const bmp = path.join(out, `${tag}.bmp`);
        await bridge.request('hdshot', { path: fwd(bmp) }, 30000);
        toPng(bmp, path.join(out, `${tag}.png`));
        fs.rmSync(bmp, { force: true });
        console.log('still', tag);
      } else if (look !== 'original') {
        const mp4 = path.join(out, `${tag}.mp4`);
        await bridge.request('resume');   // golf reads the settings on its own frames; the clip's clock is fixed either way
        await bridge.request('mods_set', { key: 'water.clip_frames', value: String(clipFrames), persist: 0 });
        await bridge.request('mods_set', { key: 'water.clip', value: fwd(mp4), persist: 0 });
        const t0 = Date.now();
        while (Date.now() - t0 < 300000) {
          await sleep(2000);
          const l = (await c.call('logs', { instance: g.instance, lines: 2000, grep: 'water: record' }, { allowError: true })).text || '';
          if (l.includes(`recorded ${clipFrames} frames to ${fwd(mp4)}`)) break;   // this clip's line, not the one before
        }
        await sleep(1500);
        console.log('clip', tag, fs.existsSync(mp4) ? fs.statSync(mp4).size : 0);
      } else {
        // golf's own water moves at the game rate: record it with the game running
        await bridge.request('resume');
        const frames = [];
        for (let k = 0; k < 120; k++) {
          const bmp = path.join(out, `${tag}-${String(k).padStart(3, '0')}.bmp`);
          await bridge.request('hdshot', { path: fwd(bmp) }, 30000);
          frames.push(bmp);
          await sleep(100);
        }
        await bridge.request('pause');
        execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '6', '-i', path.join(out, `${tag}-%03d.bmp`),
          '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', path.join(out, `${tag}.mp4`)]);
        for (const f of frames) fs.rmSync(f, { force: true });
        console.log('clip', tag, '(game rate frames)');
      }
    }
    const l = (await c.call('logs', { instance: g.instance, lines: 2000, grep: 'water:|hd: terrain layer|hd: [0-9.]+ fps' }, { allowError: true })).text || '';
    fs.writeFileSync(path.join(out, `${look}-${size}${wantClip ? '-clip' : ''}-log.txt`), l + '\n');
  } finally {
    await c.call('stop', { instance: g.instance }, { allowError: true });
    await c.close?.();
  }
}

for (const look of looks) {
  await run(look, render, false);
  if (clipSize) await run(look, clipSize, true);
}
console.log('done', out);

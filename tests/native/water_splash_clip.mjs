// Realistic water (task-78): a clip of splashes (water.splash) spreading as rings through the
// ripple simulation and bouncing off the shore, recorded by the water pass (water.clip).
// Hidden desktop, muted.
//
//   node tests/native/water_splash_clip.mjs --out FILE.mp4 [--size 1920x1080] [--cam 20,4]
//        [--splashes "18.5,3.5;20.2,2.6;17.3,2.4"] [--frames 300] [--save "Water Lab.sve"]
//        [--look calm|lively|painted|classic|original] [--still 3840x2160]   (--still: a 4K still first)
//        [--nohud]   (hide the Frosted Mint HUD and close golf's build panel first; 1080p window)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { connect } from '../../tools/mcp/simgolf/lib/client.js';
import { BridgeClient } from '../../tools/mcp/simgolf/lib/bridge.js';

const root = path.resolve(import.meta.dirname, '..', '..');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const out = path.resolve(arg('out', path.join(root, 'build', 'shots', 'water-splash.mp4')));
const size = arg('size', '1920x1080');
const [cx, cy] = arg('cam', '20,4').split(',').map(Number);
const splashes = arg('splashes', '18.5,3.5;20.2,2.6;17.3,2.4').split(';').filter(Boolean);
const frames = Number(arg('frames', '300'));
const saveName = arg('save', 'Showcase Resort.sve');
const look = arg('look', 'calm');
const still = arg('still', '');
const balls = arg('balls', '').split(';').filter(Boolean);   // x,y map tiles: ball splashes (water.ball_splash)
const nohud = process.argv.includes('--nohud');   // press the HUD hide key (u) after the load
const fwd = (p) => p.replaceAll('\\', '/');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(path.dirname(out), { recursive: true });

const c = await connect();
const g = (await c.call('launch', { env: { SIMGOLF_DISPLAY: `display=windowed;window=1920x1080;vsync=0;fps=60;render=${size}`,
  SIMGOLF_ART_DEFAULT: 'upscaled', SIMGOLF_WATER: look === 'original' ? 'original' : 'hd', SIMGOLF_WATER_LOOK: look === 'original' ? '' : look } })).json;
const i = g.instance;
const bridge = await new BridgeClient(g.port).connect();
try {
  await c.call('load_game', { instance: i, name: path.join(root, 'game', 'Saved Games', saveName) }, { allowError: true });
  await c.call('set_state', { instance: i, name: 'camera_tile_x', value: cx });
  await c.call('set_state', { instance: i, name: 'camera_tile_y', value: cy });
  await sleep(5000);
  if (nohud) {
    await bridge.request('key', { name: 'u' });   // the Frosted Mint HUD
    await bridge.request('click', { x: 64, y: 890, button: 'left' });   // golf's build panel (open in the save) closes: its round button, at 1080p
    await sleep(2000);
  }
  if (still) {   // the presenter's picture at the clip's size (the render size is fixed per run)
    const bmp = out.replace(/\.mp4$/, '.bmp');
    await bridge.request('hdshot', { path: fwd(bmp) }, 30000);
    console.log('still', bmp);
  }
  if (look === 'original') {
    // golf's own water has no water pass to record from: frame grabs in real time, played back at the rate they were taken
    const dir = out.replace(/\.mp4$/, '-frames');
    fs.mkdirSync(dir, { recursive: true });
    await bridge.request('resume');
    const t0 = Date.now();
    let n = 0;
    for (let k = 0; Date.now() - t0 < frames / 30 * 1000; k++, n++) {   // for frames/30 seconds
      await bridge.request('hdshot', { path: fwd(path.join(dir, `f${String(k).padStart(4, '0')}.bmp`)) }, 30000);
      await sleep(20);
    }
    const rate = n / ((Date.now() - t0) / 1000);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', rate.toFixed(2), '-i', path.join(dir, 'f%04d.bmp'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '16', out]);
    fs.rmSync(dir, { recursive: true, force: true });
    console.log('clip', out, fs.statSync(out).size, `(${n} grabs at ${rate.toFixed(1)}/s)`);
  } else {
    await bridge.request('mods_set', { key: 'water.clip_frames', value: String(frames), persist: 0 });
    await bridge.request('mods_set', { key: 'water.clip', value: fwd(out), persist: 0 });
    await sleep(1500);
    for (const s of splashes) {
      await bridge.request('mods_set', { key: 'water.splash', value: s, persist: 0 });
      await sleep(2500);
    }
    for (const s of balls) {
      await bridge.request('mods_set', { key: 'water.ball_splash', value: s, persist: 0 });
      await sleep(2500);
    }
    for (let t = 0; t < 120; t++) {
      const l = (await c.call('logs', { instance: i, lines: 2000, grep: 'water: record' })).text || '';
      if (l.includes(`recorded ${frames} frames to ${fwd(out)}`)) break;
      await sleep(2000);
    }
    await sleep(1500);
    console.log('clip', out, fs.existsSync(out) ? fs.statSync(out).size : 0);
  }
} finally {
  await c.call('stop', { instance: i }, { allowError: true });
  await c.close();
}

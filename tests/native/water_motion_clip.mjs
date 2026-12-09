// Realistic water (task-78c): a real-time clip of one save's water, hidden and muted. Both the new water
// and golf's original water are recorded by the presenter at the render size while the game runs; the
// clip is then stretched to the wall-clock time it took (so a slow machine does not change the speed).
//   node tests/native/water_motion_clip.mjs --save "Showcase Resort.sve" --mode new|original --out FILE.mp4
//        [--size 3840x2160] [--secs 10] [--view tx,ty]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { connect } from '../../tools/mcp/simgolf/lib/client.js';
import { BridgeClient } from '../../tools/mcp/simgolf/lib/bridge.js';

const root = path.resolve(import.meta.dirname, '..', '..');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const save = path.join(root, 'game', 'Saved Games', arg('save', 'Showcase Resort.sve'));
const mode = arg('mode', 'new');
const out = path.resolve(arg('out', 'water_clip.mp4'));
const size = arg('size', '3840x2160');
const secs = Number(arg('secs', '10'));
const view = arg('view', '').split(',').filter(Boolean).map(Number);
const fwd = (p) => p.replaceAll('\\', '/');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const frames = Math.round(secs * 30);
const raw = out.replace(/\.mp4$/, '.raw.mp4');

const c = await connect();
const g = (await c.call('launch', { env: { SIMGOLF_DISPLAY: `display=windowed;window=1920x1080;vsync=0;fps=60;render=${size}`,
  SIMGOLF_ART_DEFAULT: 'upscaled', SIMGOLF_WATER: mode === 'original' ? 'original' : 'hd' } })).json;
const bridge = await new BridgeClient(g.port).connect();
try {
  await c.call('load_game', { instance: g.instance, name: save }, { allowError: true });
  await sleep(5000);
  if (view.length === 2) {
    await c.call('set_state', { instance: g.instance, name: 'camera_tile_x', value: view[0] });
    await c.call('set_state', { instance: g.instance, name: 'camera_tile_y', value: view[1] });
    await sleep(1500);
  }
  await bridge.request('resume');
  await bridge.request('mods_set', { key: 'water.clip_frames', value: String(frames), persist: 0 });
  await bridge.request('mods_set', { key: 'water.clip', value: fwd(raw), persist: 0 });
  let ms = 0;
  const t0 = Date.now();
  while (Date.now() - t0 < 600000) {
    await sleep(2000);
    // the newest instance log (g.instance is not the folder name: that is <pid>-<instance>)
    const idir = path.join(root, 'build', 'instances');
    const logs = fs.readdirSync(idir).map((d) => path.join(idir, d, 'golf.log')).filter((f) => fs.existsSync(f))
      .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
    const l = logs.length ? fs.readFileSync(logs[0], 'latin1') : '';
    const m = l.split(/\r?\n/).filter((x) => x.includes('water: recorded') && x.includes(path.basename(raw)));
    if (m.length) { ms = Number(m[m.length - 1].match(/in (\d+) ms/)[1]); break; }
  }
  if (!ms) throw new Error('the clip was not recorded');
  // the game ran for ms of wall time while the recorder wrote `frames` frames: for the original water that is
  // the speed of the picture; the new water's clock is fixed at 30 fps already (its factor is 1)
  const k = mode === 'original' ? (ms / 1000) * 30 / frames : 1;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', raw, '-vf', `setpts=PTS*${k.toFixed(4)}`, '-r', '30', '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', out]);
  fs.rmSync(raw, { force: true });
  console.log(`clip ${out} (${mode}, ${frames} frames, ${ms} ms wall, retime x${k.toFixed(3)})`);
} finally {
  await c.call('stop', { instance: g.instance }, { allowError: true });
  await c.close?.();
}

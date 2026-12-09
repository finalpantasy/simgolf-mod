// Evidence for the round HD golf ball (task-41): crops around the moving ball at the real
// presenter rate (SIMGOLF_BALL_CAPTURE) for GIFs of a drive and a putt, plus 1080p and 4K
// stills with the ball in flight and at rest. Hidden desktop, muted.
//
//   node tests/native/ball_evidence.mjs [seconds] [save name]
//   python tools/ball_gif.py build/shots/ballgif --pick drive --out evidence/task-41-drive.gif
import { connect } from '../../tools/mcp/simgolf/lib/client.js';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..', '..');
const secs = Number(process.argv[2] || 120);
const saveName = process.argv[3] || "Ocean's Edge 12 June 2001.sve";
const save = path.join(root, 'game', 'Saved Games', saveName);
const dir = path.join(root, 'build', 'shots', 'ballgif');
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
const c = await connect();
const g = (await c.call('launch', {
  env: {
    SIMGOLF_DISPLAY: process.env.BALL_DISPLAY || 'display=windowed;window=1920x1080;vsync=0;fps=120',
    SIMGOLF_BALL_CAPTURE: `dir=${dir.replaceAll('\\', '/')};w=640;h=360;every=4;max=900`,
  },
})).json;
await c.call('load_game', { instance: g.instance, name: save }, { allowError: true });
const t0 = Date.now();
while (Date.now() - t0 < secs * 1000) await new Promise((r) => setTimeout(r, 1000));
await c.call('stop', { instance: 'all' });
await c.close();
console.log(fs.readFileSync(path.join(dir, 'frames.csv'), 'utf8').split('\n').length - 2, 'frames in', dir);

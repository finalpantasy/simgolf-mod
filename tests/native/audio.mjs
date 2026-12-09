// tests/native/audio.mjs (card task-114): proves the sound layer WITHOUT playing anything. The game runs hidden and
// muted (SDL dummy driver, SIMGOLF_MUTE=1); the proof is golf.log: which sounds registered, which failed to
// resolve or decode, every play call (SIMGOLF_SOUND_LOG=1), the mixer totals and a WAV dump of the mix
// (SIMGOLF_MIXWAV, written to build/logs, never played).
//
//   node tests/native/audio.mjs <label> <audio_paths 0|1> <frames> [save]
//
// Prints "ok" / "FAIL" lines and a final "RESULT {json}". Exit 0 pass, 1 fail, 3 cannot run.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const lib = (f) => import(pathToFileURL(path.join(root, 'tools/mcp/simgolf/lib', f)).href);
const { Instances } = await lib('instances.js');
const { Symbols } = await lib('symbols.js');
const { UI } = await lib('ui.js');

const [label, pathsFix, framesArg, saveArg] = process.argv.slice(2);
const FRAMES = Number(framesArg || 6000);
const save = saveArg || path.join(root, 'game', 'Saved Games', 'Showcase Resort.sve');
if (!fs.existsSync(save)) { console.log(`cannot run: ${save} missing`); process.exit(3); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}: ${what}`); if (!ok) fails++; };
fs.mkdirSync(path.join(root, 'build', 'logs'), { recursive: true });
const wav = path.join(root, 'build', 'logs', `audio-${label}.wav`).replaceAll(String.fromCharCode(92), '/');
fs.rmSync(wav, { force: true });

const mods = `[ui]\nfrontend=original\nhud=original\n[fixes]\naudio_paths=${pathsFix}\n`;
const instances = new Instances(root);
const inst = await instances.launch({ mods, env: { SIMGOLF_MUTE: '1', SIMGOLF_SOUND_LOG: '1', SIMGOLF_MIXWAV: wav } });
const B = inst.bridge;
const out = { label, audio_paths: Number(pathsFix), frames: FRAMES };
try {
  await instances.waitTitle(inst);
  const symbols = new Symbols(path.join(root, 'data', 'symbols.json'));
  const ui = new UI(inst, symbols);
  await ui.load(save);
  await sleep(2000);
  await B.request('speed', { turbo: true });
  for (let left = FRAMES; left > 0; left -= 500) await B.request('step', { frames: Math.min(500, left) });
  await B.request('speed', { turbo: false });
  await sleep(1500);

  const log = fs.readFileSync(inst.log, 'utf8').split(/\r?\n/);
  const notFound = log.filter((l) => /^sound: #\d+ .* not found/.test(l));
  const cannotDecode = log.filter((l) => /cannot decode/.test(l));
  const plays = log.filter((l) => /^snd: \d+ #\d+ vol/.test(l)).map((l) => {
    const m = /^snd: (\d+) #(\d+) vol (-?\d+) pan (-?\d+) cents (-?\d+) delay (-?\d+) (started|ignored)/.exec(l);
    return { t: +m[1], i: +m[2], vol: +m[3], state: m[7] };
  });
  const decodes = log.filter((l) => /decoded on the game thread/.test(l)).map((l) => +/in (\d+) ms/.exec(l)[1]);
  const mixLines = log.filter((l) => /^sound: mixed/.test(l));
  const lastMix = mixLines[mixLines.length - 1] || '';
  const dev = log.find((l) => /^sound: device open/.test(l)) || '';

  out.not_found = notFound.map((l) => /#(\d+)/.exec(l)[1]);
  out.cannot_decode = cannotDecode.length;
  out.plays = plays.length;
  out.started = plays.filter((p) => p.state === 'started').length;
  out.ignored = plays.filter((p) => p.state === 'ignored').length;
  out.max_decode_ms = decodes.length ? Math.max(...decodes) : 0;
  out.last_mix = lastMix;
  // plays per index within any one second of wall clock
  const byIdx = new Map();
  for (const p of plays) { if (!byIdx.has(p.i)) byIdx.set(p.i, []); byIdx.get(p.i).push(p.t); }
  let worst = { i: -1, n: 0 };
  for (const [i, ts] of byIdx) for (let a = 0, b = 0; b < ts.length; b++) { while (ts[b] - ts[a] > 1000) a++; if (b - a + 1 > worst.n) worst = { i, n: b - a + 1 }; }
  out.most_plays_of_one_sound_in_1s = worst;
  out.distinct_sounds = byIdx.size;

  check(/dummy driver/.test(dev), `device is the SDL dummy driver (nothing reaches the speakers): ${dev}`);
  check(out.cannot_decode === 0, `no registered sound fails to decode (${out.cannot_decode})`);
  const expectMissing = Number(pathsFix) ? 5 : 9;
  check(notFound.length === expectMissing, `${notFound.length} sounds not found in the game folder, expected ${expectMissing} (${out.not_found.join(',')})`);
  check(plays.length > 0, `the game asked for ${plays.length} sounds in ${FRAMES} frames, ${out.distinct_sounds} different ones`);
  check(/[1-9][0-9.]* s of it not silent/.test(lastMix) || /, [1-9]/.test(lastMix), `the mixer produced sound (not silent): ${lastMix}`);
  console.log('RESULT ' + JSON.stringify(out));
} catch (e) {
  console.log(`ERROR ${label}: ${e.stack || e}`);
  console.log(instances.tail(inst, 25));
  fails++;
} finally {
  await instances.stopAll();
}
process.exit(fails ? 1 : 0);

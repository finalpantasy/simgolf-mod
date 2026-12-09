// Focused hidden, muted real-game review. Uses a disposable game mirror.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { Instances } from '../../tools/mcp/simgolf/lib/instances.js';
import { UI } from '../../tools/mcp/simgolf/lib/ui.js';
import { Symbols } from '../../tools/mcp/simgolf/lib/symbols.js';
const root = process.cwd();
const out = path.join(root, 'build/environment-evidence');
fs.mkdirSync(out, { recursive: true });
const games = new Instances(root);
let game;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const checks = [];
try {
  game = await games.launch({
    gameDir: path.join(root, 'build/runtime-game'),
    mods: '[environment]\nenabled=0\n[art]\nlook=original\ntrees=upscaled\nbuildings=upscaled\npeople=upscaled\n[display]\nvsync=0\nfps=60\n',
    env: { SIMGOLF_FRONTEND:'original', SIMGOLF_SEED:'2', SIMGOLF_ART_DEFAULT:'upscaled', SIMGOLF_ART_DIR:'F:/dev/simgolf/art_local/upscaled', SIMGOLF_DISPLAY:`render=1920x1080;canvas=auto;window=1280x720;vsync=0;fps=60;fpslog=${path.join(out,'frame-times.csv').replaceAll('\\','/')}` },
  });
  const b = game.bridge;
  await games.waitTitle(game);
  await games.screenshot(game, path.join(out, 'title.png'), 2, true);
  checks.push('Reached original title with effects disabled');
  const symbols = new Symbols(path.join(root, 'data/symbols.json'));
  const ui = new UI(game, symbols);
  await ui.newGame('sandbox');
  await wait(4000); // Let the existing art loader and bounded shadow cache warm.
  await b.request('move', {x: 600, y: 400});
  await wait(1000);
  // Use actual player input to pause the original simulation.
  await games.screenshot(game, path.join(out, 'before-pause.png'), 2, true);
  // Native controls use window pixels in normal widescreen mode.
  await b.request('wclick', {x: 1250, y: 23});
  await wait(600);
  const flags = await b.request('peek', {addr: 0x59e7b8, type: 'u32'});
  assert.ok(flags.value & 4, 'Real pause button must pause the game');
  fs.writeFileSync(path.join(out, 'pause-state.json'), JSON.stringify(flags, null, 2));
  await games.screenshot(game, path.join(out, 'original.png'), 2, true);
  for (const [name, settings] of [
    ['day', {enabled:'1', hour:'12', weather:'clear'}],
    ['shadow-morning', {hour:'9', cloud_strength:'0', lighting:'0', cast_shadows:'1'}],
    ['shadow-afternoon', {hour:'15'}],
    ['shadow-original', {cast_shadows:'0'}],
    ['terrain-lighting', {lighting:'1', cast_shadows:'1'}],
    ['cloudy', {weather:'cloudy'}],
    ['rain', {weather:'rain'}],
    ['evening', {hour:'17', weather:'clear'}],
    ['night', {hour:'0', weather:'clear'}],
    ['cycle', {hour:'16', day_night:'1', cycle_minutes:'1', weather:'rain'}],
    ['restored', {enabled:'0'}],
  ]) {
    for (const [key, value] of Object.entries(settings)) await b.request('mods_set', {key:`environment.${key}`, value});
    await wait(1000);
    await games.screenshot(game, path.join(out, `${name}.png`), 2, true);
    checks.push(`Live preset ${name}: captured`);
  }
  // Actual camera turns, keeping the same sun while camera axes rotate.
  for (const [key,value] of Object.entries({enabled:'1',hour:'9',day_night:'0',weather:'clear',lighting:'1',cast_shadows:'1'}))
    await b.request('mods_set',{key:`environment.${key}`,value});
  const rotations = new Set();
  for (let turn=0; turn<4; turn++) {
    await b.request('key',{name:'PageUp'});
    await wait(700);
    const rotation = await b.request('peek',{addr:0x5685f4,type:'u32'});
    rotations.add(rotation.value);
    await games.screenshot(game,path.join(out,`rotation-${turn}.png`),2,true);
  }
  assert.equal(rotations.size,4,'Actual rotation input must visit all four views');
  checks.push('All four actual camera rotations with fixed sun captured');
  for (const [name,n] of [['zoom-in',1],['zoom-out',-1]]) {
    await b.request('wwheel',{x:640,y:360,n});
    await wait(350);
    await games.screenshot(game,path.join(out,`${name}.png`),2,true);
  }
  checks.push('Both zoom directions with fixed sun captured');
  // Turn rain on and unpause by the play button before camera input.
  for (const [key,value] of Object.entries({enabled:'1',day_night:'0',hour:'14',weather:'rain'}))
    await b.request('mods_set',{key:`environment.${key}`,value});
  await b.request('wclick', {x: 1220, y: 23});
  await wait(400);
  const resumed = await b.request('peek', {addr: 0x59e7b8, type: 'u32'});
  assert.equal(resumed.value & 4, 0, 'Real play button must resume the game');
  const cameraBefore = await symbols.read(b, 'camera_tile_x');
  await b.request('keydown', {name:'d'});
  await wait(800);
  await b.request('keyup', {name:'d'});
  const cameraAfter = await symbols.read(b, 'camera_tile_x');
  assert.notEqual(cameraBefore, cameraAfter, 'Real pan input must move the camera');
  await b.request('wwheel', {n:1,x:800,y:400});
  await wait(800);
  await games.screenshot(game, path.join(out,'rain-camera.png'),2,true);
  checks.push('Real pan and wheel input with rain: captured');
  const tick = await symbols.read(b,'tick');
  assert.ok(tick > 0);
  const stop = await games.stop(game.id);
  assert.equal(stop.exit,0);
  checks.push('Owned hidden game exited cleanly, code 0');
  fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify({checks,flags,resumed,cameraBefore,cameraAfter,stop,limitations:'Captures require image inspection. Sprite shadows use existing HD pack. Terrain light is smoothly sampled mesh light, not a new per-pixel shader. Browser integration absent. Human motion/style review open.'},null,2));
  console.log(`PASS environment runtime: ${checks.length} stages, captures at ${out}`);
} finally {
  await games.stopAll();
}

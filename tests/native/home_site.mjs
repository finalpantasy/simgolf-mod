import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Instances } from '../../tools/mcp/simgolf/lib/instances.js';
import { Symbols } from '../../tools/mcp/simgolf/lib/symbols.js';
import { UI } from '../../tools/mcp/simgolf/lib/ui.js';
import { visibleWindows } from '../../tools/mcp/simgolf/lib/visible.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const sourceSave = path.resolve(process.env.ISSUE42_SAVE || path.join(root, 'game', 'Saved Games', 'Showcase Resort.sve'));
const gameDir = path.resolve(process.env.SIMGOLF_GAME_DIR || path.join(root, 'build', 'native_run', 'game'));
const exe = path.resolve(process.env.ISSUE42_EXE || path.join(root, 'build', 'native', 'golf.exe'));
const artLook = process.env.ISSUE42_ART_LOOK || 'original';
const artDir = process.env.ISSUE42_ART_DIR;
const out = path.join(root, 'build', 'issue42-home-site', new Date().toISOString().replaceAll(':', '-'));
const required = [exe, sourceSave, path.join(gameDir, 'Data')];
if (!process.env.GAMELOCK_SLOT) {
  console.log('NOT_RUN: shared game lock missing');
  process.exit(3);
}
const missing = required.filter((file) => !fs.existsSync(file));
if (missing.length) {
  console.log('NOT_RUN: missing runtime inputs: ' + missing.join(', '));
  process.exit(3);
}

fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const hashFile = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const sourceSaveHash = hashFile(sourceSave);
const tracked = [
  'port/src/port/hud_frosted.h',
  'port/src/port/hud_game.c',
  'port/src/port/ui/ui_hud.c',
  'port/tools/translate/golf.place.json',
  'tests/native/home_site.mjs',
];
const sourceHashes = Object.fromEntries(tracked.map((name) => [name, hashFile(path.join(root, name))]));
const reEvidence = [
  'Issue 42 read-only RE lookup evidence',
  'Tool: F:/dev/simgolf/build/re-continuation-20261013/source/tools/re/rekit.py',
  'Database: expanded local SQLite under the same source folder; read-only lookup only.',
  '',
  'find "Lot value": string 0x004c6188, "Lot value: ", used by one function.',
  'fn 0x0042ef40: rateLot (simgolfRE:C3), 465 bytes, 162 instructions, three callers, two callees; cached evidence names clearCost and distance.',
  'Cached body: rateLot(x,y) sums clearCost over the 12-cell ring around the 2x2 footprint, scores eligible designers by proximity and difficulty/flags, then returns the score multiplied by clear cost and divided by 40.',
  '',
  'fn 0x0040db90: evalPlacementArea (simgolfRE:C3), 536 bytes, 156 instructions, three named callers/two callees; expanded reference table lists seven call sites.',
  'Cached body: scans a perimeter around the requested footprint, rejects blocked/occupied interior cells and selected terrain/flag combinations, and accumulates terrain work costs.',
  'Expanded DECODE_HOMES.md identifies the Home Site scan as side 2, kind 5 and ties its site work to 0x0040db90.',
  'The RE labels are evidence-backed navigation, not recovered original source identifiers or a complete ABI proof.',
  '',
  'The currently translated golf_01.c calls the value capture after the original calculations: Lot value from rateLot at 0x0042ef40, Site clear, Site prep, and Profit. The original HUD draw calls are gated by hud_on().',
].join('\n') + '\n';
fs.writeFileSync(path.join(out, 're-lookup-evidence.txt'), reEvidence);

let failed = false;
let checks = 0;
const lines = [];
const say = (line) => { console.log(line); lines.push(line); };
const check = (ok, name, detail = '') => {
  checks++;
  say((ok ? 'PASS: ' : 'FAIL: ') + name + (detail ? ' (' + detail + ')' : ''));
  if (!ok) failed = true;
};
const ensure = (ok, name, detail = '') => {
  check(ok, name, detail);
  if (!ok) throw new Error(name + (detail ? ': ' + detail : ''));
};
const waitFor = async (fn, timeoutMs = 20000, intervalMs = 150) => {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const value = await fn();
    if (value) return value;
    await sleep(intervalMs);
  }
  return null;
};
const captureRe = /hud: home site values tile (-?\d+),(-?\d+) lot (-?\d+) clear (-?\d+) prep (-?\d+) profit (-?\d+)/;
const parseCapture = (line) => {
  const m = captureRe.exec(line || '');
  return m && {
    line,
    tile: [+m[1], +m[2]],
    lot: +m[3],
    clear: +m[4],
    prep: +m[5],
    profit: +m[6],
  };
};

const TILE_STATE_ARRAYS = [
  ['terrain', 0x5722e8],
  ['decoration', 0x53bbac],
  ['building', 0x56988c],
  ['flags', 0x53caf0],
  ['height', 0x5a4998],
];

Instances.prototype.sweep = function issue42PreserveOtherEvidence() {};
const instances = new Instances(root);
let inst;
let symbols;
let ui;
let finalSourceSaveHash = null;
let gridBefore = null;
let gridAfter = null;
let captures = [];
let shots = [];
let originalModeCaptureCount = null;

const logLines = () => inst && fs.existsSync(inst.log)
  ? fs.readFileSync(inst.log, 'utf8').trimEnd().split(/\r?\n/)
  : [];
const click = async (x, y, settleMs = 800) => {
  await inst.bridge.request('wmove', { x, y });
  await sleep(180);
  await inst.bridge.request('wclick', { x, y });
  await sleep(settleMs);
};
const shot = async (name) => {
  const file = path.join(out, name + '.png');
  const result = await instances.screenshot(inst, file, 2, true);
  shots.push(file);
  check(fs.statSync(result.path).size > 1000, name + ' screenshot contains image data');
  return file;
};

async function gridDigest() {
  const g = await inst.bridge.request('grid');
  const arrays = {};
  const animationTiles = [];
  let flagsRawHash;
  for (const [name, address] of TILE_STATE_ARRAYS) {
    const entry = g.arrays.find((item) => Number(item.addr) === address);
    if (!entry) throw new Error('grid array missing for ' + name + ' at 0x' + address.toString(16));
    const count = (g.w + entry.corner) * (g.h + entry.corner);
    const type = entry.elem === 1 ? 'u8' : entry.elem === 2 ? 'u16' : entry.elem === 4 ? 'u32' : null;
    if (!type) throw new Error('unsupported grid element size for ' + name + ': ' + entry.elem);
    const bytes = Buffer.alloc(count * entry.elem);
    for (let start = 0; start < count; start += 4096) {
      const n = Math.min(4096, count - start);
      const result = await inst.bridge.request('peek', {
        addr: Number(entry.base) + start * entry.elem,
        type,
        count: n,
      });
      for (let i = 0; i < n; i++) {
        const v = Number(result.value[i]);
        const offset = (start + i) * entry.elem;
        if (entry.elem === 1) bytes.writeUInt8(v & 0xff, offset);
        else if (entry.elem === 2) bytes.writeUInt16LE(v & 0xffff, offset);
        else bytes.writeUInt32LE(v >>> 0, offset);
      }
    }
    if (name === 'flags') {
      flagsRawHash = crypto.createHash('sha256').update(bytes).digest('hex');
      // The released game also completes native tile animations while paused.
      // 0x578804 is their frame byte; completion clears tile flag 0x4000.
      // Preserve every other flag bit in the course-data comparison below.
      for (let i = 0; i < count; i++) {
        const value = bytes.readUInt16LE(i * 2);
        if (value & 0x4000) animationTiles.push(i);
        bytes.writeUInt16LE(value & 0xbfff, i * 2);
      }
    }
    arrays[name] = {
      address: '0x' + address.toString(16),
      count,
      sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
    };
  }
  return { width: g.w, height: g.h, arrays, animation_tiles: animationTiles, flags_raw_sha256: flagsRawHash };
}

function courseGridUnchanged(before, after) {
  const planesEqual = before.width === after.width && before.height === after.height &&
    JSON.stringify(before.arrays) === JSON.stringify(after.arrays);
  const animationsBefore = new Set(before.animation_tiles);
  // Existing animations may finish, but hovering must not start new ones.
  return planesEqual && after.animation_tiles.every((tile) => animationsBefore.has(tile));
}

async function openHomeSite() {
  for (let attempt = 1; attempt <= 3; attempt++) {
    await click(36, 1044, 700);  // open the build bar
    await click(76, 1044, 800);  // Course
    await click(416, 939, 800);  // Extras
    await click(324, 980, 900);  // Home Site
    const active = await waitFor(async () => (await symbols.read(inst.bridge, 'tool_building')) === 5, 5000);
    say('Home Site route attempt ' + attempt + ': ' + (active ? 'tool 5 armed' : 'tool not armed'));
    if (active) return;
  }
  throw new Error('actual HUD input did not arm Home Site tool 5');
}

const identity = {
  issue: 42,
  scenario: 'Home Site Frosted Mint preview, cancellation, and Original fallback',
  input: [
    'Load the Showcase Resort save into the private test instance with UI.load.',
    'Pause the game clock through the game pause flag.',
    'Use actual HUD input at (36,1044), (76,1044), (416,939), and (324,980).',
    'Move the pointer over two valid course tiles without clicking.',
    'Press Escape until the Home Site tool is canceled.',
    'Switch ui.hud to original, select Home Site through the original Course and Extras buttons, and hover without placing.',
  ],
  viewport: 'windowed 1920x1080; screenshots are native HD captures',
  hidden: true,
  muted: true,
  art_look: artLook,
  art_directory: artDir || null,
  source_save: sourceSave,
  source_save_sha256_before: sourceSaveHash,
  game_dir: gameDir,
  executable: { path: exe, sha256: hashFile(exe) },
  sources: sourceHashes,
  lookup_evidence: path.join(out, 're-lookup-evidence.txt'),
};

let thrown = null;
try {
  ensure(fs.existsSync(path.join(gameDir, 'Data')), 'runtime game assets exist in the ignored test mirror');
  inst = await instances.launch({
    gameDir,
    exe,
    mods: '[ui]\nfrontend=original\nhud=frosted_mint\n',
    env: {
      SIMGOLF_FRONTEND: 'original',
      SIMGOLF_DIALOGS: 'frosted_mint',
      SIMGOLF_ART_DEFAULT: artLook,
      SIMGOLF_PRO_SETUP: 'original',
      SIMGOLF_SEED: '12345',
      SIMGOLF_DISPLAY: 'display=windowed;window=1920x1080;vsync=0;fps=60' +
        (artDir ? ';art_dir=' + artDir + ';art=' + artLook : ''),
      SIMGOLF_MUTE: '1',
    },
  });
  symbols = new Symbols(path.join(root, 'data', 'symbols.json'));
  ui = new UI(inst, symbols);
  check(visibleWindows([inst.pid]).length === 0, 'the game stays on its hidden desktop');
  await instances.waitTitle(inst);
  const loaded = await ui.load(sourceSave);
  ensure(loaded.loaded === path.basename(sourceSave, '.sve'), 'Showcase Resort loads through UI.load into the private test instance', JSON.stringify(loaded.state));
  if (artLook === 'upscaled')
    ensure(await waitFor(() => logLines().some((line) => /art: [1-9]\d* files indexed/.test(line) && /ui[= ]upscaled/.test(line))),
      'the real HD art pack is indexed and its UI category is upscaled');
  await sleep(1200);
  await symbols.write(inst.bridge, 'paused_in_game', 1);
  await sleep(500);
  ensure(await symbols.read(inst.bridge, 'paused_in_game') === 1, 'the loaded course is paused while the preview is checked');

  gridBefore = await gridDigest();
  ensure(gridBefore.width > 0 && gridBefore.height > 0, 'game bridge reports course grid dimensions', gridBefore.width + 'x' + gridBefore.height);
  await openHomeSite();
  ensure(await symbols.read(inst.bridge, 'tool_building') === 5, 'the Home Site tool remains armed after actual HUD input');

  const gridInfo = await inst.bridge.request('grid');
  const width = gridInfo.w;
  const tileEntry = gridInfo.arrays.find((item) => Number(item.addr) === 0x5722e8);
  if (!tileEntry) throw new Error('terrain tile array missing from the game grid');
  const terrain = await symbols.read(inst.bridge, 'map_tiles');
  const tileStride = gridInfo.w + tileEntry.corner;
  const points = [
    [720, 300], [1200, 300], [480, 450], [1440, 450],
    [720, 650], [1200, 650], [1600, 650], [400, 700],
    [1500, 700], [900, 240], [1650, 500], [520, 600],
  ];
  for (const [x, y] of points) {
    if (captures.length >= 2) break;
    const from = logLines().length;
    await inst.bridge.request('wmove', { x, y });
    await sleep(700);
    // The original placement routine can update its preview coordinate after
    // the separate hover-symbol read. Attribute the screenshot to a fresh
    // native preview log entry and validate that entry's own tile instead.
    const preview = await waitFor(() => logLines().slice(from).map(parseCapture).findLast(Boolean), 4000);
    if (!preview) {
      say('skip hover ' + x + ',' + y + ': no fresh native preview values');
      continue;
    }
    const tile = preview.tile;
    if (!tile.every((v) => Number.isInteger(v) && v >= 0 && v < width)) {
      say('skip hover ' + x + ',' + y + ': invalid preview tile ' + tile.join(','));
      continue;
    }
    const terrainId = terrain[tile[0] * tileStride + tile[1]];
    if (terrainId === 20) {
      say('skip hover ' + x + ',' + y + ': preview tile ' + tile.join(',') + ' is outside the property');
      continue;
    }
    if (captures.some((capture) => capture.tile[0] === tile[0] && capture.tile[1] === tile[1])) {
      say('skip hover ' + x + ',' + y + ': duplicate preview tile ' + tile.join(','));
      continue;
    }
    const record = { point: [x, y], terrain: terrainId, ...preview };
    captures.push(record);
    check(await symbols.read(inst.bridge, 'tool_building') === 5, 'hover ' + captures.length + ' preserves Home Site tool selection');
    check(record.profit === record.lot - record.clear - record.prep,
      'hover ' + captures.length + ' publishes consistent lot, site-work, and profit values',
      JSON.stringify({ lot: record.lot, clear: record.clear, prep: record.prep, profit: record.profit }));
    check([record.lot, record.clear, record.prep, record.profit].every((v) => v % 100 === 0),
      "hover " + captures.length + " retains the game's $100 preview precision");
    await shot('frosted-home-site-' + captures.length);
  }
  ensure(captures.length === 2, 'two distinct valid hover positions publish all four Home Site values',
    JSON.stringify(captures.map((v) => ({ point: v.point, tile: v.tile, values: [v.lot, v.clear, v.prep, v.profit] }))));
  ensure(JSON.stringify(captures[0].tile) !== JSON.stringify(captures[1].tile), 'the two previews use different course tiles');

  gridAfter = await gridDigest();
  check(courseGridUnchanged(gridBefore, gridAfter),
    'hovering preserves all course data; only existing native tile animations may finish');

  const escapeStart = logLines().length;
  let escapeCount = 0;
  for (; escapeCount < 4 && await symbols.read(inst.bridge, 'tool_building') === 5; escapeCount++) {
    await inst.bridge.request('key', { name: 'Escape' });
    await sleep(650);
  }
  const toolAfterEscape = await symbols.read(inst.bridge, 'tool_building');
  const escapeLines = logLines().slice(escapeStart).filter((line) => /hud: esc /.test(line));
  ensure(toolAfterEscape === -1, 'Escape cancels the Home Site tool without placing anything',
    'keys=' + escapeCount + '; actions=' + escapeLines.map((line) => line.match(/hud: esc (\w+)/)?.[1]).filter(Boolean).join('>'));
  await shot('frosted-home-site-canceled');

  const originalModeStart = logLines().length;
  const switched = await inst.bridge.request('mods_set', { key: 'ui.hud', value: 'original', persist: 0 });
  const mode = await inst.bridge.request('mods_get', { key: 'ui.hud' });
  const modeText = JSON.stringify({ switched, mode });
  check(/original/.test(modeText), 'runtime readback selects Original HUD mode', modeText);
  await sleep(1000);
  const originalGridBefore = await gridDigest();
  fs.writeFileSync(path.join(out, "grid-after-original-switch.json"), JSON.stringify(originalGridBefore, null, 2));
  // Set the original dock and tool together through their real input path.
  // Writing only the tool variable leaves its owning dock closed, so the
  // original loop correctly clears that incomplete synthetic selection.
  const originalClick = async (x, y) => {
    const ping = await inst.bridge.request('ping');
    await click(x * 1920 / ping.canvas_w, (y + ping.canvas_h - 600) * 1080 / ping.canvas_h, 600);
  };
  await originalClick(44, 474);
  ensure(await waitFor(async () => Number((await inst.bridge.request('peek', { addr: 0x567afc, type: 'i32' })).value) === 0, 5000),
    'actual Original Course button opens the original course dock');
  if (!Number((await inst.bridge.request('peek', { addr: 0x55e924, type: 'i32' })).value))
    await originalClick(237, 525);
  await originalClick(363, 563);
  ensure(await waitFor(async () => await symbols.read(inst.bridge, 'tool_building') === 5, 5000),
    'actual Original Home Site button arms its full placement state');
  const originalPoint = captures[0] ? captures[0].point : [720, 300];
  await inst.bridge.request('wmove', { x: originalPoint[0], y: originalPoint[1] });
  await sleep(900);
  originalModeCaptureCount = logLines().slice(originalModeStart).filter((line) => captureRe.test(line)).length;
  check(await symbols.read(inst.bridge, 'tool_building') === 5, 'Original-mode Home Site preview remains armed');
  check(originalModeCaptureCount === 0, 'Original mode does not publish the Frosted Mint preview card data');
  await shot('original-home-site-legacy-preview');
  await inst.bridge.request('key', { name: 'Escape' });
  await sleep(700);
  gridAfter = await gridDigest();
  check(courseGridUnchanged(originalGridBefore, gridAfter),
    'Original preview and cancellation preserve course data and start no tile animations');
} catch (error) {
  thrown = error;
  failed = true;
  say('FAIL: ' + (error.stack || error.message));
} finally {
  if (inst && fs.existsSync(inst.log)) {
    if (inst.exited === null && instances.list.has(inst.id)) {
      try { await inst.bridge.request('quit', { code: 0 }, 3000); } catch { /* already exiting */ }
      await waitFor(() => inst.exited !== null, 30000, 100);
      const stopped = await instances.stop(inst.id);
      check(stopped.exit === 0, 'the owned game process exits cleanly', 'exit=' + stopped.exit);
    }
    fs.copyFileSync(inst.log, path.join(out, 'runtime.log'));
  }
  if (inst) await instances.stopAll();
  finalSourceSaveHash = hashFile(sourceSave);
  check(finalSourceSaveHash === sourceSaveHash, 'the source Showcase Resort save remains unchanged');
  const report = {
    ...identity,
    status: failed ? 'FAIL' : 'PASS',
    checks,
    results: lines,
    captures,
    screenshots: shots,
    grid_before: gridBefore,
    grid_after: gridAfter,
    original_mode_capture_count: originalModeCaptureCount,
    source_save_sha256_after: finalSourceSaveHash,
    error: thrown ? String(thrown.message || thrown) : null,
  };
  fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify(report, null, 2) + '\n');
  fs.writeFileSync(path.join(out, 'result.txt'), lines.join('\n') + '\n');
}
console.log('RESULT: ' + checks + ' checks, ' + (failed ? 'FAIL' : 'PASS') + '; evidence ' + out);
process.exit(failed ? 1 : 0);

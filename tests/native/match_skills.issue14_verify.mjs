/*
 * Issue 14 verifier candidate.
 * Copy this file to tests/native/match_skills.issue14_verify.mjs before running.
 * It uses only the portable build/native_run/game mirror and writes evidence under build/.
 * It intentionally does not enter the later pairing route.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { Instances } from '../../tools/mcp/simgolf/lib/instances.js';
import { Symbols } from '../../tools/mcp/simgolf/lib/symbols.js';
import { UI } from '../../tools/mcp/simgolf/lib/ui.js';
import { visibleWindows } from '../../tools/mcp/simgolf/lib/visible.js';

const root = path.resolve(import.meta.dirname, '../..');
const gameDir = path.resolve(process.env.SIMGOLF_GAME_DIR || path.join(root, 'build', 'native_run', 'game'));
const sourceSave = path.resolve(process.env.ISSUE14_SAVE || path.join(gameDir, 'Saved Games', 'Showcase Resort.sve'));
const exe = path.resolve(process.env.ISSUE14_EXE || path.join(root, 'build', 'native', 'golf.exe'));
const expectedExeSha256 = (process.env.ISSUE14_EXPECTED_EXE_SHA256 || '').trim().toLowerCase();
const out = path.join(root, 'build', 'issue14-match-route-complete',
  new Date().toISOString().replaceAll(':', '-'));
const sourceFiles = [
  'port/src/port/reports_game.c',
  'port/src/port/hud_game.c',
  'port/src/port/ui/ui_hud.c',
  'tests/native/match_skills.issue14_verify.mjs',
];
const POINTS = 34;
const TARGET_SKILLS = [4, 4, 4, 4, 3, 3, 3, 3, 3, 3];
const SKILLS_ADDR = 0x5a5a04;
const PRO_SLOT_ADDR = 0x5a59f8;
const MATCH_WINDOW_POINT = [427, 982]; // 1920x1080 centre of People > Your pro > Match

fs.mkdirSync(out, { recursive: true });

/* Do not let constructing Instances clean stale entries belonging to another run. */
Instances.prototype.sweep = function issue14DisableSweep() {
  this.issue14SweepDisabled = true;
};

const instances = new Instances(root);
const lines = [];
let checks = 0;
let failed = false;
let bindingBefore = null;
let bindingAfter = null;
let saveHashBefore = null;
let saveHashAfter = null;

const say = (message) => {
  console.log(message);
  lines.push(message);
};
const check = (ok, name, detail = '') => {
  checks++;
  say((ok ? 'PASS' : 'FAIL') + ': ' + name + (detail ? ' (' + detail + ')' : ''));
  if (!ok) failed = true;
};
const ensure = (ok, name, detail = '') => {
  check(ok, name, detail);
  if (!ok) throw new Error(name + (detail ? ': ' + detail : ''));
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const waitFor = async (fn, timeoutMs = 20000, intervalMs = 150) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await fn();
    if (value) return value;
    await sleep(intervalMs);
  }
  return null;
};
const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const captureBinding = () => ({
  executable: { path: exe, sha256: sha256(exe) },
  sources: Object.fromEntries(sourceFiles.map((relative) => [relative, sha256(path.join(root, relative))])),
});
const writeJson = (name, value) => fs.writeFileSync(path.join(out, name), JSON.stringify(value, null, 2) + '\n');
const logLines = (inst) => fs.existsSync(inst.log) ? fs.readFileSync(inst.log, 'utf8').split(/\r?\n/) : [];
const peek = (inst, address, type = 'i32') => inst.bridge.request('peek', { addr: address, type }).then((result) => result.value);
const skillValues = async (inst) => Promise.all(
  Array.from({ length: 10 }, (_, i) => peek(inst, SKILLS_ADDR + i, 'u8')),
);

const clickWindow = async (inst, x, y, settleMs = 650) => {
  await inst.bridge.request('wmove', { x: Math.round(x), y: Math.round(y) });
  await sleep(180);
  await inst.bridge.request('wclick', { x: Math.round(x), y: Math.round(y) });
  await sleep(settleMs);
};

function decodePng(buf) {
  let p = 8, width = 0, height = 0;
  const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p);
    const type = buf.toString('ascii', p + 4, p + 8);
    if (type === 'IHDR') {
      width = buf.readUInt32BE(p + 8);
      height = buf.readUInt32BE(p + 12);
    }
    if (type === 'IDAT') idat.push(buf.subarray(p + 8, p + 8 + len));
    p += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const rgb = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 3 + 1);
    if (raw[row] !== 0) throw new Error('unsupported PNG row filter ' + raw[row]);
    raw.copy(rgb, y * width * 3, row + 1, row + 1 + width * 3);
  }
  return { width, height, rgb };
}

// Keep the same fixed legacy badge ROI and purple-pixel detector used by the original proof.
function legacySkillBadgePixels(png) {
  const img = decodePng(png);
  if (img.width !== 1920 || img.height !== 1080) {
    throw new Error('badge ROI expects 1920x1080, got ' + img.width + 'x' + img.height);
  }
  const count = (cy) => {
    let purple = 0;
    for (let y = cy - 28; y < cy + 28; y++) {
      for (let x = 442; x < 502; x++) {
        const offset = (y * img.width + x) * 3;
        const R = img.rgb[offset], G = img.rgb[offset + 1], B = img.rgb[offset + 2];
        if (B > R + 20 && B > G + 20 && R > 60 && G > 60) purple++;
      }
    }
    return purple;
  };
  return { close: count(826), trophy: count(870) };
}

function latestLayout(inst, kind, from = 0) {
  const line = logLines(inst).slice(from)
    .filter((entry) => entry.includes('reports: layout kind ' + kind + ' ')).at(-1);
  if (!line) return null;
  const result = { _line: line };
  for (const match of line.matchAll(/ ([A-Za-z0-9+\-=]+) (-?\d+),(-?\d+)/g)) {
    result[match[1]] = [+match[2], +match[3]];
  }
  const target = /target (\d+)x(\d+)/.exec(line);
  if (target) result._target = [+target[1], +target[2]];
  return result;
}

async function openPeopleYourPro(inst) {
  const marker = logLines(inst).length;
  let ready = false;
  for (let attempt = 0; attempt < 2 && !ready; attempt++) {
    await clickWindow(inst, 36, 1044, 2000);  // open bottom toolbar
    await clickWindow(inst, 196, 1044, 2000); // People
    await clickWindow(inst, 225, 939, 2000);  // Your pro
    ready = await waitFor(() => {
      const recent = logLines(inst).slice(marker).join('\n');
      return /hud: people panel up: Golfers/.test(recent) && /hud: people Skills at /.test(recent);
    }, 10000);
  }
  ensure(!!ready, 'People > Your pro controls are open');
  return logLines(inst).length;
}

function launchOptions(reportMode) {
  return {
    gameDir,
    exe,
    mods: '[ui]\nfrontend=original\nhud=frosted_mint\ndialogs=frosted_mint\nreports=' + reportMode + '\n',
    env: {
      SIMGOLF_FRONTEND: 'original',
      SIMGOLF_REPORTS: reportMode,
      SIMGOLF_DIALOGS: 'frosted_mint',
      SIMGOLF_ART_DEFAULT: 'original',
      SIMGOLF_PRO_SETUP: 'original',
      SIMGOLF_REPORTS_LOG: '1',
      SIMGOLF_SEED: '12345',
      SIMGOLF_DISPLAY: 'display=windowed;window=1920x1080',
      SIMGOLF_MUTE: '1',
    },
  };
}

async function stopOwned(inst, label) {
  if (!inst) return;
  try {
    const result = await instances.stop(inst.id);
    check(result.exit === 0, label + ' owned game process exits with code 0', 'exit=' + result.exit);
  } catch (error) {
    check(false, label + ' owned game process exits with code 0', String(error));
  }
}

async function runNativeMode() {
  let inst;
  try {
    inst = await instances.launch(launchOptions('frosted_mint'));
    check(visibleWindows([inst.pid]).length === 0, 'native game remains on the hidden desktop');
    await instances.waitTitle(inst);
    const ui = new UI(inst, new Symbols(path.join(root, 'data', 'symbols.json')));
    const loaded = await ui.load(sourceSave);
    ensure(loaded.loaded === 'Showcase Resort', 'Showcase Resort loads into the private test user folder');

    const flags = await peek(inst, 0x59e7b8, 'u32');
    const holes = await peek(inst, 0x5685f0, 'i32');
    const challenger = await peek(inst, 0x4c2e14, 'i32');
    const slotBefore = await peek(inst, PRO_SLOT_ADDR, 'i32');
    const pre = { flags, holes, challenger, pro_slot: slotBefore };
    say('native Match preconditions ' + JSON.stringify(pre));
    ensure(holes >= 2 && (flags & 0x2000) !== 0 && challenger !== -1 && slotBefore === -1,
      'the loaded career exposes the Match prerequisite', JSON.stringify(pre));

    const matchMarker = await openPeopleYourPro(inst);
    await instances.screenshot(inst, path.join(out, 'native-course-before.png'), 2, true);
    await clickWindow(inst, MATCH_WINDOW_POINT[0], MATCH_WINDOW_POINT[1], 900);

    const pageLine = await waitFor(() => logLines(inst).slice(matchMarker)
      .filter((line) => /reports: skills page for .*native 1/.test(line)).at(-1), 30000);
    ensure(!!pageLine, 'Match opens the native Skills page', 'no native Skills-page state was logged');
    const pointsMatch = /, (\d+) points, who -1, native 1/.exec(pageLine);
    ensure(!!pointsMatch && +pointsMatch[1] === POINTS, 'Match Skills page offers all 34 points', pageLine);

    const layout = await waitFor(() => latestLayout(inst, 33, matchMarker), 20000);
    ensure(!!layout && !!layout.done, 'native Skills page publishes its Done control');
    ensure(layout._target?.[0] === 1920 && layout._target?.[1] === 1080,
      'native Skills page uses the 1920x1080 target', layout._line);
    say('native Skills layout ' + layout._line);

    const initial = await skillValues(inst);
    ensure(initial.every((value) => value === 0), 'Match starts with all ten pro skill values at zero', initial.join(','));
    const unspent = await instances.screenshot(inst, path.join(out, 'native-skills-unspent.png'), 2, true);
    const badges = legacySkillBadgePixels(unspent.png);
    say('native localized legacy badge pixels ' + JSON.stringify(badges));
    ensure(badges.close < 250 && badges.trophy < 250,
      'legacy close and trophy badges stay below the existing 250-pixel threshold', JSON.stringify(badges));

    for (let skill = 0; skill < TARGET_SKILLS.length; skill++) {
      for (let value = 1; value <= TARGET_SKILLS[skill]; value++) {
        await clickWindow(inst, ...layout['sk' + skill + '+'], 100);
        const reached = await waitFor(async () => (await peek(inst, SKILLS_ADDR + skill, 'u8')) === value, 5000, 100);
        ensure(!!reached, 'skill ' + skill + ' reaches ' + value + ' through its plus control');
      }
    }

    const allocationWait = await waitFor(async () => {
      const values = await skillValues(inst);
      return values.reduce((a, b) => a + b, 0) === POINTS ? values : null;
    }, 10000, 100);
    ensure(!!allocationWait, 'allocation state settles at exactly 34 points', JSON.stringify(await skillValues(inst)));
    const allocated = await skillValues(inst);
    const allocatedTotal = allocated.reduce((a, b) => a + b, 0);
    ensure(allocatedTotal === POINTS, 'the allocated skill total is exactly 34',
      allocated.join(',') + ' sum=' + allocatedTotal);
    ensure(allocated.every((value, i) => value === TARGET_SKILLS[i]),
      'the 34 points match the expected distribution', allocated.join(','));
    await instances.screenshot(inst, path.join(out, 'native-skills-points-spent.png'), 2, true);
    say('native allocated skill values ' + JSON.stringify(allocated) + ' sum=' + allocatedTotal);

    const closeMarker = logLines(inst).length;
    await clickWindow(inst, ...layout.done, 700);
    const closed = await waitFor(() => logLines(inst).slice(closeMarker)
      .some((line) => /reports: closed 33\b/.test(line)), 15000);
    ensure(!!closed, 'Done closes the Skills page');
    const slotAfter = await waitFor(async () => {
      const slot = await peek(inst, PRO_SLOT_ADDR, 'i32');
      return slot !== -1 ? slot : null;
    }, 30000, 150);
    ensure(slotAfter === 49, 'Done sends the pro into the Match route', 'pro slot=' + slotAfter);
    await instances.screenshot(inst, path.join(out, 'native-after-skills-done.png'), 2, true);
  } catch (error) {
    check(false, 'native Match-to-Skills verification completes', error.stack || String(error));
  } finally {
    await stopOwned(inst, 'native');
  }
}

async function runOriginalFallback() {
  let inst;
  try {
    inst = await instances.launch(launchOptions('original'));
    check(visibleWindows([inst.pid]).length === 0, 'original fallback game remains on the hidden desktop');
    await instances.waitTitle(inst);
    const ui = new UI(inst, new Symbols(path.join(root, 'data', 'symbols.json')));
    const loaded = await ui.load(sourceSave);
    ensure(loaded.loaded === 'Showcase Resort', 'fallback Showcase Resort loads into the private test user folder');

    const flags = await peek(inst, 0x59e7b8, 'u32');
    const holes = await peek(inst, 0x5685f0, 'i32');
    const challenger = await peek(inst, 0x4c2e14, 'i32');
    const slotBefore = await peek(inst, PRO_SLOT_ADDR, 'i32');
    ensure(holes >= 2 && (flags & 0x2000) !== 0 && challenger !== -1 && slotBefore === -1,
      'the fallback career exposes the same Match prerequisite',
      JSON.stringify({ flags, holes, challenger, pro_slot: slotBefore }));

    const matchMarker = await openPeopleYourPro(inst);
    await instances.screenshot(inst, path.join(out, 'original-course-before.png'), 2, true);
    await clickWindow(inst, MATCH_WINDOW_POINT[0], MATCH_WINDOW_POINT[1], 900);
    const originalPage = await waitFor(() => logLines(inst).slice(matchMarker)
      .filter((line) => /reports: skills page for .*native 0/.test(line)).at(-1), 30000);
    ensure(!!originalPage, 'Match falls back to golf original Skills page', 'original Skills-page state was not logged');
    ensure(/, 34 points, who -1, native 0/.test(originalPage),
      'original fallback retains all 34 points', originalPage);
    const opened = logLines(inst).slice(matchMarker).some((line) => /reports: open 33 native 0\b/.test(line));
    ensure(opened, 'original fallback logs the original page opener');
    const nativeLayout = logLines(inst).slice(matchMarker).some((line) => /reports: layout kind 33\b/.test(line));
    ensure(!nativeLayout, 'original fallback does not publish a native Skills layout');
    await instances.screenshot(inst, path.join(out, 'original-skills-fallback.png'), 2, true);
    say('original fallback page ' + originalPage);
  } catch (error) {
    check(false, 'original Match Skills-page fallback verification completes', error.stack || String(error));
  } finally {
    await stopOwned(inst, 'original fallback');
  }
}

try {
  ensure(instances.issue14SweepDisabled === true, 'Instances.sweep is disabled for this verifier');
  ensure(fs.existsSync(path.join(gameDir, 'Data')), 'portable game mirror has a Data folder', gameDir);
  ensure(fs.existsSync(sourceSave), 'portable mirror contains the read-only Showcase Resort fixture', sourceSave);
  ensure(fs.existsSync(exe), 'native executable exists', exe);
  ensure(/^[0-9a-f]{64}$/.test(expectedExeSha256),
    'parent-bound executable SHA256 is supplied',
    'set ISSUE14_EXPECTED_EXE_SHA256 after the final build');
  for (const relative of sourceFiles) {
    ensure(fs.existsSync(path.join(root, relative)), 'bound source file exists', relative);
  }

  bindingBefore = captureBinding();
  saveHashBefore = sha256(sourceSave);
  ensure(bindingBefore.executable.sha256 === expectedExeSha256,
    'native executable matches the parent-bound SHA256',
    bindingBefore.executable.sha256 + ' expected ' + expectedExeSha256);
  writeJson('identity-before.json', {
    executable: bindingBefore.executable,
    sources: bindingBefore.sources,
    source_save: { path: sourceSave, sha256: saveHashBefore },
  });

  await runNativeMode();
  await runOriginalFallback();
} catch (error) {
  check(false, 'Issue 14 verifier preflight completes', error.stack || String(error));
} finally {
  try {
    if (bindingBefore) {
      bindingAfter = captureBinding();
      check(bindingBefore.executable.sha256 === bindingAfter.executable.sha256,
        'executable SHA256 remains unchanged during the run',
        bindingBefore.executable.sha256 + ' -> ' + bindingAfter.executable.sha256);
      check(JSON.stringify(bindingBefore.sources) === JSON.stringify(bindingAfter.sources),
        'bound source hashes remain unchanged during the run');
      if (expectedExeSha256) {
        check(bindingAfter.executable.sha256 === expectedExeSha256,
          'post-run executable still matches the parent-bound SHA256',
          bindingAfter.executable.sha256 + ' expected ' + expectedExeSha256);
      }
      writeJson('identity-after.json', {
        executable: bindingAfter.executable,
        sources: bindingAfter.sources,
      });
      writeJson('identity.json', {
        before: bindingBefore,
        after: bindingAfter,
        executable_unchanged: bindingBefore.executable.sha256 === bindingAfter.executable.sha256,
        sources_unchanged: JSON.stringify(bindingBefore.sources) === JSON.stringify(bindingAfter.sources),
        expected_executable_sha256: expectedExeSha256 || null,
      });
    }
  } catch (error) {
    check(false, 'executable and source identity remain readable after the run', error.stack || String(error));
  }

  try {
    if (saveHashBefore) {
      saveHashAfter = sha256(sourceSave);
      check(saveHashBefore === saveHashAfter, 'source Showcase Resort save remains unchanged',
        saveHashBefore + ' -> ' + saveHashAfter);
      writeJson('source-save.json', {
        path: sourceSave,
        before_sha256: saveHashBefore,
        after_sha256: saveHashAfter,
        unchanged: saveHashBefore === saveHashAfter,
      });
    }
  } catch (error) {
    check(false, 'source Showcase Resort save remains readable after the run', error.stack || String(error));
  }

  writeJson('result.json', {
    task: 'Issue 14 Match prerequisite Skills-page badge cleanup',
    checks,
    failures: failed ? 1 : 0,
    result: failed ? 'FAIL' : 'PASS',
    evidence_dir: out,
    executable: bindingAfter?.executable || bindingBefore?.executable || null,
    source_save: { path: sourceSave, before_sha256: saveHashBefore, after_sha256: saveHashAfter },
    screenshots: [
      'native-course-before.png',
      'native-skills-unspent.png',
      'native-skills-points-spent.png',
      'native-after-skills-done.png',
      'original-course-before.png',
      'original-skills-fallback.png',
    ],
  });
  fs.writeFileSync(path.join(out, 'result.txt'), lines.join('\n') + '\n');
  process.exitCode = failed ? 1 : 0;
}
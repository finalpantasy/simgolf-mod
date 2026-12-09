// Focused real-game bridge evidence. Disposable sandbox, hidden and muted.
// Each run has its own output and Instances storage. No player saves are edited.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const TOKEN_FILE = '.bridge-runtime-token';

export function resolveDisplayConfig(env = process.env) {
  const profile = env.SIMGOLF_BRIDGE_DISPLAY || 'classic';
  if (profile !== 'classic' && profile !== 'native4k') {
    throw new RangeError('SIMGOLF_BRIDGE_DISPLAY must be classic or native4k');
  }
  const screenshotSetting = env.SIMGOLF_BRIDGE_SCREENSHOT_HD;
  if (screenshotSetting !== undefined && screenshotSetting !== '0' && screenshotSetting !== '1') {
    throw new RangeError('SIMGOLF_BRIDGE_SCREENSHOT_HD must be 0 or 1');
  }
  return {
    profile,
    display: profile === 'classic'
      ? 'hd=0;vsync=0;fps=30'
      : 'display=windowed;window=1920x1080;render=3840x2160;vsync=0;fps=30',
    screenshotHD: screenshotSetting === undefined ? profile === 'native4k' : screenshotSetting === '1',
  };
}

export function resolveOutputBase(root, env = process.env) {
  const requested = env.SIMGOLF_BRIDGE_OUT || 'evidence/bridge-connections';
  const outputBase = path.resolve(root, requested);
  const relative = path.relative(path.resolve(root), outputBase);
  const allowed = ['build', 'evidence'].some((name) => relative === name || relative.startsWith(name + path.sep));
  if (!allowed || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
    throw new RangeError('SIMGOLF_BRIDGE_OUT must be under the project build or evidence directory');
  }
  return outputBase;
}

export function makeRunId(now = new Date(), pid = process.pid, nonce = crypto.randomUUID()) {
  return `${now.toISOString().replace(/[:.]/g, '-')}-${pid}-${nonce}`;
}

export function createIsolatedInstances(root, outputDir, InstancesClass) {
  if (!InstancesClass?.prototype) throw new TypeError('InstancesClass is required');
  const dir = path.join(outputDir, 'instances');
  fs.mkdirSync(dir, { recursive: false });
  // Instances' constructor sweeps shared build/instances. Seed only its public fields
  // so its existing methods use a run-private folder without touching that tree.
  return Object.assign(Object.create(InstancesClass.prototype), {
    root,
    dir,
    list: new Map(),
    counter: 0,
  });
}

export function acquireLease(lockRoot, token, slots = [2, 3], now = Date.now()) {
  fs.mkdirSync(lockRoot, { recursive: true });
  for (const slot of slots) {
    const lease = path.join(lockRoot, `gamelock.${slot}`);
    try {
      fs.mkdirSync(lease);
    } catch (error) {
      if (error.code === 'EEXIST') continue;
      throw error;
    }
    try {
      fs.writeFileSync(path.join(lease, TOKEN_FILE), `${token}\n`, { flag: 'wx' });
      fs.writeFileSync(path.join(lease, 'owner'), `codex ${Math.floor(now / 1000)}\n`, { flag: 'wx' });
      return lease;
    } catch (error) {
      try {
        if (!releaseLease(lease, token) && fs.readdirSync(lease).length === 0) fs.rmdirSync(lease);
      } catch { /* retain the lease for inspection if partial cleanup is unsafe */ }
      throw error;
    }
  }
  throw new Error('No independent game slot available');
}

export function releaseLease(lease, token) {
  if (!lease || !token) return false;
  const tokenPath = path.join(lease, TOKEN_FILE);
  if (!fs.existsSync(tokenPath) || fs.readFileSync(tokenPath, 'utf8').trim() !== token) return false;
  const entries = fs.readdirSync(lease).sort();
  if (entries.some((name) => name !== TOKEN_FILE && name !== 'owner')) return false;
  const ownerPath = path.join(lease, 'owner');
  if (entries.includes('owner')) {
    const owner = fs.readFileSync(ownerPath, 'utf8');
    if (!/^codex [0-9]+\r?\n?$/.test(owner)) return false;
    fs.unlinkSync(ownerPath);
  }
  fs.unlinkSync(tokenPath);
  fs.rmdirSync(lease);
  return true;
}

export const BRIDGE_QUIT_GRACE_MS = 30000;

export async function cleanupInstances(instances, {
  timeoutMs = 10000,
  graceMs = BRIDGE_QUIT_GRACE_MS,
  pollMs = 25,
  quitTimeoutMs = 3000,
} = {}) {
  const ids = [...instances.list.keys()];
  const results = [];
  for (const id of ids) {
    const inst = instances.list.get(id);
    let stopError = null;
    let quitError = null;
    const graceDeadline = Date.now() + graceMs;
    try {
      const quitRequest = inst?.bridge?.request('quit', { code: 0 }, quitTimeoutMs);
      if (quitRequest && typeof quitRequest.catch === 'function') {
        quitRequest.catch((error) => {
          quitError = error instanceof Error ? error.message : String(error);
        });
      }
    } catch (error) {
      quitError = error instanceof Error ? error.message : String(error);
    }
    while (inst && inst.exited === null && Date.now() < graceDeadline) {
      await sleep(Math.min(pollMs, Math.max(1, graceDeadline - Date.now())));
    }
    const graceTimedOut = Boolean(inst && inst.exited === null);
    try {
      await instances.stop(id);
    } catch (error) {
      stopError = error instanceof Error ? error.message : String(error);
    }
    const deadline = Date.now() + timeoutMs;
    while (inst && inst.exited === null && Date.now() < deadline) await sleep(pollMs);
    results.push({ id, exit: inst?.exited ?? null, stopError, quitError,
      graceMs, graceTimedOut,
      gamePid: inst?.pid ?? null, launcherOutput: inst?.launcherOut ?? '' });
  }
  return {
    requested: ids.length,
    remaining: instances.list.size,
    instances: results,
    ok: instances.list.size === 0 && results.length === ids.length
      && results.every((result) => result.exit === 0 && result.stopError === null
        && !result.graceTimedOut),
  };
}

function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function gitValue(root, args) {
  try {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true }).trim();
  } catch {
    return null;
  }
}

function collectIdentity(root, scriptPath) {
  const files = {
    source: ['port/src/port/golf/bridge_connections.c', 'port/tools/translate/golf.bridgeconnections.json'],
    native: ['build/native/golf.exe'],
    script: [path.relative(root, scriptPath).split(path.sep).join('/')],
  };
  const hashes = {}, dirty = {}, errors = [];
  for (const [kind, names] of Object.entries(files)) {
    hashes[kind] = {};
    for (const name of names) {
      const file = path.join(root, name);
      try {
        hashes[kind][name] = sha256File(file);
      } catch (error) {
        hashes[kind][name] = null;
        errors.push(`${name}: ${error.message}`);
      }
      dirty[name] = gitValue(root, ['status', '--porcelain=v1', '--', name]);
      if (dirty[name] === null) errors.push(`git status failed for ${name}`);
    }
  }
  const gitHead = gitValue(root, ['rev-parse', 'HEAD']);
  if (!gitHead) errors.push('git rev-parse HEAD failed');
  return { gitHead, dirty, sha256: hashes, errors };
}

async function runBridgeConnections() {
  const root = path.resolve(import.meta.dirname, '../..');
  const [{ Instances }, { Symbols }, { UI }, { tileToScreen }] = await Promise.all([
    import('../../tools/mcp/simgolf/lib/instances.js'),
    import('../../tools/mcp/simgolf/lib/symbols.js'),
    import('../../tools/mcp/simgolf/lib/ui.js'),
    import('../../tools/mcp/simgolf/lib/tiles.js'),
  ]);
  const scriptPath = fileURLToPath(import.meta.url);
  const displayConfig = resolveDisplayConfig(process.env);
  const outputBase = resolveOutputBase(root, process.env);
  const out = path.join(outputBase, makeRunId());
  fs.mkdirSync(outputBase, { recursive: true });
  fs.mkdirSync(out, { recursive: false });
  const instances = createIsolatedInstances(root, out, Instances);
  const symbols = new Symbols(path.join(root, 'data/symbols.json'));
  const ownerToken = `bridge-connect-${process.pid}-${crypto.randomUUID()}`;
  const leaseRoot = path.resolve('F:/dev/simgolf/.claude');
  let lease;
  let game;
  let grid, unique, captures = [], after = [], before = [];
  let checks = 0, failures = 0;
  let bodyComplete = false, cleanup = { requested: 0, remaining: 0, instances: [], ok: false };
  let leaseReleased = false, identity = null, runtimeError = null;
  const check = (ok, description) => {
    checks++;
    console.log(`${ok ? 'ok' : 'FAIL'} ${description}`);
    if (!ok) failures++;
  };
  try {
    lease = acquireLease(leaseRoot, ownerToken);
    process.env.GAMELOCK_SLOT = lease;
    game = await instances.launch({ gameDir: path.join(root, 'build/native_run/game'),
      mods: '[ui]\nfrontend=original\nhud=original\npaths=original\n[mods]\ncamera_controls=0\n',
      env: { SIMGOLF_MAP_SCALE: '4', SIMGOLF_SEED: '2',
        SIMGOLF_DISPLAY: displayConfig.display } });
    const b = game.bridge;
    const ui = new UI(game, symbols);
    await instances.waitTitle(game);
    await ui.newGame({ mode: 'sandbox' });
    await symbols.write(b, 'paused_in_game', 1);
    grid = await b.request('grid');
    check(grid.w === 100 && grid.h === 100, `larger map is ${grid.w}x${grid.h}`);
    const arrays = new Map(grid.arrays.map(a => [a.addr, a]));
    const poke = (addr, type, value) => b.request('poke', { addr, type, value });
    const peek = async (addr, type) => (await b.request('peek', { addr, type })).value;
    const addr = (original, x, y) => {
      const a = arrays.get(original);
      return a.base + (x * (grid.w + a.corner) + y) * a.elem;
    };
    // Prepare only this disposable sandbox's flat water test area above tile 50.
    for (let x = 62; x <= 78; x++) for (let y = 62; y <= 78; y++) {
      const type = x >= 68 && x <= 73 && y >= 68 && y <= 73 ? 17 : 4;
      await poke(addr(0x5722e8, x, y), 'u8', type);
      await poke(addr(0x542414, x, y), 'u8', type);
      await poke(addr(0x53caf0, x, y), 'u16', 0);
      await poke(addr(0x5a4998, x, y), 'u8', 3);
    }
    await b.request('call', { addr: 0x449540, args: [] });
    await poke(0x4c2ba0, 'i32', 70);
    await poke(0x4c2ba4, 'i32', 70);
    await poke(0x5685f4, 'u8', 0);
    await poke(0x543d04, 'i32', -1);
    await sleep(1000);
    const tiles = [];
    for (let p = 66; p <= 75; p++) tiles.push([70, p], [p, 70]);
    tiles.push([68, 68], [68, 69], [69, 69]);
    unique = [...new Map(tiles.map(t => [t.join(','), t])).values()];
    // Ordinary path clicks use the game's real placement rule and renderer.
    await poke(0x567afc, 'i32', 0);
    await poke(0x55e924, 'i32', 1);
    await poke(0x4c2854, 'i32', 0);
    await sleep(400);
    for (const [x, y] of unique) {
      const position = await tileToScreen(symbols, b, x, y);
      if (!position.clickable) throw new Error(`Tile ${x},${y} is not clickable`);
      await b.request('click', { x: position.screen[0], y: position.screen[1] });
      await sleep(120);
      check(((await peek(addr(0x53caf0, x, y), 'u16')) & 0x20) !== 0,
        `real path click at ${x},${y} sets path flag`);
    }
    await poke(0x4c2854, 'i32', -1);
    before = [];
    for (const [x, y] of unique) before.push(await peek(addr(0x53caf0, x, y), 'u16'));
    captures = [];
    for (const r of [0, 2, 4, 6]) {
      // Explicit camera-byte fixture avoids unrelated camera control behavior.
      await poke(0x5685f4, 'u8', r);
      await poke(0x543d04, 'i32', -1);
      check(await peek(0x5685f4, 'u8') === r, `actual camera heading is ${r}`);
      for (const mode of [0, 1]) {
        await b.request('mods_set', { key: 'fixes.bridge_connections', value: String(mode) });
        await sleep(500);
        const name = `rotation-${r}-${mode ? 'fixed' : 'legacy'}.png`;
        await instances.screenshot(game, path.join(out, name), 2, displayConfig.screenshotHD);
        captures.push(name);
      }
    }
    after = [];
    for (const [x, y] of unique) after.push(await peek(addr(0x53caf0, x, y), 'u16'));
    check(JSON.stringify(before) === JSON.stringify(after), 'rotation and fix switch preserve all placed path flags');
    fs.copyFileSync(game.log, path.join(out, 'runtime.log'));
    bodyComplete = true;
  } catch (error) {
    runtimeError = error instanceof Error ? error.stack || error.message : String(error);
    failures++;
    console.error(`FAIL bridge runtime error: ${runtimeError}`);
  } finally {
    cleanup = await cleanupInstances(instances);
    if (!cleanup.ok) {
      failures++;
      console.error(`FAIL bridge cleanup: ${JSON.stringify(cleanup)}`);
    }
    if (lease) {
      try {
        leaseReleased = releaseLease(lease, ownerToken);
      } catch (error) {
        console.error(`FAIL bridge lease release: ${error.message}`);
      }
      if (!leaseReleased) {
        failures++;
        console.error('FAIL bridge lease was not released by its matching token');
      }
    }
    identity = collectIdentity(root, scriptPath);
    if (identity.errors.length) failures++;
    fs.writeFileSync(path.join(out, 'identity.json'), JSON.stringify({
      gitHead: identity.gitHead,
      dirty: identity.dirty,
      sha256: identity.sha256,
      identityErrors: identity.errors,
      display: displayConfig.profile,
      displaySettings: displayConfig.display,
      screenshotHD: displayConfig.screenshotHD,
      outputDir: out,
      nativeExit: cleanup.instances,
      cleanup: { requested: cleanup.requested, remaining: cleanup.remaining, ok: cleanup.ok },
      leaseReleased,
      map: grid ? [grid.w, grid.h] : null,
      tiles: unique || null,
      flags: after.length ? after : null,
      captures,
      checks,
      failures,
      runtimeError,
      hidden: true,
      muted: true,
    }, null, 2) + '\n');
  }
  const passed = Boolean(game) && bodyComplete && checks === 28 && failures === 0
    && cleanup.ok && leaseReleased && identity && identity.errors.length === 0;
  console.log(`${passed ? 'PASS' : 'FAIL'} bridge runtime: ${checks} checks, ${failures} failures; all launched instances observed exit 0=${cleanup.ok}`);
  process.exitCode = passed ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await runBridgeConnections();
}

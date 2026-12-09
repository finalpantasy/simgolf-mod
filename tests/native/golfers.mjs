// tests/native/golfers.mjs (card task-31): the Frosted Mint golfers in the world,
// driven through the game bridge on a hidden desktop (muted). Run by
// tests/native/golfers.sh; not for hand use.
//
//   node tests/native/golfers.mjs <label> <frosted|original|nolayers> <SIMGOLF_DISPLAY> <shots-dir>
//
// Loads the Showcase Resort save (18 golfers, staff), lets the game run, pauses it,
// then plays the golfer card as a player does, with real window clicks (bridge
// wclick: window pixels, mapped by the presenter like a real mouse):
//   frosted:  tags and thought bubbles are drawn natively (golf.log "golfers:" lines
//             from SIMGOLF_GOLFERS_LOG), a click on a golfer opens the card,
//             Story / Close / Snapshot on the native card run the ORIGINAL card's
//             controls (selection, story page, followed golfer in the game's own
//             variables), a click on the course where the original card's buttons
//             were reaches the course, and the original card's pixels are not in
//             the frame.
//   original: the same click opens the ORIGINAL card (its pixels are in the frame,
//             no native layers).
//   nolayers: ui.golfers=frosted_mint but the presenter runs without separate course and
//             UI layers (layers=0): nothing could draw the native versions, so the
//             original ones stay, exactly as with original.
// Prints "ok" / "FAIL" lines; exit 0 when none failed, 1 otherwise.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const lib = (f) => import(pathToFileURL(path.join(root, 'tools/mcp/simgolf/lib', f)).href);
const { Instances } = await lib('instances.js');
const { Symbols } = await lib('symbols.js');
const { UI } = await lib('ui.js');
const { bmpToPng } = await lib('png.js');

const [label, mode, display, shotsDir] = process.argv.slice(2);
const frosted = mode === 'frosted';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}: ${what}`); if (!ok) fails++; };

const save = process.env.SIMGOLF_TEST_SAVE || path.join(root, 'game', 'Saved Games', 'Showcase Resort.sve');
if (!fs.existsSync(save)) { console.log(`skip: ${save} missing`); process.exit(3); }
fs.mkdirSync(shotsDir, { recursive: true });

const instances = new Instances(root);
const inst = await instances.launch({
  mods: frosted ? undefined : '[ui]\ngolfers=original\n',
  env: { SIMGOLF_DISPLAY: display, SIMGOLF_GOLFERS_LOG: '1' },
});
const B = inst.bridge;
let exitCode = 0;
class Done extends Error {}
try {
  await instances.waitTitle(inst);
  const symbols = new Symbols(path.join(root, 'data', 'symbols.json'));
  const ui = new UI(inst, symbols);
  await ui.load(save);

  const logLines = () => fs.readFileSync(inst.log, 'utf8').split(/\r?\n/);
  const mark = () => logLines().length;
  const since = (from, re) => logLines().slice(from).filter((l) => re.test(l));
  async function waitLog(from, re, ms = 6000) {
    const t0 = Date.now();
    for (;;) {
      const hit = since(from, re);
      if (hit.length) return hit[hit.length - 1];
      if (Date.now() - t0 > ms) return null;
      await sleep(100);
    }
  }
  const lastState = () => {
    const l = logLines().filter((x) => /golfers: state selection/.test(x)).pop();
    const m = l && /selection (-?\d+) follow (-?\d+) story (\d+)/.exec(l);
    return m ? { sel: +m[1], follow: +m[2], story: +m[3] } : null;
  };

  // hd: game canvas WxH and the window the clicks go to
  const canvas = /hd: game canvas (\d+)x(\d+)/.exec(logLines().join('\n'));
  const [cw] = canvas ? [+canvas[1]] : [1280];
  const win = /window=(\d+)x(\d+)/.exec(display);
  const winW = win ? +win[1] : 1920;
  const k = winW / cw;   // window px per canvas px

  // Let the course run for a while, then freeze it (golfers stand where they are)
  await sleep(14000);
  const frames = () => {
    const ls = logLines();
    const at = ls.map((l, i) => (/golfers: frame \d+:/.test(l) ? i : -1)).filter((i) => i >= 0);
    return at.map((i, n) => {
      const end = n + 1 < at.length ? at[n + 1] : ls.length;
      return { head: ls[i], tags: ls.slice(i, end).filter((l) => /tag slot/.test(l)), bubbles: ls.slice(i, end).filter((l) => /bubble slot/.test(l)) };
    });
  };
  // the 800x600 frame from golf's own back buffer: is the original card in it?
  async function frame(name) {
    const bmp = path.resolve(shotsDir, name + '.bmp').replaceAll('\\', '/');
    await B.request('screenshot', { path: bmp, fresh: 3 });
    const buf = fs.readFileSync(bmp);
    fs.rmSync(bmp);
    const off = buf.readUInt32LE(10), w = buf.readInt32LE(18), h = buf.readInt32LE(22), bpp = buf.readUInt16LE(28);
    return { buf, off, w, h, bpp };
  }
  const px = (im, x, y) => {
    const stride = Math.ceil(im.w * 3 / 4) * 4, row = im.h > 0 ? im.h - 1 - y : y;
    const o = im.off + row * stride + x * 3;
    return [im.buf[o], im.buf[o + 1], im.buf[o + 2]];
  };
  // share of pixels that differ in the rectangle where the original card sits (canvas px 236..620, 30..300)
  function diff(a, b) {
    let n = 0, d = 0;
    for (let y = 30; y < 300; y += 2)
      for (let x = 236; x < 620; x += 2) {
        const p = px(a, x, y), q = px(b, x, y);
        n++;
        if (Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) + Math.abs(p[2] - q[2]) > 24) d++;
      }
    return d / n;
  }
  const shot = async (name) => {
    const bmp = path.resolve(shotsDir, name + '.bmp').replaceAll('\\', '/');
    await B.request('hdshot', { path: bmp });
    fs.writeFileSync(path.join(shotsDir, name + '.png'), bmpToPng(fs.readFileSync(bmp)));
    fs.rmSync(bmp);
  };

  if (mode === 'nolayers') {
    // nothing records without course and UI layers: golf's own names and card must be in the frame
    await sleep(6000);
    check(!/Frosted Mint golfer/.test(logLines().join('\n')), 'no native golfer layer (no course and UI layers to put it on)');
    await symbols.write(B, 'paused_in_game', 1);
    await sleep(1500);
    let slot = null;
    for (let i = 0; i < 152 && slot === null; i++) {
      const hole = (await B.request('peek', { addr: 0x5794d9 + i * 0x100, type: 'i8' })).value;
      if (hole > 0) slot = i;
    }
    check(slot !== null, 'a golfer on the course');
    const before0 = await frame('frame_nocard');
    await B.request('poke', { addr: '0x53df54', type: 'i32', value: slot + 1 });
    await sleep(1500);
    const dif0 = diff(before0, await frame('frame_card'));
    check(dif0 > 0.15, `the original card is in the frame (${(dif0 * 100).toFixed(1)}% of its area differs)`);
    check(logLines().filter((l) => /crash|exception|FATAL/i.test(l)).length === 0, 'no crash in golf.log');
    throw new Done();
  }
  const all = frames();
  check(all.length > 0, `golf.log has course frame records (${all.length})`);
  const sawBubble = all.some((f) => f.bubbles.length > 0);
  check(sawBubble, 'at least one thought bubble recorded while the golfers played');
  const log0 = logLines().join('\n');
  if (frosted) {
    check(/Frosted Mint golfer world layer on/.test(log0), 'the world layer (tags, bubbles) is on');
    check(all.some((f) => f.tags.length >= 4), 'name tags for the golfers and staff are recorded');
  } else {
    check(!/Frosted Mint golfer/.test(log0), 'no native golfer layer');
  }

  // pause (the game's own key), read where the golfers stand
  const isPaused = async () => Number(await symbols.read(B, 'paused_in_game')) !== 0;
  // (the game's own pause variable: a key press would be taken by a news message first)
  // The golfers wander: freeze the game when one stands well inside the view (clear of the HUD at the bottom and the
  // capsule on top); if none does, let it run on a little and look again.
  let tags = [], cand = [];
  for (let attempt = 0; attempt < 6 && !cand.length; attempt++) {
    if (attempt) { await symbols.write(B, 'paused_in_game', 0); await sleep(6000); }
    await symbols.write(B, 'paused_in_game', 1);
    await sleep(2500);
    const f = frames().pop();
    tags = f.tags.map((l) => /slot (\d+) "(.*)" at (-?\d+),(-?\d+)/.exec(l)).filter(Boolean).map((m) => ({ slot: +m[1], name: m[2], x: +m[3], y: +m[4] }));
    cand = tags.filter((t) => t.slot < 152 && t.x > 60 && t.x < 1100 && t.y > 110 && t.y < 470 && !tags.some((o) => o !== t && Math.hypot(o.x - t.x, o.y - t.y) < 24));
  }
  check(!!(await isPaused()), 'the game is paused');
  check(cand.length > 0, `a golfer to click (${tags.length} tags, ${cand.length} candidates)`);
  // golfers with a partner have the story page
  const partnerOf = async (t) => { try { return (await B.request('peek', { addr: 0x579568 + t.slot * 0x100, type: 'i16' })).value; } catch { return -1; } };
  let g = cand[0], gx = 0, gy = 0;

  const before = await frame('frame_nocard');
  await shot('golfers_world');

  const waitSel = async (want, ms = 5000) => {
    const t0 = Date.now();
    for (;;) {
      const s = lastState();
      if (s && s.sel === want) return true;
      if (Date.now() - t0 > ms) return false;
      await sleep(100);
    }
  };

  // 1. a click on the golfer opens the card (golf's own selection)
  // (a golfer standing on a tee or a flag may give the click to that: try the next one, closing what opened)
  let m = mark(), gotSel = false;
  for (const c of cand.slice(0, 5)) {
    g = c;
    gx = Math.round(g.x * k);
    gy = Math.round((g.y - 14) * k);   // the sprite stands above its feet
    console.log(`${label}: clicking ${g.name} (slot ${g.slot}) at canvas ${g.x},${g.y}, window ${gx},${gy}`);
    m = mark();
    await B.request('wclick', { x: gx, y: gy });
    gotSel = await waitSel(g.slot + 1, 3000);
    if (gotSel) break;
    await B.request('key', { name: 'Escape' });
    await sleep(800);
  }
  check(gotSel, `click on ${g.name}: golf's selection is slot ${g.slot} + 1 (got ${lastState() && lastState().sel})`);
  await sleep(1200);
  const withCard = await frame('frame_card');
  const dif = diff(before, withCard);
  if (frosted) {
    check(!!(await waitLog(m, /golfers: card of golfer \d+/, 4000)), 'the native card read the original card (name, meters, scores)');
    check(dif < 0.06, `the original card's pixels are out of the frame (${(dif * 100).toFixed(1)}% of its area differs)`);
  } else {
    check(dif > 0.15, `the original card is in the frame (${(dif * 100).toFixed(1)}% of its area differs)`);
  }
  await shot('golfers_card');

  if (frosted) {
    const lay = () => {
      const l = since(0, /golfers: card at/).pop();
      const q = l && /card at (\d+),(\d+) (\d+)x(\d+); close (\d+),(\d+); profile (\d+),(\d+); snapshot (\d+),(\d+); story (\d+),(\d+); eject (\d+),(\d+) \(target px (\d+)x(\d+)\)/.exec(l);
      if (!q) return null;
      const n = q.slice(1).map(Number);
      const s = winW / n[14];   // window px per target px
      return { close: [n[4] * s, n[5] * s], profile: [n[6] * s, n[7] * s], snapshot: [n[8] * s, n[9] * s], story: [n[10] * s, n[11] * s], eject: [n[12] * s, n[13] * s], card: [n[0] * s, n[1] * s, n[2] * s, n[3] * s] };
    };
    const click = async (p) => { await B.request('wclick', { x: Math.round(p[0]), y: Math.round(p[1]) }); await sleep(1200); };
    let L = lay();
    check(!!L, `the card's buttons are on screen (${L ? 'card ' + L.card.map(Math.round).join(',') : 'no layout logged'})`);
    if(process.env.SIMGOLF_TEST_GRAPHICS_RESET_FILE) {
      await shot('card-before-reset');
      fs.writeFileSync(path.join(shotsDir,'card-layout.json'),JSON.stringify({card:L.card,windowWidth:winW}));
      for(let i=0;i<3;i++) {
        const count=(logLines().join('\n').match(/graphics resources recovered/g)||[]).length;
        fs.writeFileSync(process.env.SIMGOLF_TEST_GRAPHICS_RESET_FILE,'reset');
        const until=Date.now()+15000;
        while(Date.now()<until && (logLines().join('\n').match(/graphics resources recovered/g)||[]).length===count)await sleep(100);
        check((logLines().join('\n').match(/graphics resources recovered/g)||[]).length>count,'golfer card graphics reset '+(i+1));
        await sleep(1200);await shot('card-after-reset-'+i);
        check(lastState()?.sel===g.slot+1,'golfer selection survives reset '+(i+1));
      }
    }

    // 2. Close: the original OK
    await click(L.close);
    let s = lastState();
    check(s && s.sel === 0, `Close button: selection cleared (${JSON.stringify(s)})`);

    // 3. Story: golf's own page toggle (and again, back), on a golfer with a partner. The selection is set
    //    through golf's own variable: that golfer may be anywhere on the course (the card then sits mid-screen).
    let pg = null;
    for (let slot = 0; slot < 152 && !pg; slot++) {
      const hole = (await B.request('peek', { addr: 0x5794d9 + slot * 0x100, type: 'i8' })).value;
      if (hole > 0 && (await partnerOf({ slot })) !== -1) pg = slot;
    }
    if (pg === null) console.log(`${label}: (no golfer with a partner on the course: the story page is not checked)`);
    else {
      m = mark();
      await B.request('poke', { addr: '0x53df54', type: 'i32', value: pg + 1 });
      await sleep(1500);
      L = lay();
      await click(L.story);
      s = lastState();
      check(s && s.story === 1 && s.sel === pg + 1, `Story button: golf's story page on, golfer still selected (${JSON.stringify(s)})`);
      check(!!(await waitLog(m, /golfers: card of golfer \d+.* layout 1/, 3000)), 'the native card shows the story page');
      await shot('golfers_story');
      L = lay();
      await click(L.story);
      s = lastState();
      check(s && s.story === 0, `Comments button again: back to the card (${JSON.stringify(s)})`);
      L = lay();
      await click(L.close);
      s = lastState();
      check(s && s.sel === 0, `Close button on the story golfer's card (${JSON.stringify(s)})`);
    }

    // 4. a click where the original card's buttons used to be reaches the course, not the hidden card
    m = mark();
    await B.request('wclick', { x: gx, y: gy });
    check(await waitSel(g.slot + 1), 'the golfer is selected again');
    await sleep(1000);
    const px0 = [Math.round(318 * k), Math.round(262 * k)];   // the original Customize button (canvas 318,262)
    const cardNow = lay().card;
    const covered = px0[0] >= cardNow[0] && px0[0] <= cardNow[0] + cardNow[2] && px0[1] >= cardNow[1] && px0[1] <= cardNow[1] + cardNow[3];
    if (!covered) {
      m = mark();
      await B.request('wclick', { x: px0[0], y: px0[1] });
      await sleep(1500);
      s = lastState();
      check(s && s.sel === 0 && !since(m, /card click/).length, `a course click on the hidden original button reaches the course (selection ${s && s.sel})`);
      await B.request('wclick', { x: gx, y: gy });
      await waitSel(g.slot + 1);
      await sleep(1000);
    } else {
      console.log(`${label}: (the hidden Customize spot is under the card here; that check is skipped)`);
    }

    // 5. Snapshot: golf's own follow
    L = lay();
    await click(L.snapshot);
    s = lastState();
    check(s && s.follow === g.slot && s.sel === 0, `Snapshot button: golf follows the golfer, card closed (${JSON.stringify(s)})`);
    check(since(0, /golfers: card click on button 2/).length > 0, 'the click went to the original card as its button 2');
  } else {
    // original: the click already worked (selection), close it with the original OK so the run ends cleanly
    check(!since(0, /golfers: card/).length, 'no native card lines in golf.log');
  }
  const tail = since(0, /crash|exception|FATAL/i);
  check(tail.length === 0, 'no crash in golf.log');
} catch (e) {
  if (!(e instanceof Done)) {
    console.log(`FAIL ${label}: ${e.stack || e.message}`);
    fails++;
  }
} finally {
  try { await instances.stop(inst.id); } catch { /* gone */ }
}
process.exit(fails ? 1 : exitCode);

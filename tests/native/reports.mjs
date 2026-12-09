// tests/native/reports.mjs (card task-28): the Frosted Mint reports panel, driven through the game bridge
// on a hidden desktop (muted). Run by tests/native/reports.sh; not for hand use.
//
//   node tests/native/reports.mjs <label> <native|original> <SIMGOLF_DISPLAY> <shots-dir> [save]
//
// Loads a saved course, opens every report with its key (F1 course report, F2 comments, F3 histograph,
// F4 finances, F7 SGA, F8 shortcuts, F9 roster), checks golf.log says the native panel showed it with
// text ("reports: open N native 1", "reports: closed N (T texts)"), takes a shot, closes it with Esc and
// checks golf's screen state is back to 0. Then the tabs: open the course report, click each tab of the
// native panel with real window events (positions from "reports: layout" lines) and check the report
// that opens; the close button and a click beside the panel close it. At the end it prints golf's money,
// date and fun so the native and original runs can be compared (reports.sh).
// Prints "ok" / "FAIL" lines; exit 0 when none failed, 1 otherwise, 3 cannot run.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const lib = (f) => import(pathToFileURL(path.join(root, 'tools/mcp/simgolf/lib', f)).href);
const { Instances } = await lib('instances.js');
const { Symbols } = await lib('symbols.js');
const { UI } = await lib('ui.js');
const { bmpToPng } = await lib('png.js');

const [label, mode, display, shotsDir, saveArg] = process.argv.slice(2);
const save = saveArg || path.join(root, 'game', 'Saved Games', 'Showcase Resort.sve');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}: ${what}`); if (!ok) fails++; };
fs.mkdirSync(shotsDir, { recursive: true });
const win = /window=(\d+)x(\d+)/.exec(display);
const winW = win ? +win[1] : 1920;
const native = mode !== 'original';

const REPORTS = [
  ['F1', 2, 'course'], ['F2', 3, 'comments'], ['F3', 4, 'histograph'], ['F4', 6, 'finances'],
  ['F7', 9, 'sga'], ['F8', 5, 'shortcuts'], ['F9', 10, 'roster'],
];

const instances = new Instances(root);
let inst;
try {
  inst = await instances.launch({
    mods: native ? undefined : '[ui]\nreports=original\n',
    env: { SIMGOLF_DISPLAY: display, SIMGOLF_REPORTS_LOG: '1', SIMGOLF_REPORTS_DUMP: '1', SIMGOLF_GOLFERS_LOG: '1', SIMGOLF_DIALOGS: 'frosted_mint' },
  });
} catch (e) {
  console.log(`reports test: cannot launch (${e.message})`);
  process.exit(3);
}
const B = inst.bridge;
let exitCode = 0;
try {
  await instances.waitTitle(inst);
  const symbols = new Symbols(path.join(root, 'data', 'symbols.json'));
  const ui = new UI(inst, symbols);
  const logLines = () => fs.readFileSync(inst.log, 'utf8').split(/\r?\n/);
  const mark = () => logLines().length - 1;   // the last element is the unfinished line
  async function waitLog(from, re, ms = 15000) {
    const t0 = Date.now();
    for (;;) {
      const hit = logLines().slice(from).filter((l) => re.test(l));
      if (hit.length) return hit[hit.length - 1];
      if (Date.now() - t0 > ms) return null;
      await sleep(150);
    }
  }
  const shot = async (name) => {
    const bmp = path.resolve(shotsDir, name + '.bmp').replaceAll('\\', '/');
    await B.request('hdshot', { path: bmp });
    fs.writeFileSync(path.join(shotsDir, name + '.png'), bmpToPng(fs.readFileSync(bmp)));
    fs.rmSync(bmp);
  };
  const state = async () => B.request('peek', { addr: 0x569498, type: 'i32' }).then((r) => r.value ?? r).catch(() => null);
  // the latest panel layout: name -> [window x, window y]
  function layout(from = 0) {
    const l = logLines().slice(from).filter((x) => /reports: layout /.test(x)).pop();
    if (!l) return null;
    const t = /target (\d+)x(\d+)/.exec(l);
    const k = winW / +t[1];
    const out = {};
    for (const m of l.matchAll(/ ([a-z]+\d*) (-?\d+),(-?\d+)/g)) out[m[1]] = [Math.round(+m[2] * k), Math.round(+m[3] * k)];
    return out;
  }
  const wclick = async (p) => {
    await B.request('wmove', { x: p[0], y: p[1] }).catch(() => {});
    await sleep(120);
    await B.request('wclick', { x: p[0], y: p[1] });
  };

  const loaded = await ui.load(save);
  check(!!loaded, `loaded ${save}`);
  await sleep(2000);
  // golf's own pause (flags bit 4, the P key): the game keeps taking keys but its clock stands, so the
  // state before and after all the reports must be the same, native or original
  const FLAGS = 0x59e7b8;
  const peek = async (addr, type = 'i32') => (await B.request('peek', { addr, type })).value;
  await B.request('poke', { addr: FLAGS, type: 'i32', value: (await peek(FLAGS)) | 4 });
  await sleep(500);
  const snapState = async () => JSON.stringify({ money: await peek(0x571fd4), tick: await symbols.read(B, 'date').then((d) => d.tick).catch(() => null), fun: await peek(0x59ae78) });
  const before = await snapState();

  for (const [key, kind, name] of REPORTS) {
    const m = mark();
    const t0 = Date.now();
    await B.request('key', { name: key });
    const tk = Date.now() - t0;
    const open = await waitLog(m, new RegExp(`reports: open ${kind} native`), 15000);
    if (!open) console.log(`debug ${name}: key took ${tk} ms, log ${m} -> ${mark()} lines, last: ${logLines().filter((l) => /reports:/.test(l)).slice(-2).join(' | ')}`);
    check(!!open && open.includes(`native ${native ? 1 : 0}`), `${name}: opened (${open || 'no log'})`);
    await sleep(1200);
    await shot(`${name}_${native ? 'native' : 'original'}`);
    const m2 = mark();
    await B.request('key', { name: 'Escape' });
    const closed = await waitLog(m2, /reports: closed|reports: open/, 8000);
    await sleep(600);
    const st = await state();
    if (native) {
      const t = /closed \d+ \((\d+) texts\)/.exec(closed || '');
      check(t && +t[1] > 0, `${name}: native panel showed golf's text (${t ? t[1] : 0} texts)`);
    }
    check(st === 0, `${name}: closed with Esc, screen state ${st}`);
  }

  if (native) {
    // tabs: course report, then each tab
    const tabs = [['tab1', 3, 'comments'], ['tab4', 6, 'finances'], ['tab3', 9, 'sga'], ['tab5', 10, 'roster'],
      ['tab6', 20, 'best scores'], ['tab0', 2, 'course']];
    let m = mark();
    await B.request('key', { name: 'F1' });
    await waitLog(m, /reports: open 2 native/, 10000);
    let lay = await (async () => { for (let i = 0; i < 40; i++) { const l = layout(m); if (l) return l; await sleep(150); } return null; })();
    check(!!lay, 'layout of the panel logged');
    for (const [tab, kind, name] of tabs) {
      if (!lay || !lay[tab]) { check(false, `tab ${name}: no position`); continue; }
      m = mark();
      await wclick(lay[tab]);
      const open = await waitLog(m, new RegExp(`reports: open ${kind} native 1`), 10000);
      check(!!open, `tab ${name}: opened report ${kind}`);
      await sleep(800);
      const l2 = layout(m);
      if (l2) lay = l2;
    }
    // the close button
    m = mark();
    if (lay && lay.close) await wclick(lay.close);
    let closed = await waitLog(m, /reports: closed/, 8000);
    await sleep(600);
    check(!!closed && (await state()) === 0, 'close button closes the panel');
    // a click beside the panel
    m = mark();
    await B.request('key', { name: 'F4' });
    await waitLog(m, /reports: open 6 native 1/, 10000);
    await sleep(800);
    m = mark();
    await wclick([20, 300]);
    closed = await waitLog(m, /reports: closed/, 8000);
    await sleep(600);
    check(!!closed && (await state()) === 0, 'a click beside the panel closes it');
  }

  const after = await snapState();
  check(before === after, `game state unchanged by the reports (${before} -> ${after})`);
  console.log(`state ${label}: ${after}`);

  // the screens golf opens on events, opened the way golf does: end of month top 10 (screen state 8), hole stats
  // (selection -1), the tournament invitation / end of year course report (key J) and the
  // tournament results (flag 0x200000)
  const events = [
    ['month', 0, async () => B.request('poke', { addr: 0x569498, type: 'i32', value: 8 })],
    ['hole', 22, async () => B.request('poke', { addr: 0x53df54, type: 'i32', value: -1 })],
    ['year', 21, async () => B.request('poke', { addr: 0x822b9c, type: 'i32', value: 'J'.charCodeAt(0) })],   // golf's key mailbox
    ['tournament', 0, async () => B.request('poke', { addr: FLAGS, type: 'i32', value: (await peek(FLAGS)) | 0x200000 })],
  ];
  for (const [name, kind, open] of events) {
    const m = mark(), eventFlags=await peek(FLAGS);
    await open();
    // kind 0: a live side box (end of month top 10, tournament leaderboard) that keeps the original look
    const o = kind ? await waitLog(m, new RegExp(`reports: open ${kind} native`), native ? 10000 : 2500) : null;
    if (native && kind) check(!!o && o.includes('native 1'), `${name}: opened natively (${o || 'no log'})`);
    await sleep(1500);
    await shot(`${name}_${native ? 'native' : 'original'}`);
    if (kind) {
      await B.request('key',{name:'Escape'});
      if(native) check(!!await waitLog(m,new RegExp(`reports: closed ${kind}`),8000),`${name}: its modal report closes with one Esc`);
      else await sleep(1200);
    } else {
      for (let i = 0; i < 3 && (await state()) !== 0; i++) { await B.request('key', { name: 'Escape' }); await sleep(1200); }
    }
    // Modal reports can retain screen state zero while open. Use their close log;
    // do not send an extra Esc to the course after they return.
    await sleep(1200);
    check((await state()) === 0, `${name}: closed, screen state ${await state()}`);
    if(name==='tournament') {
      await B.request('poke',{addr:FLAGS,type:'i32',value:eventFlags});
      check(await peek(FLAGS)===eventFlags,'tournament: temporary leaderboard flags restored');
      await sleep(1200);
    }
  }
  // task-73: the golfer profile page (the editor), opened the way a player does, from the golfer card's Profile button. A trait
  // chip flips golf's personality bit, Cancel puts it back, and the record (name, bio, traits) ends as it was started in both
  // modes. Window pixels are 1920x1080 (the 4K run renders at twice that): native chip and button places are fixed there.
  {
    // Reuse the regular golfer fixture: let a golfer walk clear of flags and buildings, then freeze it.
    await symbols.write(B,'paused_in_game',0);await sleep(6000);
    await symbols.write(B,'paused_in_game',1);await sleep(1200);await shot('profile_before_select');
    const ls=logLines(), frame=ls.map((l,i)=>/golfers: frame/.test(l)?i:-1).filter(i=>i>=0).pop();
    const tags=ls.slice(frame).map(l=>/tag slot (\d+) "(.*)" at (-?\d+),(-?\d+)/.exec(l)).filter(Boolean).map(m=>({slot:+m[1],x:+m[3],y:+m[4]}));
    const candidates=tags.filter(t=>t.slot<152&&t.x>60&&t.x<1100&&t.y>110&&t.y<470&&!tags.some(o=>o!==t&&Math.hypot(o.x-t.x,o.y-t.y)<24));
    const canvas=/hd: game canvas (\d+)x(\d+)/.exec(ls.join('\n')), ck=winW/+(canvas?.[1]||1280);
    console.log('profile diagnostic candidates '+JSON.stringify(candidates));
    let slot=null;
    for(const c of candidates.slice(0,5)) {
      const px=await peek(0x5794c0+c.slot*256),py=await peek(0x5794c4+c.slot*256);
      console.log(`profile diagnostic slot ${c.slot}: tag ${c.x},${c.y}; original hit point ${px},${py}; scale ${ck}`);
      await wclick([Math.round(px*ck),Math.round((py-14)*ck)]);await sleep(800);
      console.log(`profile diagnostic click ${c.slot}: selection ${await peek(0x53df54)}, dock ${await peek(0x567afc)}`);
      if(await peek(0x53df54)===c.slot+1){slot=c.slot;break;}
      await B.request('key',{name:'Escape'});await sleep(800);
    }
    check(slot!==null,'profile: actual click selects an on-screen golfer');
    if (slot !== null) {
      const gi = await peek(0x57956e + slot * 0x100, 'i16');
      const profileBase = (await B.request('peek', {addr:0x4d6088,type:'u32'})).addr;
      const bits = async () => (await peek(profileBase + 0x20 + gi * 0x230, 'i32')) & 0xff;
      // word 11 (+0x2c) is golf's own counter that OK bumps, not an edit
      const recHash = async () => { let h = 0; for (let k = 0; k < 0x8c; k++) if (k !== 11) h = (Math.imul(h, 31) + ((await peek(profileBase + gi * 0x230 + 4 * k, 'i32')) | 0)) | 0; return h; };
      await sleep(2500);
      const card = logLines().filter((l) => /golfers: card at/.test(l)).pop();
      const q = card && /profile (\d+),(\d+);.*target px (\d+)x/.exec(card);
      check(!!q, 'profile: the golfer card has its Profile button');
      if (q) {
        const k = winW / +q[3];
        const h0 = await recHash(), b0 = await bits();
        const words = async () => { const a = []; for (let k = 0; k < 0x8c; k++) a.push((await peek(profileBase + gi * 0x230 + 4 * k, 'i32')) | 0); return a; };
        const w0 = await words();
        let m = mark();
        await B.request('wmove', { x: Math.round(+q[1] * k), y: Math.round(+q[2] * k) }).catch(() => {});
        await sleep(150);
        await B.request('wclick', { x: Math.round(+q[1] * k), y: Math.round(+q[2] * k) });
        const open = await waitLog(m, /reports: open 30 native/, 15000);
        check(!!open && open.includes(`native ${native ? 1 : 0}`), `profile: opened (${open || 'no log'})`);
        await sleep(2000);
        await shot(`profile_${native ? 'native' : 'original'}`);
        // the bio: a click opens golf's text editor (the native card shows what is typed), Enter finishes, Cancel undoes it
        const bioText = async () => { let o = ''; for (let k = 0; k < 40; k++) { const v = await peek(profileBase + 0x30 + gi * 0x230 + 4 * k, 'i32'); for (let b = 0; b < 4; b++) { const ch = (v >> (8 * b)) & 255; if (!ch) return o; o += String.fromCharCode(ch); } } return o; };
        const bio0 = await bioText();
        await wclick(native ? [1237, 265] : [Math.round(580 * 1.5), Math.round(105 * 1.5)]);
        await sleep(1500);
        await B.request('text', { text: 'Q' });
        await sleep(600);
        if (native) await shot('profile_bio_typing');
        await B.request('key', { name: 'Return' });
        await sleep(1200);
        check((await bioText()) === bio0 + 'Q', `profile: typed into the bio (${bio0.length} -> ${(await bioText()).length} chars)`);
        m = mark();
        const trait = native ? [411, 342] : [Math.round(93 * 1.5), Math.round(127 * 1.5)];   // the Neat chip, golf's own trait button
        await wclick(trait);
        await sleep(1500);
        const b1 = await bits();
        check(b1 === (b0 ^ 1), `profile: a click on the Neat trait flips golf's bit (${b0.toString(2)} -> ${b1.toString(2)})`);
        if (native) check(!!(await waitLog(m, /reports: click at the original's 93,127/, 4000)), 'profile: the native chip clicked golf\'s trait button');
        m = mark();
        await wclick(native ? [1300, 987] : [Math.round(762 * 1.5), Math.round(33 * 1.5)]);   // Cancel (golf's: undo the edits, the page stays up)
        await sleep(1500);
        m = mark();
        await B.request('key', { name: 'Escape' });   // Esc = OK, closes the page
        const closed = native ? await waitLog(m, /reports: closed 30/, 8000) : (await sleep(1500), (await state()) === 0);
        await sleep(800);
        check(!!closed, 'profile: Esc closes it');
        check((await bits()) === b0, `profile: Cancel put the trait back (${(await bits()).toString(2)})`);
        check((await recHash()) === h0, 'profile: the golfer record is as it was');
        { const w1 = await words(); console.log('profile diff words: ' + w0.map((v, k) => v !== w1[k] ? `${k}:${v}->${w1[k]}` : '').filter(Boolean).join(' ')); }
        console.log(`profile ${label}: record ${h0} -> ${await recHash()}`);
      }
    }
  }
  // task-73: the land purchase map (the year end screen, a modal loop of its own): opened by calling golf's screen from the
  // bridge (async, so the bridge stays free), three times: Esc leaves without buying, the "no thanks" control leaves, and
  // a tract card buys that tract (golf's own handler: the cash goes down). After each, golf's F1 report opens again, which
  // shows the modal screen is gone.
  {
    const money = () => peek(0x571fd4);
    const openTracts = async () => {
      const m = mark();
      await B.request('call', { addr: 0x4587a0, args: [], async: 1 });
      const open = await waitLog(m, /reports: open 32 native/, 15000);
      check(!!open && open.includes(`native ${native ? 1 : 0}`), `tracts: opened (${open || 'no log'})`);
      await sleep(2500);
      return m;
    };
    const gone = async (what) => {
      if (native) check(!!await waitLog(m,/reports: closed 32/,8000), `tracts: ${what} closes the page before F1`);
      console.log(`tracts diagnostic ${what}: cash ${await money()}; ` + logLines().slice(m).filter(l=>/reports: (click|closed)/.test(l)).join(' | '));
      let m2 = mark();
      await sleep(2500);
      await B.request('key', { name: 'F1' });
      let o = await waitLog(m2, /reports: open 2 native/, 6000);
      if (!o) {   // the key can arrive while golf draws the page it came back to: once more
        await B.request('key', { name: 'F1' });
        o = await waitLog(m2, /reports: open 2 native/, 6000);
      }
      check(!!o, `tracts: ${what}: the screen is gone, F1 opens the course report`);
      if (!o) console.log('debug: ' + logLines().slice(m - 30).filter((l) => /reports: (open|closed|click|layout)|dialogs:/.test(l)).slice(-8).join(' | '));
      await sleep(800);
      await B.request('key', { name: 'Escape' });
      await sleep(1000);
    };
    // 1: Esc
    let m = await openTracts();
    await shot(`tracts_${native ? 'native' : 'original'}`);
    if (native) {
      const meshes = logLines().slice(m).filter((l) => /map: native mesh mode -1 grid /.test(l));
      check(meshes.length >= 1, 'tracts: native geometry was built from the current course');
    }
    const c0 = await money();
    if (native) {   // the original screen has no Esc of its own; the native one maps it to the check button
      await B.request('key', { name: 'Escape' });
      await gone('Esc');
      check((await money()) === c0, 'tracts: Esc bought nothing');
      m = await openTracts();
    }
    // 2: the no thanks control
    const tractControl = (name) => {
      const line = logLines().filter(l => /reports: layout kind 32 /.test(l)).pop() || '';
      const p = new RegExp(` ${name} (\\d+),(\\d+)`).exec(line), target = /target (\d+)x/.exec(line);
      if (!p || !target) throw new Error('missing native tract control ' + name);
      return [+p[1] * winW / +target[1], +p[2] * winW / +target[1]];
    };
    await wclick(native ? tractControl('decline') : [Math.round(688 * 1.5), Math.round(560 * 1.5)]);
    await gone('no thanks');
    check((await money()) === c0, 'tracts: no thanks bought nothing');
    // 3: tract 1 (the first card; golf's tile at 140,88)
    m = await openTracts();
    await wclick(native ? tractControl('tr.tract0') : [Math.round(140 * 1.5), Math.round(88 * 1.5)]);
    await gone('a tract');
    check((await money()) < c0, `tracts: buying a tract took cash (${c0} -> ${await money()})`);
  }
} catch (e) {
  console.log(`FAIL ${label}: ${e.stack || e.message}`);
  fails++;
} finally {
  fs.mkdirSync(path.join(root,'build/logs'),{recursive:true});
  fs.copyFileSync(inst.log,path.join(root,`build/logs/reports-${label}-runtime.log`));
  await instances.stop(inst.id).catch(() => {});
}
exitCode = fails ? 1 : 0;
process.exit(exitCode);

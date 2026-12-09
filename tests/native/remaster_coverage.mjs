import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Instances } from '../../tools/mcp/simgolf/lib/instances.js';
import { Symbols } from '../../tools/mcp/simgolf/lib/symbols.js';
import { UI } from '../../tools/mcp/simgolf/lib/ui.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const label = process.argv[2] || '1080';
const original = label.includes('original');
const size = label.includes('4k') ? [3840, 2160] : [1920, 1080];
const out = path.join(root, 'build/remaster-coverage', label);
fs.mkdirSync(out, {recursive: true});
const hash = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const save = path.join(root, 'game/Saved Games/Showcase Resort.sve');
const saveHash = hash(save);
const results = [];
function check(ok, text) { results.push({ok: !!ok, text}); console.log(`${ok ? 'ok' : 'FAIL'} ${text}`); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const instances = new Instances(root);
let inst;
try {
  inst = await instances.launch({env: {
    SIMGOLF_DISPLAY: `display=windowed;window=1920x1080;render=${size[0]}x${size[1]};vsync=0;fps=60`,
    SIMGOLF_DIALOGS: 'frosted_mint', SIMGOLF_REPORTS: original ? 'original' : 'frosted_mint',
    SIMGOLF_REPORTS_LOG: '1', SIMGOLF_ART_DEFAULT: 'upscaled', SIMGOLF_DIALOGS_LOG: '1',
  }});
  const B = inst.bridge;
  const peek = async (addr, type = 'i32') => (await B.request('peek', {addr, type})).value;
  const log = () => fs.readFileSync(inst.log, 'utf8');
  const shot = async name => instances.screenshot(inst, path.join(out, name + '.png'), 2, true);
  async function until(fn, message, timeout = 15000) {
    const start = Date.now();
    while (!await fn()) { if (Date.now() - start > timeout) throw Error(message); await sleep(100); }
  }
  function layout() {
    const line = log().split(/\r?\n/).filter(l => /reports: layout kind 37 /.test(l)).pop();
    if (!line) return {};
    return Object.fromEntries([...line.matchAll(/ (mode\d|hole\d+|close|next|previous) (\d+),(\d+)/g)].map(m => [m[1], [+m[2] * 1920 / size[0], +m[3] * 1080 / size[1]]]));
  }
  async function click(p, button) {
    if (!p) throw Error('missing native control');
    const [x, y] = p.map(Math.round);
    await B.request('wmove', {x, y}); await sleep(150);
    await B.request('wclick', {x, y, ...(button ? {button} : {})});
  }
  await instances.waitTitle(inst);
  const ui = new UI(inst, new Symbols(path.join(root, 'data/symbols.json')));
  check(!!await ui.load(save), 'loaded copied showcase save');
  const flags = await peek(0x59e7b8);
  await B.request('poke', {addr: 0x59e7b8, type: 'i32', value: flags | 4});
  await sleep(700);
  const symbols = new Symbols(path.join(root, 'data/symbols.json'));
  const state = async () => Object.fromEntries(await Promise.all(['money','date','tick'].map(async k => [k, await symbols.read(B, k)])));
  const initial = await state();
  await B.request('poke', {addr: 0x4d20dc, type:'i32', value:-1});
  await B.request('call', {addr:0x456be0, args:[], async:1});
  await until(() => /reports: open 37 native /.test(log()), 'routing did not open');
  check(log().includes(`reports: open 37 native ${original ? 0 : 1}`), 'overview respects modern/original switch');
  await sleep(900); await shot('routing');
  if (!original) {
    check(Object.keys(layout()).filter(k => k.startsWith('mode')).length === 4, 'four native overview tabs');
    const mapLog = /map: native mesh mode -1 grid (\d+)x(\d+) target (\d+)x(\d+) vertices (\d+)/.exec(log());
    check(mapLog && +mapLog[3] >= size[0] * .8 && +mapLog[5] > 0, 'map uses real geometry at output resolution');
    for (const i of [1,2,3,0]) {
      await click(layout()['mode' + i]);
      await until(async () => await peek(0x4d20dc) === i - 1, `mode ${i} did not switch`);
      check(await peek(0x4d20dc) === i - 1, `actual native tab selects overview mode ${i - 1}`);
      await sleep(700); await shot('mode-' + i);
      if (i === 1) {
        const count = /reports: routing staff offset 0 of (\d+)/.exec(log());
        check(!!count,'staff list reports its original bounds');
        if (+count?.[1] > 8) {
          let mark=log().length;
          await click(layout().next);
          await until(()=>/reports: routing staff offset 1 of/.test(log().slice(mark)),'staff scroll down did not apply');
          check(true,'native staff scroll down uses original list handler');
          await shot('staff-scrolled');
          mark=log().length;await click(layout().previous);
          await until(()=>/reports: routing staff offset 0 of/.test(log().slice(mark)),'staff scroll up did not apply');
          check(true,'native staff scroll up returns to first entry');
        }
      }
    }
    const tee = async hole => [await peek(0x575ab0 + hole * 0x208 + 8), await peek(0x575ab0 + hole * 0x208 + 12)];
    const tee2 = await tee(2), tee3 = await tee(3);
    let inputMark = log().length;
    await click(layout().hole2);
    await until(() => /reports: routing selected hole 2/.test(log()), 'hole 2 was not selected');
    await until(() => /reports: routing input idle/.test(log().slice(inputMark)), 'hole 2 input did not finish');
    await click(layout().hole3,'right');
    await until(async () => JSON.stringify(await tee(2)) === JSON.stringify(tee3), 'hole reordering did not apply');
    check(JSON.stringify(await tee(2)) === JSON.stringify(tee3) && JSON.stringify(await tee(3)) === JSON.stringify(tee2), 'native left/right clicks reorder actual hole records');
    await shot('routing-after-reorder');
    // Undo through the same original handler, leaving the disposable course in its starting order.
    const selectionMark = log().length;
    await click(layout().hole3);
    await until(() => /reports: routing selected hole 3/.test(log().slice(selectionMark)), 'hole 3 was not selected');
    await until(() => /reports: routing input idle/.test(log().slice(selectionMark)), 'hole 3 input did not finish');
    await click(layout().hole2,'right');
    await until(async () => JSON.stringify(await tee(2)) === JSON.stringify(tee2), 'hole reordering did not reverse');
    console.log('routing reversal', JSON.stringify({tee2,tee3,after2:await tee(2),after3:await tee(3)}));
    check(JSON.stringify(await tee(2)) === JSON.stringify(tee2) && JSON.stringify(await tee(3)) === JSON.stringify(tee3), 'native routing change can be reversed');
    await click(layout().close);
    await until(() => /reports: closed 37/.test(log()), 'native close did not return');
    check(true, 'native Close returns from overview');
  } else { await B.request('key', {name:'Escape'}); await sleep(600); }
  check(JSON.stringify(await state()) === JSON.stringify(initial), 'overview preserves paused money, date and clock');
  await shot('course-after-routing');
  // The direct call exercises the real modal and its parent/nested-map hooks.
  // It does not establish the natural year-end trigger.
  await B.request('call', {addr:0x4587a0, args:[], async:1});
  await until(() => /reports: open 32 native /.test(log()), 'land sale did not open');
  await sleep(1200); await shot('land-sale');
  if (!original) check(/map: native mesh mode -1/.test(log()), 'land sale uses native map geometry');
  if (original) await B.request('click', {x:688,y:560});
  else await B.request('key', {name:'Escape'});
  await sleep(900);
  check(JSON.stringify(await state()) === JSON.stringify(initial), 'leaving land sale preserves paused game state');
  if (!original) {
    await B.request('poke', {addr:0x582cd0,type:'u8',value:0x20});
    await B.request('poke', {addr:0x582d6e,type:'i16',value:0});
    await B.request('call', {addr:0x4385d0,args:[0,0x98],async:1});
    await until(() => /reports: layout kind 30 /.test(log()), 'profile did not open');
    const faceControl = () => {
      const line=log().split(/\r?\n/).filter(l=>/reports: layout kind 30 /.test(l)).pop();
      const match=/ look0 (\d+),(\d+)/.exec(line||'');
      return match ? [+match[1]*1920/size[0],+match[2]*1080/size[1]] : null;
    };
    await click(faceControl());
    await until(() => /faces: native open/.test(log()), 'native face picker did not open from profile');
    await sleep(600); await shot('faces');
    const faceLayout = () => {
      const line=log().split(/\r?\n/).filter(l=>/faces: layout/.test(l)).pop();
      return Object.fromEntries([...line.matchAll(/ (tile\d|previous|next|cancel) (\d+),(\d+)/g)].map(m=>[m[1],[+m[2]*1920/size[0],+m[3]*1080/size[1]]]));
    };
    const faceBefore = await peek(0x4d60aa,'u8');
    if (await peek(0x59b76c) > 10) {
      await click(faceLayout().next);
      await until(() => /faces: native page 1/.test(log()), 'face next page did not open');
      check(true,'face catalogue Next uses native control');
      await sleep(350); await shot('faces-next');
      await click(faceLayout().previous);
      await until(() => log().lastIndexOf('faces: native page 0') > log().lastIndexOf('faces: native page 1'), 'face previous page did not open');
      check(true,'face catalogue Previous uses native control');
    }
    await B.request('key',{name:'Escape'});
    await until(() => /faces: native result -1/.test(log()), 'face picker Escape did not cancel');
    check(await peek(0x4d60aa,'u8') === faceBefore,'face cancellation preserves appearance');
    await sleep(400); await shot('profile-after-face-cancel');
    const faceMark = log().length;
    await click(faceControl());
    await until(() => /faces: native open/.test(log().slice(faceMark)), 'face picker did not reopen');
    await sleep(350);
    await click(faceLayout().tile1);
    await until(() => /faces: native result 1/.test(log().slice(faceMark)), 'face selection not applied');
    await sleep(400);
    check(await peek(0x4d60aa,'u8') === 1,'native face choice returns through original profile handler');
    await shot('profile-after-face-choice');
    const outfit = /reports: outfit visible (\d+) transparent (\d+)/.exec(log());
    check(outfit && +outfit[1]>0 && +outfit[2]>0, 'outfit preview retains sprites and removes its original backdrop');
    const profileControl = name => {
      const line=log().split(/\r?\n/).filter(l=>/reports: layout kind 30 /.test(l)).pop();
      const m=new RegExp(` ${name} (\\d+),(\\d+)`).exec(line||'');
      return m ? [+m[1]*1920/size[0],+m[2]*1080/size[1]] : null;
    };
    for (const name of ['name','row0','saytext0']) {
      const mark=log().length;
      await click(profileControl(name));
      await until(()=>/dialogs: open (entry|document|menu)/.test(log().slice(mark)), 'nested '+name+' did not open');
      await sleep(350);await shot('profile-nested-'+name);
      await B.request('key',{name:'Escape'});
      await until(()=>/dialogs: closed/.test(log().slice(mark)), 'nested '+name+' did not close');
      await sleep(350);await shot('profile-return-'+name);
      check(true, 'native profile retains parent beneath nested '+name);
    }
    await B.request('key',{name:'Escape'});await sleep(700);
  }
  check(hash(save) === saveHash, 'source save unchanged');
  fs.copyFileSync(inst.log, path.join(out, 'golf.log'));
} catch (e) { check(false, e.stack || String(e)); }
finally {
  if (inst) { if(fs.existsSync(inst.log))fs.copyFileSync(inst.log,path.join(out,'golf.log')); const stopped = await instances.stop(inst.id); check(stopped.exit === 0, 'owned hidden muted game exits zero'); }
  fs.writeFileSync(path.join(out, 'receipt.json'), JSON.stringify({label, size, original, exe_sha256:hash(path.join(root,'build/native/golf.exe')), results}, null, 2));
}
console.log(`remaster coverage: ${results.filter(r=>r.ok).length}/${results.length} passed`);
process.exitCode = results.some(r=>!r.ok) ? 1 : 0;

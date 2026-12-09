// Isolated, hidden, muted task-96 regressions. No writes to supplied game data.
// node tests/native/frontend_regressions.mjs <native|original> [1080|4k]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { Instances } from '../../tools/mcp/simgolf/lib/instances.js';
import { Symbols } from '../../tools/mcp/simgolf/lib/symbols.js';
import { UI } from '../../tools/mcp/simgolf/lib/ui.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const mode = process.argv[2] || 'native', resolution = process.argv[3] || '1080';
const out = path.join(root, 'evidence/task-96', `${mode}-${resolution}`);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const active = execFileSync('powershell.exe', ['-NoProfile', '-Command', '@(Get-Process golf -ErrorAction SilentlyContinue).Count'], {encoding:'utf8', windowsHide:true}).trim();
if (Number(active)) { console.log('NOT_RUN: another golf process is running'); process.exit(3); }
fs.mkdirSync(out, {recursive:true});
const instances = new Instances(root);
let inst, checks = 0, failed = false;
const messages = [];
const say = s => { console.log(s); messages.push(s); };
const check = (yes, why) => { checks++; say(`${yes ? 'ok' : 'FAIL'} ${why}`); if (!yes) throw new Error(why); };
const timeout = setTimeout(async () => { say('FAIL 570-second timeout'); await instances.stopAll(); process.exit(1); }, 570000);
try {
  inst = await instances.launch({env: {
    SIMGOLF_FRONTEND: mode === 'original' ? 'original' : 'frosted_mint', SIMGOLF_FRONTEND_LOG:'1',
    SIMGOLF_REPORTS_LOG:'1', SIMGOLF_DIALOGS:'frosted_mint', SIMGOLF_PRO_SETUP:'original',
    SIMGOLF_SEED:'12345', SIMGOLF_DISPLAY:`display=windowed;window=1920x1080${resolution === '4k' ? ';render=3840x2160' : ''}`,
  }});
  const B = inst.bridge;
  const symbols = new Symbols(path.join(root, 'data/symbols.json')), ui = new UI(inst, symbols);
  const lines = () => fs.readFileSync(inst.log, 'utf8').split(/\r?\n/);
  const mark = () => Math.max(0, lines().length - 1);
  async function waitFor(fn, ms = 15000) {
    const end = Date.now() + ms;
    while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(150); }
    return null;
  }
  const waitLog = (from, re, ms) => waitFor(() => lines().slice(from).find(l => re.test(l)), ms);
  function layout(screen, from = 0) {
    const l = lines().slice(from).filter(l => l.startsWith(`frontend: layout screen ${screen} `)).pop();
    if (!l) return null;
    const k = 1920 / Number(/target (\d+)x/.exec(l)[1]), result = {};
    for (const m of l.matchAll(/ ([a-z]+\d*) (-?\d+),(-?\d+)/g)) result[m[1]] = [Math.round(+m[2] * k), Math.round(+m[3] * k)];
    return result;
  }
  const waitLayout = (screen, from = 0) => waitFor(() => layout(screen, from));
  async function click(p) { check(!!p, 'control has a visible layout target'); await B.request('wmove',{x:p[0],y:p[1]}); await sleep(250); await B.request('wclick',{x:p[0],y:p[1]}); }
  const key = name => B.request('key',{name});
  const peek = addr => B.request('peek',{addr,type:'i32'}).then(r => r.value);
  const shot = name => instances.screenshot(inst, path.join(out, `${name}.png`), 3, true);
  await instances.waitTitle(inst);
  check(true, `hidden ${mode} title reached`);
  if (mode !== 'original') {
    for (const action of ['back','stray','escape']) {
      let m = mark(); await click((await waitLayout(1)).btn2);
      const themeLayout = await waitLayout(6,m); check(!!themeLayout, 'theme picker opened');
      const st = await waitLog(m,/frontend: state theme rows /);
      const selected = Number(/sel (-?\d+)/.exec(st)[1]);
      const index = selected === 0 ? 1 : 0;
      m = mark(); await click(themeLayout[`row${index}`]);
      const picked = await waitLog(m,new RegExp(`frontend: state theme rows \\d+ sel ${index} "`));
      check(!!picked, 'new theme row selected');
      const name = /"(.*)"/.exec(picked)[1];
      if (action === 'stray') {
        m = mark(); await key('a'); await sleep(1300);
        check(!lines().slice(m).some(l => /frontend: screen 1$/.test(l)), 'stray keyboard input stays in picker');
        await shot('theme-stray');
      }
      m = mark();
      if (action === 'escape') await key('Escape'); else await click(layout(6).back);
      check(!!(await waitLayout(1,m)), `${action} returns to title`);
      const title = await waitLog(m,/frontend: state title theme "/);
      check(title && /"(.*)"/.exec(title)[1] === name, `${action} keeps selected theme ${name}`);
      await shot(`theme-${action}-retained`);
    }
    // Use real remastered controls to enter an actual course.
    let m = mark(); await click((await waitLayout(1)).btn4);
    let world = await waitLayout(3,m); check(!!world, 'sandbox property picker opens');
    m = mark(); await click(world.row0); await sleep(1200);
    world = await waitLayout(3,m); check(!!world?.ok, 'selected property offers Build here');
    await click(world.ok); await ui.waitCourse(120000);
  } else {
    await ui.newGame('sandbox');
  }
  // Dismiss the new-course clubhouse instruction before testing modal navigation.
  await key('Return'); await sleep(1800);
  for (let pass = 0; pass < 2; pass++) {
    let m = mark(); await key('F6');
    check(!!(await waitLog(m,/frontend: world opened in_game 1/,10000)), `F6 opens in-game world map, pass ${pass+1}`);
    await sleep(800);
    await shot(`map-${pass}-open`);
    await key('Escape');
    check(!!(await waitLog(m,/frontend: world closed/,10000)), 'world modal actually exits');
    check(!!(await waitFor(async () => (await peek(0x569498)) === 0,10000)), `map Escape returns to course, pass ${pass+1}`);
    m = mark(); await key('F8');
    check(!!(await waitLog(m,/reports: open 5 native 1/,10000)), `F8 opens shortcuts after map, pass ${pass+1}`);
    await shot(`shortcuts-${pass}`);
    m = mark(); await key('Escape');
    check(!!(await waitLog(m,/reports: closed 5/,10000)), 'shortcuts closes with Escape');
  }
  check(!lines().some(l => /crash|exception|FATAL/i.test(l)), 'no game crash reported');
} catch(e) {
  failed = true; say(`FAIL ${e.stack || e}`);
} finally {
  clearTimeout(timeout);
  if (inst) { await instances.stop(inst.id); fs.copyFileSync(inst.log,path.join(out,'game.log')); }
  say(`frontend regressions: ${checks} checks, ${failed ? 'FAIL' : 'PASS'}`);
  fs.writeFileSync(path.join(out,'result.txt'),messages.join('\n')+'\n');
}
process.exit(failed ? 1 : 0);

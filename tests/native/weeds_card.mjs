// task-112 item 5: the weed card. Showcase Resort with every turf zone cleared, HD art, hidden desktop, muted.
//   - a "hud: weeds hole N" line appears (uncovered weedy tiles on a hole),
//   - the card with its button is on screen (shot weeds_card.png),
//   - the same hole never gets a second card in the same game month ("month" in the log line),
//   - the button opens People > Staff ("hud: show staff", then dock mode 2..4 and the staff page).
//   node tests/native/weeds_card.mjs <label> <shots-dir>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const lib = (f) => import(pathToFileURL(path.join(root, 'tools/mcp/simgolf/lib', f)).href);
const { Instances } = await lib('instances.js');
const { Symbols } = await lib('symbols.js');
const { UI } = await lib('ui.js');
const { bmpToPng } = await lib('png.js');
const [label, shotsDir] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}: ${what}`); if (!ok) fails++; };
fs.mkdirSync(shotsDir, { recursive: true });
const ART = process.env.SIMGOLF_ART_DIR || 'F:/dev/simgolf/art_local/upscaled';
const instances = new Instances(root);
const inst = await instances.launch({ env: { SIMGOLF_DISPLAY: `display=windowed;window=1920x1080;art_dir=${ART};art=upscaled` } });
const B = inst.bridge;
try {
  await instances.waitTitle(inst);
  await new UI(inst, new Symbols(path.join(root, 'data', 'symbols.json'))).load(path.join(root, 'game', 'Saved Games', 'Showcase Resort.sve'));
  const lines = () => fs.readFileSync(inst.log, 'utf8').split(/\r?\n/);
  const shot = async (name) => {
    const bmp = path.resolve(shotsDir, name + '.bmp').split(String.fromCharCode(92)).join('/');
    await B.request('hdshot', { path: bmp });
    fs.writeFileSync(path.join(shotsDir, name + '.png'), bmpToPng(fs.readFileSync(bmp)));
    fs.rmSync(bmp);
  };
  await sleep(4000);
  const before = lines().filter((l) => /hud: weeds hole/.test(l)).length;
  console.log(`${label}: cards before clearing zones: ${before}`);
  const staff=await B.request('staff'), clearMark=lines().length;
  for (let r = 0; r < staff.capacity; r++) {
    await B.request('poke', { addr: staff.base + r * staff.stride + 0x10, type: 'u8', value: 255 });
    await B.request('poke', { addr: staff.base + r * staff.stride + 0x11, type: 'u8', value: 255 });
  }
  const t0 = Date.now();
  let hit = null;
  while (!hit && Date.now() - t0 < 30000) { hit = lines().find((l, i) => i >= clearMark && /hud: weeds hole/.test(l)); await sleep(300); }
  check(!!hit, `a weed card is posted once the technicians cover nothing: ${hit || '(none)'}`);
  await sleep(1200);
  await shot('weeds_card');
  // the button on the card: People > Staff
  const m0 = lines().length;
  await B.request('wclick', { x: 1632, y: 135 });
  await sleep(4000);
  const st = lines().slice(m0).filter((l) => /hud: (show staff|state)/.test(l));
  const dock = (await B.request('peek', { addr: 0x567afc, type: 'i32' })).value;
  const emp = (await B.request('peek', { addr: 0x561254, type: 'i32' })).value;
  check(dock >= 2 && dock <= 4 && emp !== 0, `People tray is open on its Staff page (dock ${dock}, staff overlay ${emp})`);
  await sleep(1500);
  await shot('weeds_staff');
  // let a couple of in-game months pass: no hole twice in one month
  await B.request('speed', { speed: 10 });
  await sleep(45000);
  await B.request('speed', { speed: 1 });
  const cards = lines().filter((l) => /hud: weeds hole/.test(l)).map((l) => /hole (\d+): .* month (\S+)/.exec(l)).filter(Boolean).map((m) => `${m[1]}@${m[2]}`);
  check(new Set(cards).size === cards.length, `never two cards for a hole in one month (${cards.length} cards: ${cards.join(' ')})`);
  // the button: find it from the card's place (top right under the stats cluster)
  await sleep(500);
  check(lines().slice(m0).some((l) => /hud: show staff/.test(l)), 'the card button ran "show staff"');
  console.log('log:', lines().filter((l) => /hud: (weeds|show staff|message)/.test(l)).slice(-6).join(' | '));
} catch (e) {
  console.log('error: ' + (e.stack || e));
  fails++;
} finally {
  await instances.stopAll();
}
process.exit(fails ? 1 : 0);

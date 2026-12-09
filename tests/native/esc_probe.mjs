// one Esc on the course, prints the hud: esc lines of golf.log (task-112 debugging)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const lib = (f) => import(pathToFileURL(path.join(root, 'tools/mcp/simgolf/lib', f)).href);
const { Instances } = await lib('instances.js');
const { Symbols } = await lib('symbols.js');
const { UI } = await lib('ui.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const instances = new Instances(root);
const inst = await instances.launch({ env: { SIMGOLF_DISPLAY: 'display=windowed;window=1920x1080' } });
try {
  await instances.waitTitle(inst);
  await new UI(inst, new Symbols(path.join(root, 'data', 'symbols.json'))).load(path.join(root, 'game', 'Saved Games', 'Showcase Resort.sve'));
  await sleep(5000);
  for (let i = 0; i < 3; i++) { await inst.bridge.request('key', { name: 'Escape' }); await sleep(2500); }
  console.log(fs.readFileSync(inst.log, 'utf8').split(/\r?\n/).filter((l) => /hud: (esc|tray|bar)/.test(l)).join('\n'));
} finally { await instances.stopAll(); }

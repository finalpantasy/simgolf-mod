import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const lib = (f) => import(pathToFileURL(path.join(root, 'tools/mcp/simgolf/lib', f)).href);
const { Instances } = await lib('instances.js');
const { Symbols } = await lib('symbols.js');
const { UI } = await lib('ui.js');
const instances = new Instances(root);
const inst = await instances.launch({ env: { SIMGOLF_DISPLAY: 'display=windowed;window=1280x720' } });
try {
  await instances.waitTitle(inst);
  await new UI(inst, new Symbols(path.join(root, 'data', 'symbols.json'))).load(path.join(root, 'game', 'Saved Games', 'Showcase Resort.sve'));
  const v = (await inst.bridge.request('peek', { addr: 0x53caf0, type: 'u16', count: 2500, stride: 2 })).value;
  const h = {};
  v.forEach((x, i) => { if (x & 0x800) { const k = 'hole' + (x & 0x1f) + ' flags' + (x & ~0x1f).toString(16); h[k] = (h[k] || 0) + 1; } });
  console.log(JSON.stringify(h));
  const emp = [];
  for (let r = 0; r < 64; r++) {
    const b = (await inst.bridge.request('peek', { addr: 0x585850 + r * 0x4c + 0x10, type: 'u8', count: 4, stride: 1 })).value;
    if (b[2] || b[3]) emp.push(r + ':' + b.join(','));
  }
  console.log('emp zone,state,job bytes:', emp.join(' '));
} finally { await instances.stopAll(); }

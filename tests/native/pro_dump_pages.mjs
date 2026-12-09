// Card task-102c helper: one hidden, muted game opens the pro profile (career start) and saves golf's own screen pages
// (SIMGOLF_REPORTS_DUMP=pages: rp_page<N>.bmp in the game's folder), to find where golf draws what on its old page.
import { connect } from '../../tools/mcp/simgolf/lib/client.js';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const c = await connect();
try {
  const h = (await c.call('launch', { mods: '[ui]\nfrontend=original\n',
    env: { SIMGOLF_DIALOGS: 'frosted_mint', SIMGOLF_PRO_SETUP: 'start', SIMGOLF_REPORTS_LOG: '1', SIMGOLF_REPORTS_DUMP: 'pages', SIMGOLF_ART_DEFAULT: 'hd' } })).json.instance;
  await sleep(3000);
  await c.call('new_game', { instance: h, mode: 'standard', difficulty: 'hard' }, { allowError: true });
  for (let i = 0; i < 60; i++) { if (/reports: layout kind 30 /.test((await c.call('logs', { instance: h, lines: 400 })).text)) break; await sleep(1000); }
  await sleep(3000);
  console.log((await c.call('logs', { instance: h, lines: 400, grep: 'picture|layout kind 30' })).text.slice(0, 600));
} finally {
  await c.call('stop', { instance: 'all' }, { allowError: true });
  await c.close();
}

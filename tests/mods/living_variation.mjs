// Natural accelerated rounds, with no trait, score, shot or actor-memory edits.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const instances=new Instances(root),symbols=new Symbols(path.join(root,'data/symbols.json'));
let latest;
try {
  const inst=await instances.launch({gameDir:path.join(root,'build/native_run/game'),env:{
    SIMGOLF_FRONTEND:'original',SIMGOLF_DIALOGS:'original',SIMGOLF_DISPLAY:'display=windowed;window=1280x720;render=1280x720;vsync=0;fps=240'}});
  await instances.waitTitle(inst);const ui=new UI(inst,symbols),B=inst.bridge;
  await ui.load(path.join(root,'build/native_run/game/Saved Games/Showcase Resort.sve'));
  await B.request('speed',{speed:1000,turbo:1});
  let start=await symbols.read(B,'tick'),end=start;
  for(let n=0;n<12;n++){
    await B.request('step',{frames:1000},45000);
    latest=(await B.request('living_club')).club;end=await symbols.read(B,'tick');
    console.log(`natural rounds: ${n+1} batches, ${end-start} actual ticks, ${latest.people.length} identities, max visits ${Math.max(...latest.people.map(p=>p.visits))}`);
    if(latest.people.some(p=>p.visits>=2))break;
    await B.request('key',{name:'Escape'});
  }
  assert.ok(end>start,'actual simulation time advanced');
  assert.ok(latest.people.some(p=>p.visits>=2),'a golfer actually returned for another visit');
  assert.ok(latest.people.some(p=>p.rounds>0),'a real visit ended');
  assert.ok(latest.people.some(p=>p.journal.filter(Boolean).length>1),'real play accumulated diary history');
  fs.writeFileSync(path.join(root,'build/evidence/living-club/natural-return-visits.json'),JSON.stringify({start,end,club:latest},null,2));
  console.log('Living Club natural return visits: PASS');
} finally {await instances.stopAll();}

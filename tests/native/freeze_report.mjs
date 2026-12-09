// Issue 69: a freeze (picture stopped, music playing) left no record, so a player could send nothing useful.
// The host's watchdog writes golf.log.freeze.txt when the game thread stops yielding. Run 1 stalls the game
// thread once for 30 s (SIMGOLF_TEST_STALL_MS) and needs a complete report while the game keeps running;
// run 2 is the control: 40 s of normal running must write no report. SIMGOLF_FREEZE_EXE runs another
// golf.exe (the negative control: a build without the watchdog writes no report), SIMGOLF_FREEZE_GAME another game folder. Hidden desktop, muted.
import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
const root=process.cwd(),games=new Instances(root),wait=ms=>new Promise(r=>setTimeout(r,ms));
const exe=process.env.SIMGOLF_FREEZE_EXE||undefined,gameDir=process.env.SIMGOLF_FREEZE_GAME||undefined;
async function run(stall,ms){
 let game;
 try{
  game=await games.launch({exe,gameDir,mods:'[ui]\nfrontend=original\n',env:{SIMGOLF_FRONTEND:'original',SIMGOLF_DIALOGS:'original',SIMGOLF_TEST_STALL_MS:stall}});
  await games.waitTitle(game);
  const report=game.log+'.freeze.txt',until=Date.now()+ms;
  while(Date.now()<until&&!(stall&&fs.existsSync(report)&&/^game 15:/m.test(fs.readFileSync(report,'utf8'))))await wait(1000);
  if(stall)await wait(15000);   // the stall ends: the game must answer again
  const alive=await game.bridge.request('ping').then(()=>true,()=>false);
  return {alive,log:fs.readFileSync(game.log,'utf8'),report:fs.existsSync(report)?fs.readFileSync(report,'utf8'):null};
 }finally{await games.stopAll();}
}
const stalled=await run('30000',75000);
assert.ok(stalled.report,'a stalled game thread writes golf.log.freeze.txt');
assert.match(stalled.report,/^EIP [0-9a-f]{8} ESP /m,'the report has the game thread registers');
assert.match(stalled.report,/^stack [0-9a-f]{8}:/m,'the report has the game thread stack');
assert.match(stalled.report,/^module [0-9a-f]{8} size [0-9a-f]{8} golf\.exe/im,'the report lists modules');
assert.match(stalled.report,/^freeze: the game thread made no progress for 20 s/m,'the report says what froze');
assert.equal((stalled.report.match(/^game +\d+: [0-9a-f]{8}/gm)||[]).length,16,'16 samples of the game thread');
assert.match(stalled.log,/^freeze: the game thread made no progress for 20 s; details in .*golf\.log\.freeze\.txt/m,'golf.log names the report');
assert.ok(stalled.alive,'the game keeps running after the report');
const normal=await run('',40000);
assert.equal(normal.report,null,'a normally running game writes no report');
assert.doesNotMatch(normal.log,/^freeze:/m,'a normally running game logs no freeze');
assert.ok(normal.alive);
console.log('PASS freeze report: stalled game thread recorded with 16 samples; normal run writes nothing');

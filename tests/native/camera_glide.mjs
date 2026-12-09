// Actual Controls clicks, persistence and reset, using only owned hidden games.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Instances } from '../../tools/mcp/simgolf/lib/instances.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const out = path.resolve(root, process.argv[2] || 'build/glide-options');
fs.mkdirSync(out, {recursive:true});
// Preserve other chats' stale instance folders.
class OwnedInstances extends Instances { sweep() {} }
const instances = new OwnedInstances(root);
let checks = 0;
const sleep = ms => new Promise(r=>setTimeout(r,ms));
const check = (value, msg) => {if(!value)throw Error(msg);++checks;console.log('ok   '+msg);};
const options = path.join(out,'options.ini');
let inst;
const launch = async render => {
 inst = await instances.launch({exe:'build/native/golf-responsive.exe',gameDir:path.join(root,'build/reversal-final-game'),
  env:{SIMGOLF_FRONTEND:'original',SIMGOLF_OPTIONS_LOG:'1',SIMGOLF_OPTIONS_FILE:options,
       SIMGOLF_DISPLAY:`render=${render};window=1920x1080;display=windowed;fps=60;vsync=0`}});
 await instances.waitTitle(inst);
 await inst.bridge.request('key',{name:'F12'});
};
const layout = async tab => {
 const until=Date.now()+30000;
 while(Date.now()<until){
  const text=fs.readFileSync(inst.log,'utf8');
  const line=text.split(/\r?\n/).filter(l=>l.startsWith(`options: layout tab ${tab} `)&&l.endsWith(' end')).pop();
  if(line){const size=/target (\d+)x(\d+)/.exec(line);const k=1920/+size[1];const points={};
   for(const m of line.matchAll(/ ([a-z]+\d*(?:s\d+)?) (-?\d+),(-?\d+)/g))points[m[1]]=[Math.round(+m[2]*k),Math.round(+m[3]*k)];
   return points;}
  await sleep(200);
 }throw Error('options layout timeout');
};
const click = async p => {check(!!p,'control has a visible click target');await inst.bridge.request('wmove',{x:p[0],y:p[1]});await sleep(100);await inst.bridge.request('wclick',{x:p[0],y:p[1]});await sleep(1200);};
const value = async n => {
 const until=Date.now()+10000;
 while(Date.now()<until){if(fs.existsSync(options)&&new RegExp(`glide=${n}(?:\\r?\\n|$)`).test(fs.readFileSync(options,'utf8')))return true;await sleep(100);}return false;
};
const controls = async () => {const initial=await layout(0);await click(initial.tab2);await sleep(1500);const c=await layout(2);check(!!c.row2s0,'Camera glide is visible in Controls');return c;};
const stop = async label => {fs.copyFileSync(inst.log,path.join(out,label+'.log'));const result=await instances.stop(inst.id);check(result.exit===0,'owned game exits cleanly');inst=null;};
try {
 await launch('1920x1080');let c=await controls();
 await instances.screenshot(inst,path.join(out,'off-1080.png'),2,true);
 await click(c.row2s0);check(await value(1),'default Off switches to On and saves camera.glide=1');
 await instances.screenshot(inst,path.join(out,'on-1080.png'),2,true);await stop('first');
 await launch('3840x2160');c=await controls();
 await instances.screenshot(inst,path.join(out,'persisted-on-4k.png'),2,true);
 await click(c.row2s0);check(await value(0),'On survives restart and switches back to Off');
 await click(c.row2s0);check(await value(1),'glide can be enabled again');
 await click(c.reset);check(await value(0),'Reset Controls restores responsive dragging');
 await instances.screenshot(inst,path.join(out,'reset-off-4k.png'),2,true);await stop('restart');
 fs.writeFileSync(path.join(out,'result.json'),JSON.stringify({pass:true,checks},null,2));console.log(`PASS camera glide UI: ${checks} checks`);
} catch(e){console.error(e.stack);fs.writeFileSync(path.join(out,'result.json'),JSON.stringify({pass:false,checks,error:String(e)},null,2));process.exitCode=1;}
finally {await instances.stopAll();}

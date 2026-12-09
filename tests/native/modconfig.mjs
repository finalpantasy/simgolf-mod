import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
let hasSearch=false;
const root=process.cwd(), out=path.resolve(process.env.SIMGOLF_CONFIG_OUT || path.join(root,'build/mod-config-native')); fs.mkdirSync(out,{recursive:true});
const courseSave=process.env.SIMGOLF_TEST_SAVE;
assert.ok(courseSave && fs.existsSync(courseSave),'SIMGOLF_TEST_SAVE must name an existing read-only source save');
const width=Number(process.argv[2]||1920), height=width===3840?2160:1080;
const options=path.join(out,`options-${width}.ini`), mods=path.join(out,`mods-${width}`);
fs.cpSync(path.join(root,'mods'),mods,{recursive:true});
fs.writeFileSync(options,'[ui]\ntag_opacity=0.713\n[audio]\nmaster=37\n');
const instances=new Instances(root);
let checks=0;
const check=(ok,what)=>{assert.ok(ok,what);checks++;console.log('ok '+what)};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let inst;
try {
 inst=await instances.launch({exe:process.env.SIMGOLF_TEST_EXE,gameDir:path.join(root,'build/native_run/game'),env:{SIMGOLF_DISPLAY:`display=windowed;window=${width}x${height};render=${width}x${height};fps=30`,SIMGOLF_FRONTEND:'frosted_mint',SIMGOLF_DIALOGS:'frosted_mint',SIMGOLF_MODS_LOG:'1',SIMGOLF_FRONTEND_LOG:'1',SIMGOLF_OPTIONS_FILE:options,SIMGOLF_MODS_DIR:mods,SIMGOLF_NO_SHELL:'1'}});
 await instances.waitTitle(inst);
 const B=inst.bridge;
 const lines=()=>fs.readFileSync(inst.log,'utf8').split(/\r?\n/);
 async function wait(pred,ms=12000){let t=Date.now();while(Date.now()-t<ms){let v=pred();if(v)return v;await sleep(150)}throw Error('Timed out waiting for UI evidence')}
 const click=async xy=>{assert.ok(xy,'control exists');await B.request('wmove',{x:xy[0],y:xy[1]});await sleep(180);await B.request('wclick',{x:xy[0],y:xy[1]});await sleep(850)};
 const key=async name=>{await B.request('key',{name});await sleep(60)};
 function layout(){const l=lines().filter(l=>l.startsWith('modsui: layout')&&l.endsWith(' end')).at(-1);if(!l)return null;const t=/target (\d+)x(\d+)/.exec(l);const r={line:l};for(const m of l.matchAll(/ ([a-z_0-9]+) (-?\d+),(-?\d+)/g))r[m[1]]=[Math.round(+m[2]*width/+t[1]),Math.round(+m[3]*height/+t[2])];return r;}
 const fe=await wait(()=>{let l=lines().filter(l=>l.includes('frontend: layout screen 1 ')&&l.includes(' btn7 ')).at(-1);if(!l)return;let t=/target (\d+)x(\d+)/.exec(l),m=/ btn7 (-?\d+),(-?\d+)/.exec(l);return [Math.round(+m[1]*width/+t[1]),Math.round(+m[2]*height/+t[2])];});
 await click(fe); await wait(()=>layout()?.configure);check(true,'Mods opens from the start menu with a Configure button');
 async function select(term,id){if(hasSearch)await key('Escape');hasSearch=true;for(const ch of term)await key(ch);await sleep(850);let l=await wait(()=>{let l=layout();return l?.['row_'+id]?l:null});await click(l['row_'+id]);await wait(()=>layout()?.line.includes('sel '+id+' '));if(id==='ui_golfers'){await B.request('wmove',{x:100,y:100});await sleep(200);await instances.screenshot(inst,path.join(out,`details-${id}-${width}.png`),2,true)}await click(layout().configure);await sleep(900);}
 await select('golfers','ui_golfers');
 let l=await wait(()=>layout()?.setting_ui_golfers?layout():null);
 check(l.line.includes('dirty 0'),'Opening configuration does not change the profile');
 const before=fs.readFileSync(options,'utf8');
 await click(l.setting_ui_golfers); // Original presentation, first option.
 check(lines().some(l=>/modsui: setting ui.golfers = original saved/.test(l)),'A real pointer click saves the chosen value');
 check(fs.readFileSync(options,'utf8').includes('ui_golfers.ui.golfers=original'),'The setting persists under its owning mod');
 check(fs.readFileSync(options,'utf8').includes('master=37'),'Unrelated audio preference is preserved');
 check(fs.readFileSync(options,'utf8').includes('tag_opacity=0.713'),'An untouched custom value is preserved');
 await click(layout().setting_ui_golfers);check(lines().some(l=>/modsui: setting ui.golfers = frosted_mint saved/.test(l)),'The same control returns to the modern display');
 await B.request('wmove',{x:100,y:100});await sleep(300);
 await instances.screenshot(inst,path.join(out,`golfers-${width}.png`),2,true);
 await B.request('wwheel',{x:Math.round(width*0.72),y:Math.round(height*0.5),n:-12});await sleep(900);
 await instances.screenshot(inst,path.join(out,`golfers-scrolled-${width}.png`),2,true);
 check((await B.request('mods_get',{key:'ui.tag_opacity'})).value==='0.713','Scrolling preserves the custom opacity value');
 await select('camera','camera_controls');
 l=await wait(()=>layout()?.setting_camera_drag_button?layout():null);
 await click(l.setting_camera_drag_button);
 check(lines().some(l=>/modsui: setting camera.drag_button = right saved/.test(l)),'Camera configuration writes a real camera preference');
 await instances.screenshot(inst,path.join(out,`camera-${width}.png`),2,true);
 await select('cut content','cut_content');
 check(!layout().setting_camera_drag_button,'A mod without additional controls does not retain the previous controls');
 await instances.screenshot(inst,path.join(out,`no-settings-${width}.png`),2,true);
 // Reopen the screen: saved choices are read from the same running store.
 await key('Escape');await key('Escape');await click(fe);await sleep(1000);
 await wait(()=>layout()?.configure);check(true,'Configuration remains reachable after closing and reopening');
 fs.copyFileSync(inst.log,path.join(out,`native-${width}.log`));
 await key('Escape');
 await instances.stop(inst.id);
 inst=await instances.launch({exe:process.env.SIMGOLF_TEST_EXE,gameDir:path.join(root,'build/native_run/game'),env:{SIMGOLF_DISPLAY:`display=windowed;window=${width}x${height};render=${width}x${height};fps=30`,SIMGOLF_FRONTEND:'original',SIMGOLF_DIALOGS:'frosted_mint',SIMGOLF_MODS_LOG:'1',SIMGOLF_OPTIONS_LOG:'1',SIMGOLF_OPTIONS_FILE:options,SIMGOLF_MODS_DIR:mods,SIMGOLF_NO_SHELL:'1'}});
 await instances.waitTitle(inst);
 check((await inst.bridge.request('mods_get',{key:'camera.drag_button'})).value==='right','The native game restores the saved camera choice after restarting');
 const symbols=new Symbols(path.join(root,'data/symbols.json'));
 const ui=new UI(inst,symbols);
 await ui.load(courseSave);
 await inst.bridge.request('key',{name:'F12'});await sleep(1500);
 const optionsLine=lines().filter(l=>l.startsWith('options: layout')&&l.includes(' mods ')).at(-1);
 check(!!optionsLine,'Options opens over the course');
 const ot=/target (\d+)x(\d+)/.exec(optionsLine), om=/ mods (-?\d+),(-?\d+)/.exec(optionsLine);
 await inst.bridge.request('wclick',{x:Math.round(+om[1]*width/+ot[1]),y:Math.round(+om[2]*height/+ot[2])});await sleep(1500);
 check(lines().some(l=>l.includes('modsui: opened (in a game)')),'Mods opens over a loaded course');
 for(const ch of 'camera'){await inst.bridge.request('key',{name:ch});await sleep(80)}
 await wait(()=>{const l=layout();return l?.row_camera_controls&&!l.row_hd_presentation});
 let inGame=layout();await inst.bridge.request('wclick',{x:inGame.row_camera_controls[0],y:inGame.row_camera_controls[1]});await sleep(900);
 await wait(()=>layout()?.line.includes('sel camera_controls '));
 inGame=layout();await inst.bridge.request('wclick',{x:inGame.configure[0],y:inGame.configure[1]});await sleep(900);
 await wait(()=>layout()?.setting_camera_drag_button);
 check(!!layout().setting_camera_drag_button,'The same native configuration controls are available in a running course');
 const tick=await symbols.read(inst.bridge,'tick');await sleep(1000);
 check((await symbols.read(inst.bridge,'tick'))===tick,'The course stays paused while configuring mods');
 await inst.bridge.request('wmove',{x:100,y:100});await sleep(300);
 await instances.screenshot(inst,path.join(out,`in-game-${width}.png`),2,true);
 fs.copyFileSync(inst.log,path.join(out,`course-${width}.log`));
 console.log(`PASS ${checks} native checks at ${width}x${height}`);
} finally {await instances.stopAll();}


// Issue 85: the weather sound stopped only when the course went away in a 4:3 window. On a wider canvas the
// title screen leaves the last course picture in its margins, the terrain comparison still called that a
// course, and the rain played over the main menu. Runs a real storm, exits to the main menu through the game's
// own Exit dialog, and reads the native mixer's own count of non-silent seconds: it must stop growing.
// SIMGOLF_MENU_SILENCE_SAVE and SIMGOLF_MENU_SILENCE_GAME name a saved course and its game folder (default: the
// runtime-game fixture); SIMGOLF_MENU_SILENCE_EXE runs another golf.exe (the negative control). Hidden desktop, dummy audio driver, no speakers.
import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';import {UI} from '../../tools/mcp/simgolf/lib/ui.js';import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
const root=process.cwd(),out=path.join(root,process.env.SIMGOLF_MENU_SILENCE_OUT||'build/environment-menu-silence');fs.mkdirSync(out,{recursive:true});
const gameDir=process.env.SIMGOLF_MENU_SILENCE_GAME||path.join(root,'build/runtime-game');
const save=process.env.SIMGOLF_MENU_SILENCE_SAVE||path.join(gameDir,'Saved Games/Showcase Resort.sve');
const games=new Instances(root),wait=ms=>new Promise(r=>setTimeout(r,ms)),symbols=new Symbols(path.join(root,'data/symbols.json'));
const mixed=log=>[...fs.readFileSync(log,'utf8').matchAll(/sound: mixed ([\d.]+) s, ([\d.]+) s of it not silent/g)].map(m=>({at:+m[1],loud:+m[2]}));
let game;
try{
 game=await games.launch({waitMs:90000,gameDir,exe:process.env.SIMGOLF_MENU_SILENCE_EXE||undefined,
  mods:'[environment]\nenabled=1\nweather=storm\nrain_strength=1\nsound=1\nweather_volume=70\n[ui]\nfrontend=original\n[audio]\nmusic=0\n',
  env:{SIMGOLF_FRONTEND:'original',SIMGOLF_DIALOGS:'original',SIMGOLF_SEED:'2',SIMGOLF_DISPLAY:'display=windowed;window=1280x720;render=1280x720;fps=60'}});
 const b=game.bridge,ui=new UI(game,symbols);await games.waitTitle(game);
 await ui.load(save);await wait(12000);
 const before=mixed(game.log).at(-1);assert.ok(before&&before.loud>=2,'the storm is audible on the course');
 for(let i=0;i<3;i++){await b.request('key',{name:'Escape'});await wait(2000);}   // tray, tool, then the game menu
 const dy=(await b.request('ping')).ui_dy??0;
 await ui.click(220,536+dy);await wait(2500);   // Exit the Game
 await ui.click(352,92+dy);await wait(1000);    // So long for now: back to the main menu
 await wait(32000);
 const after=mixed(game.log).filter(x=>x.at>before.at);
 assert.ok(after.length>=3,'the mixer keeps reporting after the exit');
 const grown=after.at(-1).loud-after[0].loud;
 assert.ok(grown<1,`weather sound kept playing on the main menu: ${grown.toFixed(1)} s of non-silence in ${(after.at(-1).at-after[0].at).toFixed(0)} s`);
 fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify({before,after,grown},null,2));
 console.log(`PASS weather sound stops on the main menu (${grown.toFixed(1)} s non-silent growth over ${(after.at(-1).at-after[0].at).toFixed(0)} s)`);
}finally{if(game&&fs.existsSync(game.log))fs.copyFileSync(game.log,path.join(out,'game.log'));await games.stopAll();}

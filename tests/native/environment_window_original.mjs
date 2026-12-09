import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';import {UI} from '../../tools/mcp/simgolf/lib/ui.js';import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
const root=process.cwd(),games=new Instances(root),symbols=new Symbols(path.join(root,'data/symbols.json'));let game;
try{
 game=await games.launch({gameDir:path.join(root,'build/runtime-game'),mods:'[environment]\nenabled=0\n',env:{SIMGOLF_DISPLAY:'hd=0;display=windowed;window=800x600',SIMGOLF_FRONTEND:'original',SIMGOLF_DIALOGS:'original'}});
 await games.waitTitle(game);await new UI(game,symbols).newGame('sandbox');await game.bridge.request('move',{x:400,y:300});
 const start=await symbols.read(game.bridge,'tick');await new Promise(r=>setTimeout(r,1500));assert.ok(await symbols.read(game.bridge,'tick')>start);
 const shot=await games.screenshot(game,path.join(root,'build/weather-maximize/original.png'),2,false);assert.equal(shot.png.readUInt32BE(16),800);assert.equal(shot.png.readUInt32BE(20),600);
 await game.bridge.request('quit',{code:0});await new Promise(r=>setTimeout(r,1500));assert.equal((await games.stop(game.id)).exit,0);
 fs.writeFileSync('build/weather-maximize/original-result.txt','PASS original hd=0 display, course creation, simulation advance, 800x600 capture, exit0\n');
}finally{await games.stopAll();}

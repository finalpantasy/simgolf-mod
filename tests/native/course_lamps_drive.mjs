import readline from 'node:readline';import fs from 'node:fs';import path from 'node:path';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
const root=process.cwd(),out=path.join(root,'build/course-lights/native');fs.mkdirSync(out,{recursive:true});
const games=new Instances(root),symbols=new Symbols(path.join(root,'data/symbols.json')),wait=ms=>new Promise(r=>setTimeout(r,ms));let game;
try{
 game=await games.launch({waitMs:90000,gameDir:path.join(root,'build/runtime-game'),mods:'[course_lights]\nenabled=1\n[environment]\nenabled=1\nday_night=0\nhour=0\nweather=clear\nblack_background=1\n[ui]\nhud=frosted_mint\n[art]\nlook=original\ntrees=upscaled\nbuildings=upscaled\npeople=upscaled\n',env:{SIMGOLF_FRONTEND:'original',SIMGOLF_DIALOGS:'original',SIMGOLF_SEED:'2',SIMGOLF_ART_DIR:'F:/dev/simgolf/art_local/upscaled',SIMGOLF_DISPLAY:'render=1920x1080;canvas=auto;window=1280x720;vsync=0;fps=30'}});
 fs.writeFileSync(path.join(out,'instance.txt'),game.dir);const b=game.bridge;
 await games.waitTitle(game);await new UI(game,symbols).newGame('sandbox');await wait(2000);
 await b.request('wclick',{x:24,y:696});await wait(1700);
 await b.request('wclick',{x:50,y:696});await wait(1200);await games.screenshot(game,path.join(out,'course-tray.png'),3,true);
 console.log('READY');for await(const line of readline.createInterface({input:process.stdin,crlfDelay:Infinity})){try{const c=JSON.parse(line);if(c.stop)break;if(c.shot){await games.screenshot(game,path.join(out,c.shot),3,true);console.log('SHOT',c.shot);}else{console.log(JSON.stringify(await b.request(c.cmd,c.args||{})));await wait(c.wait||600);}}catch(e){console.log('ERROR',e.message);}}
 fs.copyFileSync(game.log,path.join(out,'game.log'));
 console.log('Captured',path.join(out,'tray.png'));
}finally{await games.stopAll();}

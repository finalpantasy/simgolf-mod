import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';
import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';
import {UI} from '../../tools/mcp/simgolf/lib/ui.js';
const root=process.cwd(), size=process.argv[2]||'1920x1080';
const binarySha256=createHash('sha256').update(fs.readFileSync('build/native/golf.exe')).digest('hex');
const out=path.resolve('build/popover-review',size);fs.mkdirSync(out,{recursive:true});
const instances=new Instances(root), symbols=new Symbols(path.join(root,'data/symbols.json'));
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); let inst; const receipt={size,binarySha256,stages:[],fixture:'Fresh standard Easy course. Pause and tool globals fixture setup only; original gameTick constructs all captured strings. Actual pointer inputs.'};
try {
 inst=await instances.launch({mods:'[ui]\nfrontend=original\nhud=frosted_mint\nhud_density=jwe\ngolfers=frosted_mint\nfont=plus_jakarta\n',env:{SIMGOLF_DIALOGS:'frosted_mint',SIMGOLF_DISPLAY:`display=windowed;window=${size}`,SIMGOLF_GOLFERS_LOG:'1'}});
 await instances.waitTitle(inst);const ui=new UI(inst,symbols);receipt.course=await ui.newGame('standard','easy');
 const B=inst.bridge;
 const val=async(addr,type='i32')=>(await B.request('peek',{addr,type})).value;
 const flags=await symbols.read(B,'game_flags');await symbols.write(B,'game_flags',flags|4);
 const shot=async name=>{const mark=fs.readFileSync(inst.log).length;await sleep(750);const result=await instances.screenshot(inst,path.join(out,name+'.png'),2,true);const popovers=fs.readFileSync(inst.log).subarray(mark).toString('utf8').split(/\r?\n/).filter(x=>x.startsWith('popovers:'));receipt.stages.push({name,...result,png:undefined,popovers:[...new Set(popovers)]});};
 await sleep(1200);await shot('tutorial-modern');
 await B.request('mods_set',{key:'ui.font',value:'original'});await shot('tutorial-original');
 await B.request('mods_set',{key:'ui.font',value:'plus_jakarta'});await B.request('mods_set',{key:'ui.golfers',value:'original'});await shot('tutorial-golfers-original');
 await B.request('mods_set',{key:'ui.golfers',value:'frosted_mint'});await B.request('mods_set',{key:'ui.bubbles',value:'off'});await shot('tutorial-bubbles-off');
 await B.request('mods_set',{key:'ui.bubbles',value:'brief'});
 // Named tool_building and dock_mode fields, preserving all game price/affordability code.
 await symbols.write(B,'camera_tile_x',25);await symbols.write(B,'camera_tile_y',25);await sleep(1000);
 await symbols.write(B,'dock_mode',1);await symbols.write(B,'tool_building',1);await symbols.write(B,'tool_terrain',-1);
 const [W,H]=size.split('x').map(Number);
 const pxs=await symbols.read(B,'tile_screen_x'),pys=await symbols.read(B,'tile_screen_y');
 for(let tile=0;tile<pxs.length;tile++) {
   const x=pxs[tile],y=pys[tile];
   if(x<200||x>1000||y<180||y>420)continue;
   const cost=await B.request('call',{addr:0x40db90,args:[Math.floor(tile/50),tile%50,1,1]});
   if(cost.result===0xffffffff)continue;
   await B.request('move',{x,y});await sleep(250);receipt.purchaseTarget={tile,x,y,cost};break;
 }
 await shot('buy-bench');
 await B.request('mods_set',{key:'ui.font',value:'original'});await shot('buy-original');
 await B.request('mods_set',{key:'ui.font',value:'plus_jakarta'});
 await symbols.write(B,'tool_building',5);
 for(let tile=0;tile<pxs.length;tile++) {
   const x=pxs[tile],y=pys[tile];if(x<200||x>1000||y<180||y>420)continue;
   const cost=await B.request('call',{addr:0x40db90,args:[Math.floor(tile/50),tile%50,2,5]});
   if(cost.result===0xffffffff)continue;
   await B.request('move',{x,y});await sleep(250);receipt.homeTarget={tile,x,y,cost};break;
 }
 await shot('home-site');
 await symbols.write(B,'tool_building',-1);await symbols.write(B,'tool_terrain',-2);await symbols.write(B,'dock_mode',0);await B.request('move',{x:640,y:360});await shot('sell-remove');
 const xs=await symbols.read(B,'tile_screen_x'),ys=await symbols.read(B,'tile_screen_y');
 receipt.removalProbes=[];
 for(let tile=0;tile<xs.length;tile++) {
   const x=xs[tile],y=ys[tile];
   if(x<120||x>1100||y<120||y>440)continue;
   const call=await B.request('call',{addr:0x40a160,args:[Math.floor(tile/50),tile%50]});
   const text=await B.request('peek',{addr:0x51a068,type:'str',len:512});
   if(!/Remove|Demolish|Reset/.test(String(text.value)))continue;
   await B.request('move',{x,y});await sleep(600);
   receipt.removalProbes.push({tile,x,y,call,text,state:{dock:await symbols.read(B,'dock_mode'),tool:await symbols.read(B,'tool_terrain'),hoverX:await val(0x543d08),hoverY:await val(0x543d0c)}});
   await shot('sell-target');break;
 }
 await symbols.write(B,'tool_terrain',-1);await symbols.write(B,'tool_building',1);
 await B.request('wmove',{x:Math.round(W*.02),y:Math.round(H*.14)});await shot('edge');
 const log=fs.readFileSync(inst.log,'utf8');fs.writeFileSync(path.join(out,'golf.log'),log);
 receipt.popovers=[...new Set(log.split(/\r?\n/).filter(x=>x.startsWith('popovers:')))];
 receipt.fontFiles=fs.readdirSync('build/native/fonts/plus-jakarta-sans');
 assert(receipt.popovers.some(x=>/fn 4.*(build|Build)/.test(x)),'tutorial captured');
 assert(receipt.popovers.some(x=>/fn 9.*Lot value/.test(x)),'home cost breakdown captured');
 assert(receipt.popovers.some(x=>/fn 9.*\$/.test(x)),'actual purchase price captured');
 assert(receipt.popovers.some(x=>/fn 9.*(Remove|Demolish|Reset)/.test(x)),'actual removal preview captured');
 for(const name of ['tutorial-original','tutorial-golfers-original','buy-original'])assert.equal(receipt.stages.find(x=>x.name===name).popovers.length,0,'original toggle restores bitmap path');
 assert(receipt.stages.find(x=>x.name==='tutorial-bubbles-off').popovers.some(x=>/fn 4/.test(x)),'hints remain when golfer thoughts are off');
 receipt.money=await symbols.read(B,'money');assert.equal(receipt.money,receipt.course.state.money,'previews preserve money');receipt.ok=true;
 console.log(JSON.stringify({stages:receipt.stages.map(x=>x.name),popovers:receipt.popovers.slice(-16)},null,2));
} finally {
 if(inst){try{await inst.bridge.request('quit',{code:0});}catch{} const until=Date.now()+20000;while(inst.exited===null&&Date.now()<until)await sleep(100);receipt.exit=await instances.stop(inst.id);fs.copyFileSync(inst.log,path.join(out,'golf.log'));}
 fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2)+'\n');
}

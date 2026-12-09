import fs from 'node:fs';import path from 'node:path';import {pathToFileURL} from 'node:url';
const root=path.resolve(import.meta.dirname,'../..'),out=path.join(root,'evidence/news-contract');fs.mkdirSync(out,{recursive:true});
const moduleAt=async n=>import(pathToFileURL(path.join(root,'tools/mcp/simgolf/lib',n)).href);
const {Instances}=await moduleAt('instances.js'),{Symbols}=await moduleAt('symbols.js'),{UI}=await moduleAt('ui.js');
if(!process.env.GAMELOCK_SLOT)throw Error('Machine lock required');
const instances=new Instances(root),sleep=ms=>new Promise(r=>setTimeout(r,ms));let inst,n=0;
const check=(v,s)=>{console.log(`${v?'PASS':'FAIL'}: ${s}`);if(!v)throw Error(s);n++};
const watchdog=setTimeout(async()=>{await instances.stopAll();process.exit(1)},180000);
try{
 inst=await instances.launch({env:{SIMGOLF_DISPLAY:'display=windowed;window=1920x1080;vsync=0;fps=60'}});
 const B=inst.bridge,S=new Symbols(path.join(root,'data/symbols.json')),ui=new UI(inst,S);
 const pk=(addr,type='i32',extra={})=>B.request('peek',{addr,type,...extra}).then(r=>r.value),po=(addr,value,type='i32')=>B.request('poke',{addr,type,value});
 await instances.waitTitle(inst);await ui.load(process.env.SIMGOLF_NEWS_TEST_SAVE||path.join(root,'game/Saved Games/Showcase Resort.sve'));await B.request('pause');await po(0x567afc,0);
 const log=()=>fs.readFileSync(inst.log,'utf8'),history=()=>log().split(/\r?\n/).filter(l=>/^hud: message \d+ \(/.test(l));
 const post=async text=>{await po(0x51a068,text,'str');return (await B.request('call',{addr:0x40cb00,args:[0x80004010,1,0xffffffff]})).result};
 const initial=history().length;
 await B.request('mods_set',{key:'fixes.news_history',value:'0'});await post('Original polling notice A');await post('Original polling notice B');
 check(history().length===initial,'vanilla switch keeps accepted posts out of history until a frame poll');
 await B.request('mods_set',{key:'fixes.news_history',value:'1'});
 const mark=history().length;
 for(let i=0;i<14;i++)check(await post(`Burst notice ${i}: accepted before the next course frame`)===1,`original producer accepts burst notice ${i}`);
 check(history().length===mark+14,'all14 accepted posts enter history with the course fully paused');
 const same=history().length;await post('Repeated accepted notice');await post('Repeated accepted notice');
 check(history().length===same+2,'two identical accepted posts each have a distinct history entry');
 const ranges=[[0x51a068,512],[0x58a528,12],[0x5a6d3c,2],[0x5a6d40,1028],[0x822d9c,32],[0x4c2e08,4],[0x5a34ec,4],[0x56d1a8,8],[0x569498,1],[0x5694a4,4],[0x53df54,4]];
 const snapshot=async()=>Promise.all(ranges.map(async([addr,count])=>({addr,bytes:await pk(addr,'u8',{count})})));
 const restore=async rows=>{for(const {addr,bytes} of rows)await B.request('poke',{addr,type:'bytes',value:Buffer.from(bytes).toString('hex')})};
 await po(0x5a6d3c,0x1234,'i16');await B.request('poke',{addr:0x58a528,type:'bytes',value:Buffer.from('scratchkeep!').toString('hex')});
 await po(0x51a068,'Hole 3 has a parity-test notice','str');const before=await snapshot();
 await B.request('mods_set',{key:'fixes.news_history',value:'0'});const control=await B.request('call',{addr:0x40cb00,args:[0x80004010,1,0xffffffff]});const afterControl=await snapshot();
 await restore(before);await B.request('mods_set',{key:'fixes.news_history',value:'1'});const fixed=await B.request('call',{addr:0x40cb00,args:[0x80004010,1,0xffffffff]});const afterFixed=await snapshot();
 check(control.result===fixed.result&&fixed.result===1,'accepted return value is identical in original and fixed modes');
 for(let i=0;i<ranges.length;i++)check(JSON.stringify(afterControl[i])===JSON.stringify(afterFixed[i]),`original game bytes remain identical at0x${ranges[i][0].toString(16)}`);
 // Resume presentation while keeping the game paused; the next HUD poll must not duplicate the captured slot.
 await S.write(B,'paused_in_game',1);const recorded=history().length;
 // The intro changes its display countdown after the accepted-post hook, then the clock advances.
 await po(0x5a7144,(await pk(0x5a7144))+12);await po(0x834170,(await pk(0x834170))+1);
 await B.request('resume');await sleep(1500);
 check(history().length===recorded,'normal HUD sampling does not duplicate the immediately captured post');
 await B.request('wmove',{x:1252,y:34});await sleep(200);await B.request('wclick',{x:1252,y:34});await sleep(600);await instances.screenshot(inst,path.join(out,'history-burst.png'),3,true);
 check(/hud: history open/.test(log()),'actual bell click opens the preserved burst history');
 console.log(`PASS: ${n} actual accepted-news contracts`);
}catch(e){console.log('FAIL: '+e.stack);process.exitCode=1}
finally{clearTimeout(watchdog);if(inst)fs.copyFileSync(inst.log,path.join(out,'runtime.log'));await instances.stopAll()}

// Task-98: pro readout, original pairing and save-pro with the Frosted HUD.
import fs from 'node:fs';import path from 'node:path';import {execFileSync} from 'node:child_process';
import crypto from 'node:crypto';
import {Instances} from '../../tools/mcp/simgolf/lib/instances.js';import {Symbols} from '../../tools/mcp/simgolf/lib/symbols.js';import {UI} from '../../tools/mcp/simgolf/lib/ui.js';import {visibleWindows} from '../../tools/mcp/simgolf/lib/visible.js';
if(!process.env.GAMELOCK_SLOT)throw Error('Machine lock required');
execFileSync('powershell.exe',['-NoProfile','-Command',`(Get-Process -Id ${process.pid}).PriorityClass='BelowNormal'`],{windowsHide:true,timeout:10000});
const root=path.resolve(import.meta.dirname,'../..'),mode=process.argv[2]||'shot',res=process.argv[3]||'1080';
const out=path.join(root,'evidence/task-98',mode+'-'+res);fs.mkdirSync(out,{recursive:true});
Instances.prototype.sweep=function(){}; // Preserve other controllers' retained evidence.
const instances=new Instances(root),messages=[];let inst,n=0;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));const say=s=>{console.log(s);messages.push(s);};
const check=(v,s)=>{n++;say(`${v?'PASS':'FAIL'}: ${s}`);if(!v)throw Error(s);};
const result=()=>fs.writeFileSync(path.join(out,'result.txt'),messages.join('\n')+'\n');
const watchdog=setTimeout(()=>{say('FAIL: 540-second watchdog');result();process.exit(1);},540000);
try {
  const mirror=path.join(root,'build/native_run/game');
  inst=await instances.launch({gameDir:mirror,env:{SIMGOLF_FRONTEND:'original',SIMGOLF_FRONTEND_LOG:'1',SIMGOLF_REPORTS_LOG:'1',SIMGOLF_DIALOGS_LOG:'1',SIMGOLF_PRO_SCREENS_LOG:'1',SIMGOLF_DIALOGS:'frosted_mint',SIMGOLF_DISPLAY:`display=windowed;window=1920x1080${res==='4k'?';render=3840x2160':''}`}});
  const B=inst.bridge,S=new Symbols(path.join(root,'data/symbols.json')),ui=new UI(inst,S);
  const peek=(addr,type='i32',extra={})=>B.request('peek',{addr,type,...extra}).then(r=>r.value);
  const poke=(addr,type,value)=>B.request('poke',{addr,type,value});const call=(addr,args=[])=>B.request('call',{addr,args},120000).then(r=>r.result);
  const log=()=>fs.readFileSync(inst.log,'utf8');
  const wait=async(fn,ms=15000)=>{const end=Date.now()+ms;while(Date.now()<end){const v=await fn();if(v)return v;await sleep(200);}return null;};
  const click=async(x,y)=>{await B.request('wmove',{x,y});await sleep(600);await B.request('wclick',{x,y});await sleep(1500);};
  const shot=async name=>{const r=await instances.screenshot(inst,path.join(out,name+'.png'),3,true);check(fs.statSync(r.path).size>1000,`capture ${name}`);};
  check(visibleWindows([inst.pid]).length===0,'hidden game');
  check(execFileSync('powershell.exe',['-NoProfile','-Command',`(Get-Process -Id ${inst.pid}).PriorityClass.ToString()`],{encoding:'utf8',windowsHide:true,timeout:10000}).trim()==='BelowNormal','BelowNormal game');
  await instances.waitTitle(inst);await ui.load(path.join(mirror,'Saved Games/Showcase Resort.sve'));
  // Ready-pro fixture only. Skill allocation is owned and tested elsewhere.
  for(let i=0;i<10;i++)await poke(0x5a5a04+i,'u8',1);
  await poke(0x4c2c9c,'u16',0x3ff);await poke(0x4d6098,'str','Audit Pro');
  if(mode==='shot') {
    await S.write(B,'paused_in_game',1);
    await click(36,1044);await click(196,1044);await click(225,939);
    const m=await wait(()=>{const s=log().split(/\r?\n/).filter(l=>/hud: people Practice at/.test(l)).pop();return s&&/at (-?\d+),(-?\d+) size (\d+)x(\d+)/.exec(s);});
    check(!!m,'Practice has a native control target');const k=res==='4k'?0.5:1;
    await click(Math.round((+m[1]+ +m[3]/2)*k),Math.round((+m[2]+ +m[4]/2)*k));
    await S.write(B,'paused_in_game',0);await B.request('mods_set',{key:'gameplay.speed',value:'5'});
    const slot=await wait(async()=>{const i=await peek(0x5a59f8);return i>=0?{i}:null;},60000);
    check(!!slot,'native Practice click brings the pro onto the course');
    const ready=await wait(async()=>await peek(0x579584+slot.i*256)===-1,60000);
    check(!!ready,'pro reaches a real waiting-for-shot state');
    await B.request('mods_set',{key:'gameplay.speed',value:'1'});await B.request('wmove',{x:1100,y:420});await sleep(1500);
    await shot('1-shot-readout');say(`STATE pro_slot=${slot.i} dock=${await peek(0x567afc)} shape=${await peek(0x58f330)}`);
    if(process.env.PRO_REQUIRE_READOUT){
      const line=await wait(()=>log().split(/\r?\n/).filter(l=>/hud: shot readout/.test(l)).pop());
      check(!!line,'native readout carries the original formatted shot information');
      const rm=/target (\d+)x(\d+) at (-?\d+),(-?\d+) size (\d+)x(\d+) \[(.*)\]/.exec(line);
      check(!!rm,'readout publishes its actual native rectangle');
      check(+rm[3]>=0&&+rm[4]>=0&&+rm[3]+ +rm[5]<=+rm[1]&&+rm[4]+ +rm[6]<=+rm[2],'all readout bounds fit the render target');
      const fields=rm[7].split('|');
      check(fields.length===4&&fields.every((s,i)=>s.startsWith(['Attitude:','Club:','Distance:','Lie:'][i])),'all four original formatted fields are present');
      await click(Math.round((+rm[3]+ +rm[5]/2)*k),Math.round((+rm[4]+ +rm[6]/2)*k));
      check(await peek(0x579584+slot.i*256)===-1,'clicking the information card does not fire a shot');
      const tray=log().split(/\r?\n/).filter(l=>/hud: people Fade at/.test(l)).pop();
      const fade=tray&&/at (\d+),(\d+) size (\d+)x(\d+)/.exec(tray);check(!!fade,'Fade has an actual native control target');
      await click(Math.round((+fade[1]+ +fade[3]/2)*k),Math.round((+fade[2]+ +fade[4]/2)*k));
      check(!!(await wait(async()=>await peek(0x58f330)===-1)),'Fade remains clickable beside the native readout');
      await shot('2-fade-selected');
      await B.request('mods_set',{key:'ui.shot_readout',value:'original'});await sleep(1000);await shot('3-original-readout-switch');
      await B.request('mods_set',{key:'ui.shot_readout',value:'frosted_mint'});await sleep(1000);await shot('4-native-readout-restored');
    }
  } else if(mode==='tourney') {
    let offer=0;
    const saves=['Showcase Resort.sve',...fs.readdirSync(path.join(mirror,'Saved Games')).filter(n=>n.endsWith('.sve')&&!/Water/.test(n)&&n!=='Showcase Resort.sve')];
    for(const name of saves){await B.request('pause');if(name!=='Showcase Resort.sve'){fs.copyFileSync(path.join(mirror,'Saved Games',name),path.join(ui.savesDir(),name));await poke(0x838eac,'str',name);const r=await call(0x40b9b0,[0x838eac,0,0,0]);if(r===0xffffffff){say('ELIGIBILITY '+name+' load rejected');continue;}}await poke(0x567b04,'i32',0);await call(0x44fb30,[2]);offer=await peek(0x567b04);say('ELIGIBILITY '+name+' offer='+offer);if(offer>0)break;}
    for(let i=0;i<10;i++)await poke(0x5a5a04+i,'u8',1);await poke(0x4c2c9c,'u16',0x3ff);
    say('STATE original SGA offer='+offer);check(offer>0,'original eligibility calculation offers a tournament on this loaded course');
    // Eligibility itself sets the offered-tournament flag. The original start
    // handler recomputes eligibility and creates every participant itself.
await S.write(B,'paused_in_game',1);await B.request('resume');
    await click(36,1044);await click(196,1044);await click(225,939);
    const m=await wait(()=>{const line=log().split(/\r?\n/).filter(l=>/hud: people Tournament at/.test(l)).pop();return line&&/at (-?\d+),(-?\d+) size (\d+)x(\d+)/.exec(line);});
    check(!!m,'Tournament has a native tray control target');const k=res==='4k'?0.5:1;await click(Math.round((+m[1]+ +m[3]/2)*k),Math.round((+m[2]+ +m[4]/2)*k));
    await shot('1-tournament-offer');
    const start=await wait(()=>{const line=log().split(/\r?\n/).filter(l=>/dialogs: item 0 .*\[.*Great.*games begin/i.test(l)).pop();return line&&/at (-?\d+),(-?\d+) size (\d+)x(\d+) target (\d+)x(\d+)/.exec(line);});
    check(!!start,'the tournament offer has a native start target');const scale=1920/+start[5];await click(Math.round((+start[1]+ +start[3]/2)*scale),Math.round((+start[2]+ +start[4]/2)*scale));
    check(!!(await wait(async()=>((await S.read(B,'game_flags'))&0x200000)!==0,60000)),'original start handler creates an active SGA tournament');
    await shot('2-tournament-started');
  } else if(mode==='save') {
    await B.request('pause');
    const name='Audit'+String(Date.now()%100000).padStart(5,'0');await poke(0x4d6098,'str',name);
    check(await call(0x437910,[0,1,1])===1,'original Save pro for Championship writes the character');
    function files(dir){if(!fs.existsSync(dir))return[];return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(path.join(dir,e.name)):[path.join(dir,e.name)]);}
    const saved=[...files(path.join(inst.dir,'user')),...files(path.join(mirror,'Themes'))].find(f=>path.basename(f).includes(name));
    check(!!saved&&fs.statSync(saved).size>1000,'saved pro file exists in owned test storage');
    const hash=()=>crypto.createHash('sha256').update(fs.readFileSync(saved)).digest('hex'),before=hash(),size=fs.statSync(saved).size;
    await poke(0x5a5a04,'u8',2); // changed saved skill fixture, not an earned point
    await B.request('call',{addr:0x437910,args:[0,1,1],async:1});await B.request('resume');await sleep(1500);
    await shot('1-save-pro-overwrite');
    const m=await wait(()=>{const l=log().split(/\r?\n/).filter(l=>/dialogs: item 0 .*\[Overwrite the old version\.\]/i.test(l)).pop();return l&&/at (-?\d+),(-?\d+) size (\d+)x(\d+) target (\d+)x(\d+)/.exec(l);});
    check(!!m,'Overwrite has a logged native input target');
    const k=1920/+m[5];await click(Math.round((+m[1]+ +m[3]/2)*k),Math.round((+m[2]+ +m[4]/2)*k));
    check(!!(await wait(()=>fs.statSync(saved).size===size&&hash()!==before)),'native overwrite click writes the changed pro fixture');
    check(/dialogs: native action 1 arg 0/.test(log()),'overwrite uses the native dialog item action');
    await shot('2-save-pro-complete');
    fs.writeFileSync(path.join(out,'save-identity.json'),JSON.stringify({filename:path.basename(saved),bytes:size,before_sha256:before,after_sha256:hash()},null,2));
  } else if(mode==='pair') {
    await B.request('pause');await S.write(B,'paused_in_game',1);
    const states=()=>peek(0x5794d9,'i8',{count:152,stride:256});
    const a=await states(),first=a.findIndex((v,i)=>i%2===0&&v>0&&v<=18&&a[i+1]>0&&a[i+1]<=18),candidates=first<0?[]:[first,first+1];
    check(candidates.length===2,'loaded course supplies two existing member golfers for the waiting fixture');
    // Explicit waiting fixture for this nested selector. Scores and results are not injected.
    for(const i of candidates){await poke(0x5794d9+i*256,'i8',-1);await poke(0x5794da+i*256,'u8',0);await poke(0x5794dc+i*256,'bytes','00'.repeat(18));}
    say('FIXTURE waiting slots='+candidates.join(','));
    const partnerValues=()=>peek(0x57955a,'i16',{count:152,stride:256}),startValues=()=>peek(0x579578,'u32',{count:152,stride:256});
    let pairOpenMark=0;
    const openPair=async()=>{const mark=log().length;pairOpenMark=mark;await B.request('pause');await S.write(B,'paused_in_game',1);await B.request('call',{addr:0x459850,args:[],async:1});await B.request('resume');await sleep(1500);return wait(()=>log().slice(mark).includes('pro-screens: pairing open'));};
    const pairingPos=async name=>await wait(()=>{const line=log().slice(pairOpenMark).split(/\r?\n/).filter(l=>/reports: layout kind 35 /.test(l)).pop();if(!line)return null;const d=/target (\d+)x(\d+)/.exec(line),m=new RegExp('(?:^|\\s)'+name+' (-?\\d+),(-?\\d+)(?=\\s|$)').exec(line);return d&&m?[Math.round(+m[1]*(1920/+d[1])),Math.round(+m[2]*(1080/+d[2]))]:null;});
    const clickPairing=async name=>{const pos=await pairingPos(name);if(!pos)throw Error('pairing page did not publish the '+name+' control position');await click(...pos);};
    check(!!(await openPair()),'original pairing selector opens for cancellation test');
    await shot('1-pairing');
    await clickPairing('golfer0');await clickPairing('golfer1');await shot('pair-cancel-selected');
    const beforePartners=await partnerValues(),beforeStarts=await startValues();
    const closePos=await pairingPos('close');
    check(!!closePos,'pairing page publishes the Cancel control position');
    const cancelMark=log().length;await click(...closePos);
    check(!!(await wait(()=>log().slice(cancelMark).includes('pro-screens: pairing closed'))),'Cancel clears both selections, then safely returns from the original selector');
    const cancelLog=log().slice(cancelMark);
    check((cancelLog.match(/pairing cancel clears golfer/g)||[]).length===2&&/pairing cancel returned with no golfers selected/.test(cancelLog),'Cancel clears both selections through the original selector and returns with no golfer selected');
    const afterPartners=await partnerValues(),afterStarts=await startValues();
    check(candidates.every(i=>beforePartners[i]===afterPartners[i]&&beforeStarts[i]===afterStarts[i]),'cancelling pairing does not start a match or mutate partner starts');

    check(!!(await openPair()),'original pairing selector can be opened again after cancel');
    if(process.env.PRO_PAIR_NO_STORY){
      const choice=await pairingPos('stories');check(!!choice,'pairing publishes the story choice');
      await click(...choice);
      check(!!await wait(()=>log().slice(pairOpenMark).includes('reports: pairing stories off')),'story choice turns off through real input');
      await click(...choice);
      check(!!await wait(()=>log().slice(pairOpenMark).includes('reports: pairing stories on')),'story choice turns back on through real input');
      await click(...choice);
      check(!!await wait(()=>log().slice(pairOpenMark).split('reports: pairing stories off').length===3),'story choice is off before starting');
    }
    await shot('1-pairing');
    await clickPairing('golfer0');await clickPairing('golfer1');await shot('2-pair-selected');
    const startPos=await pairingPos('start');check(!!startPos,'pairing page publishes the Start Round control position');await click(...startPos);
    check(!!(await wait(()=>/pro-screens: pairing closed/.test(log()))),'two native selection clicks and the Start Round control close the selector');
    const st=await states(),partners=await partnerValues(),starts=await startValues(),tick=await S.read(B,'tick');
    say('PAIR DETAIL '+JSON.stringify({tick,candidates,holes:candidates.map(i=>st[i]),partners:candidates.map(i=>partners[i]),starts:candidates.map(i=>starts[i])}));
    const pair=candidates;
    if(process.env.PRO_PAIR_NO_STORY){
      check(pair.every(i=>i>=0),'valid pair for story check');
      const stories=await Promise.all(pair.map(i=>peek(0x579568+i*256,'i16')));
      check(stories.every(id=>id===-1),'Off starts both actual golfers without a story');
      check(log().includes('reports: paired round without story slots'),'story choice reaches the original pair start');
    }
    check(pair.every(i=>st[i]===1)&&partners[pair[0]]===pair[1]&&partners[pair[1]]===pair[0],'original pair setup starts two reciprocal partners on hole 1');
    await shot('3-pair-round-start');
    if(!process.env.PRO_PAIR_SMOKE){
    const scorecards=()=>Promise.all(pair.map(i=>peek(0x5794dc+i*256,'u8',{count:18})));
    check((await scorecards()).every(card=>card.every(n=>n===0)),'paired fixture begins with no stored hole scores');
    await S.write(B,'paused_in_game',0);await B.request('mods_set',{key:'gameplay.speed',value:'10'});
    const progress=[],deadline=Date.now()+360000;let complete=false,lastYearAck=-1;
    while(Date.now()<deadline){const holes=await states(),entry={tick:await S.read(B,'tick'),holes:pair.map(i=>holes[i]),strokes:await Promise.all(pair.map(i=>peek(0x5794da+i*256,'u8'))),scores:await scorecards()};progress.push(entry);
      if(progress.length>1&&entry.tick===progress[progress.length-2].tick){
        const events=[...log().matchAll(/reports: (open|closed) (\d+)/g)],active=events.at(-1);
        if(active?.[1]==='open' && ['34','36'].includes(active[2])){
          const layout=log().split(/\r?\n/).filter(l=>l.startsWith(`reports: layout kind ${active[2]} `)).at(-1);
          const target=layout&&/target (\d+)x(\d+)/.exec(layout);
          const point=layout&&new RegExp(` ${active[2]==='34'?'continue':'close'} (-?\\d+),(-?\\d+)`).exec(layout);
          if(target&&point){
            await click(Math.round(+point[1]*1920/+target[1]),Math.round(+point[2]*1080/+target[2]));
            say('INPUT: clicked '+(active[2]==='34'?'year-summary Continue':'Top Designers close'));
            continue;
          }
        }
        const line=log().split(/\r?\n/).slice(-80).filter(l=>/dialogs: item 1 .*\[No, I'm fine\.\]/.test(l)).pop();
        const m=line&&/at (-?\d+),(-?\d+) size (\d+)x(\d+) target (\d+)x(\d+)/.exec(line);
        if(!m&&entry.tick>0&&entry.tick%8192===0){if(lastYearAck!==entry.tick){lastYearAck=entry.tick;await shot('year-summary-'+entry.tick);}await B.request('key',{name:'Return'});say('INPUT: Return on the original year summary; retry after its input delay if needed');}
        if(m){const k=1920/+m[5];await click(Math.round((+m[1]+ +m[3]/2)*k),Math.round((+m[2]+ +m[4]/2)*k));say('INPUT: declined optional land purchase during the round');}
      }
      if(progress.length===1||progress.length%10===0)say('ROUND '+JSON.stringify(entry));// FUN_00427380 stores each completed hole at5794db+hole+slot*256.
      // State19 can reset to0 between samples; require all18 real stored scores.
      if(entry.scores.every(card=>card.length===18&&card.every(n=>n>0&&n<128))&&entry.holes.every(h=>h===19||h===0)){complete=true;break;}await sleep(2000);}
    fs.writeFileSync(path.join(out,'round-progress.json'),JSON.stringify({fixture:'two existing golfers set waiting, strokes zero; no completion injection',slots:pair,progress},null,2));
    check(complete,'selected golfers finish all 18 holes through the running simulation');
    await S.write(B,'paused_in_game',1);await shot('4-pair-round-complete');
    }
  } else throw Error('Use shot, save, pair or tourney');
  say(`PASS: ${n} pro screen checks; visual review required`);
} catch(e){say('FAIL: '+e.stack);process.exitCode=1;}
finally{if(inst&&fs.existsSync(inst.log))fs.copyFileSync(inst.log,path.join(out,'runtime.txt'));result();await instances.stopAll();clearTimeout(watchdog);}

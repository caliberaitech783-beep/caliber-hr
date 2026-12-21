// Dashboard › Serial No. 3, Biometric Live: the rules (biometric-live-rules.mjs) and the machine door, with no database.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {once} from 'node:events';
import {machineState,siteStatus,hourCell,systemFinding,alertsDue,alertText,liveText,answerState,countedHead,checkReason,checkDecision,scorecard,countedMinutes,mayConfirm,extraLogins,duration,indiaTime,
 SENIOR_LOGINS,CONFIRM_LOGINS,ANSWER_HOURS,ALERT_EVERY_MINUTES,OPEN_AFTER_MINUTES,esslDevices,machineAlertsDue,machineAlertText,machineLiveText,machineFinding} from './biometric-live-rules.mjs';
import {createBiometricLive,handshake} from './biometric-live.mjs';
import {createApi} from './app.mjs';

const at=text=>new Date(text+'+05:30');
const NOW=at('2026-12-21T10:00:00');
const ago=minutes=>new Date(NOW.getTime()-minutes*60000).toISOString();
const machine=(key,minutes,serial='SN'+key)=>({key,serial,lastContact:minutes===null?null:ago(minutes)});

test('a machine is live for 5 minutes after its call, then silent; one that never called is only awaiting',()=>{
 assert.equal(machineState(machine('a',1),NOW),'live');
 assert.equal(machineState(machine('a',5),NOW),'live');
 assert.equal(machineState(machine('a',6),NOW),'silent');
 assert.equal(machineState(machine('a',null),NOW),'awaiting');
 assert.equal(machineState(machine('a',1,''),NOW),'no-serial');
});

test('a site is red only when every connected machine is silent; one silent machine among several is amber',()=>{
 assert.equal(siteStatus([machine('a',1),machine('b',2)],NOW).status,'live');
 const partly=siteStatus([machine('a',1),machine('b',50)],NOW);
 assert.equal(partly.status,'partly');assert.equal(partly.live,1);assert.equal(partly.silentMinutes,0);
 const down=siteStatus([machine('a',40),machine('b',50)],NOW);
 assert.equal(down.status,'down');assert.equal(down.silentMinutes,40,'silent since its latest call');
 // A machine still to be connected never makes a site red or amber.
 assert.equal(siteStatus([machine('a',1),machine('b',null)],NOW).status,'live');
 assert.equal(siteStatus([machine('a',null),machine('b',null,'')],NOW).status,'awaiting');
 assert.equal(siteStatus([],NOW).status,'none');
});

test('a box of the hour grid: green the whole hour, amber part of it, red none, grey when nothing was counted',()=>{
 assert.deepEqual(hourCell([{key:'a',ticks:60,live:60},{key:'b',ticks:60,live:60}]),{state:'green',minutes:60,counted:60,silent:[]});
 const amber=hourCell([{key:'a',ticks:60,live:60},{key:'b',ticks:60,live:16}]);
 assert.equal(amber.state,'amber');assert.deepEqual(amber.silent,['b']);assert.equal(amber.minutes,38);
 assert.equal(hourCell([{key:'a',ticks:60,live:0}]).state,'red');
 assert.equal(hourCell([]).state,'grey');
 // HR Pulse itself ran 20 minutes of the hour: 20 counted, all in touch, so green and not red.
 assert.deepEqual(hourCell([{key:'a',ticks:20,live:20}]),{state:'green',minutes:20,counted:20,silent:[]});
});

test('what the system says of a silent site: every site together is ours, otherwise the cause is only likely',()=>{
 const site={connected:2,lastContact:ago(30)};
 const ours=systemFinding(site,[{connected:1,status:'down',lastContact:ago(31)},{connected:2,status:'down',lastContact:ago(29)}]);
 assert.equal(ours.head,'hr-pulse');
 const alone=systemFinding(site,[{connected:1,status:'live',lastContact:ago(0)},{connected:2,status:'down',lastContact:ago(29)}]);
 assert.equal(alone.head,'unknown');assert.equal(alone.proof,'likely');assert.match(alone.reason,/All 2 machines/);
 assert.match(systemFinding({connected:1,lastContact:ago(30)},[]).reason,/The machine stopped calling/);
 // A site with no other connected site is never blamed on HR Pulse by this rule.
 assert.equal(systemFinding(site,[{connected:0,status:'awaiting'}]).head,'unknown');
});

test('the alert is due at 2 hours and a reminder every 2 hours after',()=>{
 assert.equal(ALERT_EVERY_MINUTES,120);assert.equal(OPEN_AFTER_MINUTES,15);
 assert.equal(alertsDue(ago(119),NOW),0);
 assert.equal(alertsDue(ago(120),NOW),1);
 assert.equal(alertsDue(ago(239),NOW),1);
 assert.equal(alertsDue(ago(240),NOW),2);
 assert.equal(alertsDue(ago(6*60+5),NOW),3);
});

test('the Telegram words: the alert, Reminder 1, Reminder 2, and live again',()=>{
 const first=alertText({site:'Majri OC',startedAt:ago(120),now:NOW,machines:['Main gate'],reason:'Power or internet.',number:1});
 assert.match(first,/^🔴 BIOMETRIC NOT LIVE\n📍 MAJRI OC\nNot live since 21-12-2026 08:00 AM \(2 h\)\nMachines: Main gate\nLikely cause: Power or internet\./);
 assert.match(first,/every 2 hours/);assert.doesNotMatch(first,/Reminder/);
 assert.match(alertText({site:'Majri OC',startedAt:ago(240),now:NOW,number:2}),/^🔴 BIOMETRIC NOT LIVE · Reminder 1\n/);
 assert.match(alertText({site:'Majri OC',startedAt:ago(360),now:NOW,number:3,ackBy:'majri.hr'}),/Reminder 2[\s\S]*On it: majri\.hr/);
 const live=liveText({site:'Majri OC',startedAt:ago(300),endedAt:ago(10),alerts:2});
 assert.match(live,/^🟢 BIOMETRIC LIVE AGAIN\n📍 MAJRI OC\nBack at 21-12-2026 09:50 AM\nWas not live for 4 h 50 m/);assert.match(live,/Reminders sent: 1/);
 assert.equal(duration(1505),'1 d 1 h');assert.equal(duration(0),'0 m');assert.equal(indiaTime('2026-12-21T07:10:00Z'),'21-12-2026 12:40 PM');
});

test('the site has 12 hours from the alert to answer; after that the outage is "Not answered by site"',()=>{
 assert.equal(ANSWER_HOURS,12);
 const outage={startedAt:ago(13*60),alerts:6,endedAt:null};
 assert.equal(answerState(outage,NOW),'waiting','2 hours to the alert, then 11 of the 12 hours');
 assert.equal(answerState({...outage,startedAt:ago(14*60+1)},NOW),'not-answered');
 assert.equal(countedHead({...outage,startedAt:ago(15*60),systemHead:'unknown'},NOW).key,'not-answered');
 assert.equal(answerState({...outage,startedAt:ago(15*60),siteAt:ago(5),siteHead:'power'},NOW),'answered');
 assert.equal(countedHead({...outage,siteAt:ago(5),siteHead:'power'},NOW).label,'Power (site says)');
 assert.deepEqual(countedHead({...outage,siteAt:ago(5),siteHead:'power',decidedAt:ago(1),finalHead:'site-staff'},NOW),{key:'site-staff',label:'Site staff',firm:true});
 // Under 2 hours no alert went and no answer is asked.
 assert.equal(answerState({startedAt:ago(90),alerts:0,endedAt:ago(30)},NOW),'short');
 assert.equal(answerState({startedAt:ago(90),alerts:0,endedAt:null},NOW),'open');
});

test('the site\'s reason needs a head and words; a pass needs the site\'s answer, a rejection its own head and why',()=>{
 assert.match(checkReason({head:'power',reason:'ok'}).error,/at least 5 letters/);
 assert.match(checkReason({head:'unknown',reason:'do not know at all'}).error,/Choose what caused it/);
 assert.deepEqual(checkReason({head:'Power',reason:'  Feeder   fault 6 to 9 '}),{head:'power',reason:'Feeder fault 6 to 9'});
 assert.match(checkDecision({decision:'pass'},{siteHead:''}).error,/has not answered/);
 assert.deepEqual(checkDecision({decision:'pass',delayHead:'site-staff'},{siteHead:'power'}),{decision:'pass',head:'power',delayHead:'site-staff',remark:''});
 assert.match(checkDecision({decision:'reject',head:'site-staff',remark:''},{siteHead:'power'}).error,/Write why/);
 assert.equal(checkDecision({decision:'reject',head:'site-staff',remark:'PC was switched off at night'},{siteHead:'power'}).head,'site-staff');
 assert.match(checkDecision({decision:'maybe'},{}).error,/Pass or Reject/);
});

test('who is told and who confirms: the six seniors, and Virat, Vinod or Rohit',()=>{
 for(const login of ['rohitkarade','viratsingh','vinodpinjarkar','anoop','stupal'])assert.ok(SENIOR_LOGINS.includes(login),login);
 assert.deepEqual([...CONFIRM_LOGINS].sort(),['rohitkarade','vinodpinjarkar','viratsing','viratsingh']);
 assert.ok(mayConfirm('RohitKarade'));assert.ok(mayConfirm('viratsing'));assert.ok(!mayConfirm('stupal'));assert.ok(!mayConfirm('majri.hr'));
 assert.deepEqual(extraLogins(' Dhruv.P , x, dhruv.p ,bad login'),['dhruv.p']);
});

test('an hour nothing was counted in is left out of the scorecard',()=>{
 // Down from 3:57 pm India time; the list first came at 5:57 pm, so 3 PM and 4 PM were never counted.
 const from='2026-12-21T10:27:00Z',to='2026-12-21T12:42:00Z',counted=new Set(['2026-12-21T17','2026-12-21T18']); // to 6:12 pm
 assert.equal(countedMinutes(from,to,counted),72);
 assert.equal(countedMinutes(from,to,new Set()),0);
 assert.equal(countedMinutes(from,to,new Set(['2026-12-21T15',...counted,'2026-12-21T16'])),135);
 const outage={site:'Jayant OB',startedAt:from,endedAt:null,alerts:0};
 assert.equal(scorecard([outage],to,counted)[0].minutes,72);assert.equal(scorecard([outage],to)[0].minutes,135);
});

test('the month\'s scorecard adds each site\'s hours under the head they count for',()=>{
 const lines=scorecard([
  {site:'Majri OC',startedAt:ago(600),endedAt:ago(300),alerts:2,siteAt:ago(200),siteHead:'power',decidedAt:ago(100),finalHead:'power',ackAt:ago(450)},
  {site:'Majri OC',startedAt:ago(60*40),endedAt:ago(60*37),alerts:1},
  {site:'Sasti OC',startedAt:ago(50),endedAt:null,alerts:0,systemHead:'unknown'}],NOW);
 const majri=lines.find(line=>line.site==='Majri OC');
 assert.equal(majri.outages,2);assert.equal(majri.minutes,480);assert.deepEqual(majri.heads,{power:300,'not-answered':180});assert.equal(majri.notAnswered,1);
 assert.equal(majri.ackMinutes,30,'from the alert at 2 hours to "I am on it"');
 const sasti=lines.find(line=>line.site==='Sasti OC');
 assert.equal(sasti.open,1);assert.deepEqual(sasti.heads,{unknown:50});
});

test('the machine is told to send nothing, and a call never reads what it sends',async()=>{
 assert.match(handshake('ABC1'),/^GET OPTION FROM: ABC1\n/);assert.match(handshake('ABC1'),/TransFlag=0000000000/);assert.match(handshake('ABC1'),/Realtime=0/);
 const calls=[];
 const pool={query:async(sql,params)=>{calls.push([sql,params]);return /INSERT INTO hr_bio_live_contacts/.test(sql)?{rowCount:params?.[0]==='known1'?1:0,rows:[]}:{rowCount:0,rows:[]};}};
 const live=createBiometricLive(pool,{now:()=>NOW,log:()=>{}});
 assert.equal((await live.biometricLiveMachine('GET','/iclock/getrequest.aspx',new URLSearchParams('SN=KNOWN1'))).text,'OK');
 assert.equal((await live.biometricLiveMachine('GET','/iclock/cdata',new URLSearchParams('SN=KNOWN1&options=all'))).text,handshake('KNOWN1'));
 assert.equal(calls.filter(([sql])=>/INSERT INTO hr_bio_live_contacts/.test(sql)).length,1,'a second call inside 30 seconds writes nothing');
 assert.equal((await live.biometricLiveMachine('POST','/iclock/cdata',new URLSearchParams('SN=STRANGER&table=ATTLOG'))).text,'OK');
 assert.ok(calls.some(([sql,params])=>/hr_bio_live_unknown/.test(sql)&&params?.[0]==='STRANGER'),'a serial not in the Machine Master is only listed');
 assert.equal((await live.biometricLiveMachine('GET','/iclock/cdata',new URLSearchParams("SN=x';--"))).text,'OK');
 for(const [sql] of calls)assert.doesNotMatch(sql,/hr_attendance_punches|hr_dat_punches|hr_attendance_devices/,'no punch table and no old machine table is touched');
 // A database fault never reaches the machine.
 const broken=createBiometricLive({query:async()=>{throw new Error('down');}},{now:()=>NOW,log:()=>{}});
 assert.equal((await broken.biometricLiveMachine('GET','/iclock/getrequest',new URLSearchParams('SN=KNOWN1'))).text,'OK');
});

test('the door passes the call to Biometric Live without the body, over plain HTTP too',async()=>{
 const seen=[];
 const service={async biometricLiveMachine(method,path,params,...rest){seen.push([method,path,params.get('SN'),rest.length]);return {text:'OK'};}};
 const server=createApi({query:async()=>{},service,behindAzure:true});
 server.listen(0,'127.0.0.1');await once(server,'listening');const base=`http://127.0.0.1:${server.address().port}`;
 try{
  const r=await fetch(base+'/iclock/cdata?SN=CEXJ1&table=ATTLOG',{method:'POST',headers:{'Content-Type':'text/plain'},body:'7\t2026-12-21 09:00:00\t0\t1\n'.repeat(2000)});
  assert.equal(r.status,200);assert.equal(await r.text(),'OK');
  assert.deepEqual(seen,[['POST','/iclock/cdata','CEXJ1',0]]);
  assert.equal((await fetch(base+'/api/biometric-live',{headers:{'X-Forwarded-Proto':'https'}})).status,401,'the screen\'s read needs a sign-in');
 }finally{await new Promise(resolve=>server.close(resolve));}
});

test('the eSSL list: last contact is the arrival less the seconds eSSL says; a bad serial is left out, a repeat keeps the latest',()=>{
 const read=esslDevices({devices:[{serial:'JNP1',name:'office staff',shortName:'GP M1',secondsAgo:30},{serial:'jnp1',secondsAgo:900},{serial:'bad serial',secondsAgo:1},{serial:'X2',secondsAgo:null},{serial:'X3',secondsAgo:-50}]},NOW);
 assert.deepEqual(read.devices.map(one=>[one.serial,one.name,one.lastContact]),[['JNP1','GP M1 · office staff',ago(0.5)],['X2','',null],['X3','',NOW.toISOString()]]);
 assert.match(esslDevices({},NOW).error,/Send \{devices/);
 assert.match(esslDevices({devices:Array.from({length:501},(_,i)=>({serial:'S'+i}))},NOW).error,/At most 500/);
});

test('one machine of a site down: the Site HR is told at 2 hours, then once a day',()=>{
 assert.equal(machineAlertsDue(ago(119),NOW),0);assert.equal(machineAlertsDue(ago(120),NOW),1);assert.equal(machineAlertsDue(ago(120+1439),NOW),1);assert.equal(machineAlertsDue(ago(120+1440),NOW),2);
 assert.equal(machineFinding().head,'machine');
 const text=machineAlertText({site:'Sasti OB',machine:'Gate',serial:'SAS001',startedAt:ago(125),now:NOW,reason:machineFinding().reason});
 assert.match(text,/^🔴 BIOMETRIC MACHINE NOT LIVE\n📍 SASTI OB · Gate \(SAS001\)\nNot live since 21-12-2026 07:55 AM \(2 h 5 m\)/);
 assert.match(machineAlertText({site:'Sasti OB',machine:'Gate',startedAt:ago(1600),now:NOW,number:2}),/Reminder 1/);
 assert.match(machineLiveText({site:'Sasti OB',machine:'Gate',startedAt:ago(125),endedAt:ago(5)}),/^🟢 BIOMETRIC MACHINE LIVE AGAIN\n📍 SASTI OB · Gate\nBack at 21-12-2026 09:55 AM\nWas not live for 2 h/);
});

test('the eSSL list is posted with its own key, and needs no sign-in',async()=>{
 const seen=[];
 const service={async biometricLiveFeed(key,input){seen.push([key,input.devices.length]);return {ok:true};}};
 const server=createApi({query:async()=>{},service,behindAzure:true});
 server.listen(0,'127.0.0.1');await once(server,'listening');const base=`http://127.0.0.1:${server.address().port}`,https={'X-Forwarded-Proto':'https','Content-Type':'application/json'};
 try{
  const r=await fetch(base+'/api/integrations/essl/devices',{method:'POST',headers:{...https,'X-ESSL-Key':'abc'},body:JSON.stringify({devices:[{serial:'A1',secondsAgo:5}]})});
  assert.equal(r.status,200);assert.deepEqual(seen,[['abc',1]]);
  assert.equal((await fetch(base+'/api/integrations/essl/devices',{headers:https})).status,405);
 }finally{await new Promise(resolve=>server.close(resolve));}
 // A wrong or missing key, and a server with no key set.
 const live=createBiometricLive({query:async()=>({rows:[]})},{now:()=>NOW,esslKey:()=>'k'.repeat(40)});
 await assert.rejects(live.biometricLiveFeed('nope',{devices:[]}),error=>error.status===401);
 await assert.rejects(live.biometricLiveFeed(undefined,{devices:[]}),error=>error.status===401);
 await assert.rejects(createBiometricLive({},{esslKey:()=>''}).biometricLiveFeed('x',{devices:[]}),error=>error.status===503);
});

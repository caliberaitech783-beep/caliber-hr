// Pulse-II reads other staff attendance for its Final Attendance Roster from the DAT files HR imports (owner, 29 Nov 2026).
// The people, numbers and punches are made up.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DEPUTATIONS_SQL} from './dat-deputation.mjs';
import {createMisBiometricPunches,readPunchRange,personFeed,MIS_PUNCH_MAX_DAYS,MIS_PUNCH_READ_DAYS,MIS_DAT_MACHINES_SQL,MIS_DAT_PUNCHES_SQL,MIS_DAT_CORRECTIONS_SQL,MIS_DAT_EXCEPTIONS_SQL,MIS_DAT_LOCKED_ABSENT_SQL,MIS_FINAL_ATTENDANCE_SQL,
 EXCEPTION_REASON,LOCKED_ABSENT_REASON,LONG_DUTY_REASON,OWN_DUTY_REASON,RULE_BY} from './mis-biometric-punches.mjs';
import {createApi} from './app.mjs';
import {integrationRead} from './integration-read.mjs';

test('the Pulse-II month feeds get a bounded read-only database window and release it',async()=>{
 const calls=[];
 const client={query:async config=>{calls.push(config);return {rows:[]};},release:()=>calls.push('release')};
 assert.equal(await integrationRead({connect:async()=>client},async db=>{await db.query('SELECT 1');return 'ok';}),'ok');
 assert.deepEqual(calls.slice(0,4).map(call=>call.text),['BEGIN READ ONLY',"SET LOCAL statement_timeout = '85000ms'",'SELECT 1','COMMIT']);
 assert.ok(calls.slice(0,4).every(call=>call.query_timeout===85_000));
 assert.equal(calls.at(-1),'release');
});

test('a failed Pulse-II month feed rolls back and releases its database connection',async()=>{
 const calls=[];
 const client={query:async config=>{calls.push(config.text);return {rows:[]};},release:()=>calls.push('release')};
 await assert.rejects(integrationRead({connect:async()=>client},async()=>{throw Error('feed failed');}),/feed failed/);
 assert.deepEqual(calls,['BEGIN READ ONLY',"SET LOCAL statement_timeout = '85000ms'",'ROLLBACK','release']);
});

const KEY='k'.repeat(40);
const SASTI={id:'11111111-1111-4111-8111-111111111111',name:'Sasti OC'},JAYANT={id:'22222222-2222-4222-8222-222222222222',name:'Jayant OC'};
const machine=(site,no=1)=>({machine_key:`${site.id}:${no}`,site_id:site.id,site:site.name,site_code:site.code||''});
const punch=(site,id,at,key,no=1)=>({device_serial:`${site.id}:${no}`,biometric_id:id,at,punch_type:key});
const line=(code,hours='12')=>({employee_id:'e-'+code,code,name:'Employee '+code,designation:'Supervisor',department:'Production',working_hours:hours,matches:1});
const MASTER={'17817':line('CMLL17817'),'2050':line('CMLL2050','9'),AF019:line('CMLL9019')};
const day=(date,n)=>new Date(Date.parse(date+'T00:00:00Z')+n*86_400_000).toISOString().slice(0,10);

/** A stand-in database: the DAT machines and punches, HR's corrections, the exception list and Employee Master. */
function fakePool({machines=[machine(SASTI)],punches=[],corrections=[],exceptions=[],locked=[],finals=[],master=MASTER,missing=[],limitDays=5,deputations=[],maps=[]}={}){
 const asked=[];
 const gone=name=>{if(missing.includes(name))throw Object.assign(Error(`relation "${name}" does not exist`),{code:'42P01'});};
 return {asked,async query(sql,params=[]){
  asked.push({sql,params});
  if(sql===MIS_DAT_MACHINES_SQL)return {rows:machines};
  if(sql===MIS_DAT_PUNCHES_SQL){
   const [keys,from,to]=params;
   // PostgreSQL ends a statement that runs past the pool's 5 seconds. Live, a month of every site in one statement did.
   if((Date.parse(to)-Date.parse(from))/86_400_000>=limitDays)throw Object.assign(Error('canceling statement due to statement timeout'),{code:'57014'});
   return {rows:punches.filter(p=>keys.includes(p.device_serial)&&p.at.slice(0,10)>=from&&p.at.slice(0,10)<=to)};
  }
  if(sql===MIS_DAT_CORRECTIONS_SQL){gone('hr_dat_corrections');return {rows:corrections.filter(c=>c.day>=params[0]&&c.day<=params[1])};}
  if(sql===MIS_DAT_EXCEPTIONS_SQL){gone('hr_biometric_exceptions');return {rows:exceptions.filter(x=>x.from_date<=params[1]&&(!x.to_date||x.to_date>=params[0]))};}
  // Working at another site (dat-deputation.mjs): none unless a test gives some.
  if(sql===DEPUTATIONS_SQL){gone('hr_dat_deputations');return {rows:deputations.filter(d=>d.from_date<=params[1]&&d.to_date>=params[0])};}
  if(sql===MIS_DAT_LOCKED_ABSENT_SQL){gone('hr_dat_final');return {rows:locked.filter(l=>['MP','A'].includes(l.status)&&l.day>=params[0]&&l.day<=params[1])};}
  if(sql===MIS_FINAL_ATTENDANCE_SQL){gone('hr_dat_final');return {rows:finals.filter(x=>x.day>=params[0]&&x.day<=params[1])};}
  // matchIds (dat-import.mjs): who each machine user ID is in Employee Master.
  if(/FROM unnest\(\$1::text\[\]\) AS x\(id\)/.test(sql))return {rows:params[0].map(id=>master[id]?{biometric_id:id,...master[id]}:{biometric_id:id,employee_id:null,code:null,name:null,designation:'',department:'',working_hours:'',matches:1})};
  // Machine ID map (dat-import.mjs applyIdMaps): none unless a test gives some.
  if(/FROM hr_dat_id_maps/.test(sql))return {rows:maps.filter(m=>m.site_id===params[0]&&params[1].includes(m.match_key))};
  throw Error('unexpected query: '+sql.slice(0,80));
 }};
}
const feed=(pool,options={})=>createMisBiometricPunches(pool,{syncKey:KEY,today:()=>'2026-11-29',calendar:async()=>({rows:[]}),...options});
const ask=(pool,from,to,options)=>feed(pool,options).misBiometricPunches(KEY,{from,to});

/** The days Pulse-II makes of an answer: a copy of machineDays in caliber-mis shared/trip-biometric-check.mjs (29 Nov 2026).
    Punches within 16 h of the first one are a duty on the date it began; an In after an Out starts the next duty; a
    corrected day stands in place of its punches. Kept here so these tests say what Pulse-II will show. */
function pulseReads({punches=[],sites=[],corrections=[]}){
 const number=value=>{const m=String(value??'').trim().toUpperCase().replace(/[\s/-]/g,'').match(/^(?:CMPL|CMLL)?(\d{1,9})$/);return m&&Number(m[1])>0?String(Number(m[1])):'';};
 const text=value=>String(value??'').trim(),next=date=>day(date,1),CLOCK=/^([01]\d|2[0-3]):[0-5]\d$/;
 const fixes=new Map();
 for(const [siteAt,date,code,status,inTime,outTime,reason,by] of corrections){
  const n=number(code),mark=text(status).toUpperCase();
  if(!n||!/^\d{4}-\d{2}-\d{2}$/.test(text(date)))continue;
  const inT=CLOCK.test(text(inTime))?text(inTime):'',outT=inT&&CLOCK.test(text(outTime))?text(outTime):'';
  if(!inT&&!mark)continue;
  const overnight=Boolean(outT&&outT<=inT);
  fixes.set(n+'|'+date,{caliberCode:n,date,status:mark,inTime:inT,outTime:outT,site:text(sites[siteAt]),reason:text(reason),by:text(by),absent:['A','WO','H','CO','L'].includes(mark),
   overnight,nextDate:next(date),outAt:overnight?Date.parse(next(date)+'T'+outT+':00Z'):null});
 }
 const nights=new Map([...fixes.values()].filter(c=>c.overnight).map(c=>[c.caliberCode+'|'+c.nextDate,c])),byCode=new Map();
 for(const [code,machineId,stamp,siteAt,type] of punches){
  const n=number(code)||number(machineId),m=/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})/.exec(text(stamp));
  if(!n||!m)continue;
  (byCode.get(n)||byCode.set(n,[]).get(n)).push({date:m[1],time:m[2],at:Date.parse(m[1]+'T'+m[2]+':00Z'),dir:text(type)==='0'?'IN':text(type)==='1'?'OUT':'',site:text(sites[siteAt])});
 }
 const days=new Map();
 const keep=(code,duty)=>{
  const first=duty[0],last=duty.at(-1),lone=duty.length===1,own=fixes.get(code+'|'+first.date),night=nights.get(code+'|'+first.date);
  if(own&&(own.inTime||own.absent))return;
  if(night&&first.at<=night.outAt+180*60000)return;
  const made={caliberCode:code,date:first.date,inTime:lone&&first.dir==='OUT'?'':first.time,outTime:lone?(first.dir==='OUT'?first.time:''):last.time,site:first.site||last.site};
  const held=days.get(code+'|'+made.date);
  if(!held){days.set(code+'|'+made.date,made);return;}
  if(made.inTime&&(!held.inTime||made.inTime<held.inTime))held.inTime=made.inTime;
  if(made.outTime&&(!held.outTime||made.outTime>held.outTime))held.outTime=made.outTime;
 };
 for(const [code,all] of byCode){
  all.sort((a,b)=>a.at-b.at);
  let duty=[];
  for(const p of all){
   const prev=duty.at(-1);
   if(prev&&p.at-prev.at<120_000&&p.dir===prev.dir)continue;
   if(duty.length&&(p.at-duty[0].at>16*3_600_000||(p.dir==='IN'&&duty.some(x=>x.dir==='OUT')))){keep(code,duty);duty=[];}
   duty.push(p);
  }
  if(duty.length)keep(code,duty);
 }
 for(const [key,c] of fixes){
  const held=days.get(key),corrected={by:c.by,reason:c.reason};
  if(c.absent){days.delete(key);continue;}
  if(c.inTime){days.set(key,{caliberCode:c.caliberCode,date:c.date,inTime:c.inTime,outTime:c.outTime,site:c.site||held?.site||'',corrected});continue;}
  days.set(key,{caliberCode:c.caliberCode,date:c.date,inTime:held?.inTime||'',outTime:held?.outTime||'',site:held?.site||c.site,corrected,presentByHr:true});
 }
 return [...days.values()].sort((a,b)=>(a.caliberCode+a.date).localeCompare(b.caliberCode+b.date));
}

test('the address answers Pulse-II again: GET with its key header and the two dates, nothing else',async()=>{
 let got;
 const server=createApi({query:async()=>({}),service:{misBiometricPunches:async(key,range)=>{got=[key,range];return {sites:[],punches:[],corrections:[]};}}}).listen(0);
 try{
  const url=`http://127.0.0.1:${server.address().port}/api/integrations/mis/biometric-punches?from=2026-11-01&to=2026-11-04`;
  const ok=await fetch(url,{headers:{'X-MIS-Sync-Key':KEY}});
  assert.equal(ok.status,200);
  assert.deepEqual(await ok.json(),{sites:[],punches:[],corrections:[]});
  assert.deepEqual(got,[KEY,{from:'2026-11-01',to:'2026-11-04'}]);
  const post=await fetch(url,{method:'POST',headers:{'X-MIS-Sync-Key':KEY,'Content-Type':'application/json'},body:'{}'});
  assert.equal(post.status,405);assert.equal(post.headers.get('allow'),'GET');
 }finally{server.close();}
});

test('the locked Final Attendance is exposed separately with Final Report status codes',async()=>{
 const pool=fakePool({finals:[
  {employee_code:'CMPL3417',day:'2026-11-08',status:'P*',site:'Sasti OC',site_code:'SASTI'},
  {employee_code:'CMPL3417',day:'2026-11-09',status:'MP',site:'Sasti OC',site_code:'SASTI'},
  {employee_code:'CMPL3418',day:'2026-11-09',status:'HD',site:'Sasti OC',site_code:'SASTI'}]});
 const answer=await feed(pool).misFinalAttendance(KEY,{from:'2026-11-08',to:'2026-11-09'});
 assert.deepEqual(answer.attendance,[
  {employeeCode:'CMPL3417',date:'2026-11-08',status:'P',site:'Sasti OC'},
  {employeeCode:'CMPL3417',date:'2026-11-09',status:'A',site:'Sasti OC'},
  {employeeCode:'CMPL3418',date:'2026-11-09',status:'HD',site:'Sasti OC'}]);
});

test('the Final Attendance address accepts only GET and passes the signed range',async()=>{
 let got;
 const server=createApi({query:async()=>({}),service:{misFinalAttendance:async(key,range)=>{got=[key,range];return {attendance:[]};}}}).listen(0);
 try{
  const url=`http://127.0.0.1:${server.address().port}/api/integrations/mis/final-attendance?from=2026-11-01&to=2026-11-04`;
  assert.deepEqual(await (await fetch(url,{headers:{'X-MIS-Sync-Key':KEY}})).json(),{attendance:[]});
  assert.deepEqual(got,[KEY,{from:'2026-11-01',to:'2026-11-04'}]);
  const post=await fetch(url,{method:'POST'});assert.equal(post.status,405);assert.equal(post.headers.get('allow'),'GET');
 }finally{server.close();}
});

test('only Pulse-II\'s key reads: a wrong key is refused, a server without the key says so',async()=>{
 const pool=fakePool({punches:[punch(SASTI,'17817','2026-11-03 08:00:00','0'),punch(SASTI,'17817','2026-11-03 20:00:00','1')]});
 await assert.rejects(feed(pool).misBiometricPunches(KEY+'x',{from:'2026-11-03',to:'2026-11-03'}),e=>e.status===401);
 await assert.rejects(feed(pool).misBiometricPunches(undefined,{from:'2026-11-03',to:'2026-11-03'}),e=>e.status===401);
 await assert.rejects(feed(pool,{syncKey:''}).misBiometricPunches(KEY,{from:'2026-11-03',to:'2026-11-03'}),e=>e.status===503);
 const refused=fakePool();
 await assert.rejects(feed(refused).misBiometricPunches('wrong'.repeat(8),{from:'2026-11-03',to:'2026-11-03'}),e=>e.status===401);
 assert.equal(refused.asked.length,0,'nothing is read for a wrong key');
 const answer=await ask(pool,'2026-11-03','2026-11-03');
 assert.deepEqual(Object.keys(answer),['generatedAt','from','to','source','sites','punches','corrections','leftOut']);
 assert.deepEqual([answer.from,answer.to,answer.source],['2026-11-03','2026-11-03','dat']);
 assert.deepEqual(answer.sites,['Sasti OC']);
 assert.deepEqual(answer.punches,[['CMLL17817','17817','2026-11-03 08:00',0,'0'],['CMLL17817','17817','2026-11-03 20:00',0,'1']]);
 assert.deepEqual(answer.corrections,[]);
});

test('the date range is checked, and only the days asked for are sent',async()=>{
 assert.deepEqual(readPunchRange({from:'2026-11-01',to:'2026-11-30'}),{from:'2026-11-01',to:'2026-11-30'});
 for(const bad of [{},{from:'2026-11-05',to:'2026-11-01'},{from:'2026-11-01',to:'2026-12-02'},{from:'01-11-2026',to:'2026-11-02'},{from:'2026-02-30',to:'2026-03-01'}])
  assert.throws(()=>readPunchRange(bad),e=>e.status===400&&/date|days/.test(e.message));
 assert.equal(MIS_PUNCH_MAX_DAYS,31);
 const pool=fakePool({punches:[
  punch(SASTI,'17817','2026-11-02 08:00:00','0'),punch(SASTI,'17817','2026-11-02 20:00:00','1'),
  punch(SASTI,'17817','2026-11-03 08:00:00','0'),punch(SASTI,'17817','2026-11-03 20:00:00','1'),
  punch(SASTI,'17817','2026-11-04 08:00:00','0'),punch(SASTI,'17817','2026-11-04 20:00:00','1'),
  punch(SASTI,'17817','2026-11-05 08:00:00','0'),punch(SASTI,'17817','2026-11-05 20:00:00','1')]});
 const answer=await ask(pool,'2026-11-03','2026-11-04');
 assert.deepEqual(answer.punches.map(p=>p[2]),['2026-11-03 08:00','2026-11-03 20:00','2026-11-04 08:00','2026-11-04 20:00']);
 // Read with the site's own index: the machines first, then their punches, two days either side of the dates for pairing.
 assert.deepEqual(pool.asked.filter(a=>a.sql===MIS_DAT_PUNCHES_SQL).map(a=>a.params),[[[`${SASTI.id}:1`],'2026-11-01','2026-11-05'],[[`${SASTI.id}:1`],'2026-11-06','2026-11-06']]);
 await assert.rejects(ask(fakePool(),'2026-11-01','2026-12-05'),e=>e.status===400);
});

// Live, 29 Nov 2026, minutes after the release: Pulse-II's day-by-day asks worked, but its roster's whole month got
// "500: Unable to complete the request". HR Pulse's database pool ends a statement after 5 seconds, and one statement
// for a month of every site's punches ran past it.
test('a month of every site is read in pieces of a few days, never in one statement',async()=>{
 const punches=[];
 for(let d='2026-11-01';d<='2026-11-30';d=day(d,1))punches.push(punch(SASTI,'17817',d+' 08:00:00','0'),punch(SASTI,'17817',d+' 20:00:00','1'));
 const pool=fakePool({punches});
 const answer=await ask(pool,'2026-10-31','2026-11-29');
 assert.equal(answer.punches.length,58,'29 duties of 1 to 29 Nov');
 assert.deepEqual(pool.asked.filter(a=>a.sql===MIS_DAT_PUNCHES_SQL).map(a=>a.params.slice(1)),
  [['2026-10-29','2026-11-02'],['2026-11-03','2026-11-07'],['2026-11-08','2026-11-12'],['2026-11-13','2026-11-17'],['2026-11-18','2026-11-22'],['2026-11-23','2026-11-27'],['2026-11-28','2026-12-01']]);
 assert.equal(MIS_PUNCH_READ_DAYS,5);
 assert.match(MIS_DAT_PUNCHES_SQL,/device_serial=ANY\(\$1::text\[\]\) AND punched_at>=\$2::date AND punched_at<\$3::date\+1/);
 // A statement that is still ended is said as "try again in a moment" (503), not as a fault of the request.
 await assert.rejects(ask(fakePool({punches,limitDays:2}),'2026-11-03','2026-11-04'),e=>e.status===503&&/busy/.test(e.message));
});

test('a night duty across two dates is one day on the date of its In',async()=>{
 const pool=fakePool({punches:[punch(SASTI,'17817','2026-11-01 20:01:37','0'),punch(SASTI,'17817','2026-11-02 08:03:10','1')]});
 const answer=await ask(pool,'2026-11-01','2026-11-02');
 assert.deepEqual(answer.punches,[['CMLL17817','17817','2026-11-01 20:01',0,'0'],['CMLL17817','17817','2026-11-02 08:03',0,'1']]);
 assert.deepEqual(pulseReads(answer),[{caliberCode:'17817',date:'2026-11-01',inTime:'20:01',outTime:'08:03',site:'Sasti OC'}]);
 // Asked for the last date alone, the duty is sent whole: its Out is the morning after.
 assert.deepEqual(pulseReads(await ask(pool,'2026-11-01','2026-11-01')),[{caliberCode:'17817',date:'2026-11-01',inTime:'20:01',outTime:'08:03',site:'Sasti OC'}]);
 // Asked from the morning after, that Out is sent, as it always was: Pulse-II asks from the day before the dates it
 // wants, pairs the night and leaves that first day out (caliber-mis server/services/hr-machine-punches.mjs).
 assert.deepEqual((await ask(pool,'2026-11-02','2026-11-02')).punches,[['CMLL17817','17817','2026-11-02 08:03',0,'1']]);
});

test('a month of 31 dates is read by Pulse-II in two parts, the day before apart: together they still pair that night',async()=>{
 // C shift on 30 Nov (22:00 to 06:00), then B shift on 1 Dec (14:00 to 22:00).
 const pool=fakePool({punches:[punch(SASTI,'17817','2026-11-30 22:00:00','0'),punch(SASTI,'17817','2026-12-01 06:00:00','1'),punch(SASTI,'17817','2026-12-01 14:00:00','0'),punch(SASTI,'17817','2026-12-01 22:00:00','1')]});
 const main=await ask(pool,'2026-12-01','2026-12-31'),before=await ask(pool,'2026-11-30','2026-11-30');
 assert.deepEqual(main.punches.map(p=>[p[2],p[4]]),[['2026-12-01 06:00','1'],['2026-12-01 14:00','0'],['2026-12-01 22:00','1']]);
 // Of the day before Pulse-II keeps what is stamped before the first date (joinPunchAnswers there).
 const joined={sites:main.sites,punches:[...main.punches,...before.punches.filter(p=>p[2]<'2026-12-01')],corrections:[...main.corrections,...before.corrections.filter(c=>c[1]<'2026-12-01')]};
 assert.deepEqual(pulseReads(joined).map(d=>[d.date,d.inTime,d.outTime]),[['2026-11-30','22:00','06:00'],['2026-12-01','14:00','22:00']]);
 // Both parts must make the same of the day before, though each holds other punches: an In with no Out on 30 Nov
 // after the night of 29 Nov. The part of 30 Nov alone sends that In; the month part knows it and keeps 1 Dec's duty apart.
 const mixed=fakePool({punches:[punch(SASTI,'17817','2026-11-29 22:00:00','0'),punch(SASTI,'17817','2026-11-30 06:07:00','1'),punch(SASTI,'17817','2026-11-30 19:57:00','0'),
  punch(SASTI,'17817','2026-12-01 06:00:00','0'),punch(SASTI,'17817','2026-12-01 14:08:00','1')]});
 const month=await ask(mixed,'2026-12-01','2026-12-31'),dayBefore=await ask(mixed,'2026-11-30','2026-11-30');
 assert.deepEqual(dayBefore.punches.map(p=>[p[2],p[4]]),[['2026-11-30 06:07','1'],['2026-11-30 19:57','0']]);
 assert.deepEqual([month.punches,month.corrections],[[],[[0,'2026-12-01','CMLL17817','','06:00','14:08',OWN_DUTY_REASON,RULE_BY]]]);
 assert.deepEqual(pulseReads({sites:month.sites,punches:[...month.punches,...dayBefore.punches.filter(p=>p[2]<'2026-12-01')],corrections:month.corrections}).map(d=>[d.date,d.inTime,d.outTime]),
  [['2026-11-30','19:57','06:07'],['2026-12-01','06:00','14:08']]);
 // A duty of more than 16 hours the day before goes as its In and Out in that part: the duty that follows it on the
 // first date within three hours is sent the same way here, or Pulse-II would leave it out as part of that night.
 const long=fakePool({punches:[punch(SASTI,'17817','2026-11-30 06:00:00','0'),punch(SASTI,'17817','2026-12-01 05:00:00','1'),punch(SASTI,'17817','2026-12-01 07:00:00','0'),punch(SASTI,'17817','2026-12-01 15:00:00','1')]});
 const first=await ask(long,'2026-12-01','2026-12-31'),eve=await ask(long,'2026-11-30','2026-11-30');
 assert.deepEqual(eve.corrections,[[0,'2026-11-30','CMLL17817','','06:00','05:00',LONG_DUTY_REASON,RULE_BY]]);
 assert.deepEqual(first.corrections,[[0,'2026-12-01','CMLL17817','','07:00','15:00',OWN_DUTY_REASON,RULE_BY]]);
 assert.deepEqual(pulseReads({sites:first.sites,punches:[...first.punches,...eve.punches.filter(p=>p[2]<'2026-12-01')],corrections:[...first.corrections,...eve.corrections]}).map(d=>[d.date,d.inTime,d.outTime]),
  [['2026-11-30','06:00','05:00'],['2026-12-01','07:00','15:00']]);
});

test('first In and last Out: a double press, a wrong key and the 4 / 5 keys do not change the duty',()=>{
 const at=(time,key)=>({at:'2026-11-03 '+time,key});
 // In, In again, a wrong Out three minutes later, the real Out: 08:00 → 20:04.
 assert.deepEqual(personFeed({punches:[at('08:00:05','0'),at('08:00:50','0'),at('08:03:00','1'),at('20:04:59','5')],wh:12,from:'2026-11-03',to:'2026-11-03'}),
  {punches:[{at:'2026-11-03 08:00',type:'0'},{at:'2026-11-03 20:04',type:'1'}],pins:[]});
 // The Out key at both ends (Rule 5d): the first punch is the In.
 assert.deepEqual(personFeed({punches:[at('08:00:00','1'),at('20:00:00','1')],wh:12,from:'2026-11-03',to:'2026-11-03'}).punches,
  [{at:'2026-11-03 08:00',type:'0'},{at:'2026-11-03 20:00',type:'1'}]);
 // Key 4 is an In and key 5 an Out for HR; Pulse-II only knows 0 and 1.
 assert.deepEqual(personFeed({punches:[at('08:00:00','4'),at('20:00:00','5')],wh:12,from:'2026-11-03',to:'2026-11-03'}).punches,
  [{at:'2026-11-03 08:00',type:'0'},{at:'2026-11-03 20:00',type:'1'}]);
});

test('a miss punch is sent as its one punch, also when the key was pressed twice',async()=>{
 const pool=fakePool({punches:[punch(SASTI,'17817','2026-11-03 08:10:00','0'),punch(SASTI,'17817','2026-11-03 08:20:00','0'),punch(SASTI,'17817','2026-11-04 19:55:00','1')]});
 const answer=await ask(pool,'2026-11-03','2026-11-04');
 assert.deepEqual(answer.punches,[['CMLL17817','17817','2026-11-03 08:10',0,'0'],['CMLL17817','17817','2026-11-04 19:55',0,'1']]);
 assert.deepEqual(pulseReads(answer).map(d=>[d.date,d.inTime,d.outTime]),[['2026-11-03','08:10',''],['2026-11-04','','19:55']]);
});

test('two miss punches on neighbouring dates stay two miss punches before 1 Nov 2026: Pulse-II is not given a pair it would join',()=>{
 // Three Outs and no In, more than 24 hours from the first to the last: a miss punch on each date for HR.
 const outs=[{at:'2026-10-02 19:43:00',key:'1'},{at:'2026-10-03 08:09:00',key:'1'},{at:'2026-10-03 19:57:00',key:'1'}];
 const made=personFeed({punches:outs,wh:12,from:'2026-10-02',to:'2026-10-03'});
 // 08:09 is within 16 hours of 19:43, so Pulse-II would read the two as a night duty: the later Out of 3 Oct is sent.
 assert.deepEqual(made,{punches:[{at:'2026-10-02 19:43',type:'1'},{at:'2026-10-03 19:57',type:'1'}],pins:[]});
 assert.deepEqual(pulseReads({sites:['Sasti OC'],punches:made.punches.map(p=>['CMLL17817','17817',p.at,0,p.type]),corrections:[]}).map(d=>[d.date,d.inTime,d.outTime]),
  [['2026-10-02','','19:43'],['2026-10-03','','19:57']]);
 // With no other punch on the date, the one that would be joined is not sent: 2 Oct stays a miss punch for HR to decide.
 assert.deepEqual(personFeed({punches:[...outs.slice(0,2),{at:'2026-10-04 19:57:00',key:'1'}],wh:12,from:'2026-10-02',to:'2026-10-03'}).punches,[{at:'2026-10-02 19:43',type:'1'}]);
});

test('Rule 11 (owner, 5 Dec 2026): from 1 Nov Pulse-II gets the first punch → the last punch of the day as In and Out',()=>{
 // 3 Nov 08:09 and 07:57 PM, both pressed Out: the first and last punch of the date, sent as In and Out.
 const outs=[{at:'2026-11-02 19:43:00',key:'1'},{at:'2026-11-03 08:09:00',key:'1'},{at:'2026-11-03 19:57:00',key:'1'}];
 const made=personFeed({punches:outs,wh:12,from:'2026-11-02',to:'2026-11-03'});
 assert.deepEqual(made,{punches:[{at:'2026-11-02 19:43',type:'1'},{at:'2026-11-03 08:09',type:'0'},{at:'2026-11-03 19:57',type:'1'}],pins:[]});
 assert.deepEqual(pulseReads({sites:['Sasti OC'],punches:made.punches.map(p=>['CMLL17817','17817',p.at,0,p.type]),corrections:[]}).map(d=>[d.date,d.inTime,d.outTime]),
  [['2026-11-02','','19:43'],['2026-11-03','08:09','19:57']]);
 // A date with one punch is unchanged: 3 Nov 08:09 alone would be joined to 2 Nov by Pulse-II and is not sent.
 assert.deepEqual(personFeed({punches:[...outs.slice(0,2),{at:'2026-11-04 19:57:00',key:'1'}],wh:12,from:'2026-11-02',to:'2026-11-03'}).punches,[{at:'2026-11-02 19:43',type:'1'}]);
 // The owner's Excel: Shyam 10 AM In, 1 PM out for work, 3 PM back, 8 PM Out → Pulse-II gets 10:00 → 20:00 only.
 const shyam=[{at:'2026-11-05 10:00:00',key:'0'},{at:'2026-11-05 13:00:00',key:'1'},{at:'2026-11-05 15:00:00',key:'0'},{at:'2026-11-05 20:00:00',key:'1'}];
 assert.deepEqual(personFeed({punches:shyam,wh:9,from:'2026-11-05',to:'2026-11-05'}).punches,[{at:'2026-11-05 10:00',type:'0'},{at:'2026-11-05 20:00',type:'1'}]);
 // CMLL18165, 2 Nov 2026: 07:11 pressed Out on arrival, 13:20 In, 19:14 Out → 07:11 → 19:14 (it was 13:20 → 19:14).
 const live=[{at:'2026-11-02 07:11:00',key:'1'},{at:'2026-11-02 13:20:00',key:'0'},{at:'2026-11-02 19:14:00',key:'1'}];
 assert.deepEqual(personFeed({punches:live,wh:12,from:'2026-11-02',to:'2026-11-02'}).punches,[{at:'2026-11-02 07:11',type:'0'},{at:'2026-11-02 19:14',type:'1'}]);
});

test('a day HR corrected to P in Rectification goes along and stands as present',async()=>{
 const pool=fakePool({punches:[punch(SASTI,'17817','2026-11-03 08:10:00','0')],
  corrections:[{site_id:SASTI.id,site:'Sasti OC',biometric_id:'17817',day:'2026-11-03',remark:'Forgot to punch out',edited_by:'site.hr'},
   {site_id:SASTI.id,site:'Sasti OC',biometric_id:'17817',day:'2026-11-09',remark:'Outside the dates',edited_by:'site.hr'}]});
 const answer=await ask(pool,'2026-11-03','2026-11-03');
 assert.deepEqual(answer.corrections,[[0,'2026-11-03','CMLL17817','P','','','Forgot to punch out','site.hr']]);
 assert.deepEqual(pool.asked.find(a=>a.sql===MIS_DAT_CORRECTIONS_SQL).params,['2026-11-02','2026-11-03'],'with the day before, which is not sent');
 assert.match(MIS_DAT_CORRECTIONS_SQL,/FROM hr_dat_corrections c[\s\S]*c\.day BETWEEN \$1::date AND \$2::date/);
 assert.deepEqual(pulseReads(answer),[{caliberCode:'17817',date:'2026-11-03',inTime:'08:10',outTime:'',site:'Sasti OC',corrected:{by:'site.hr',reason:'Forgot to punch out'},presentByHr:true}]);
});

test('a corrected day with a short duty is sent as present without its punches, so the hours cannot make it a half day',async()=>{
 const pool=fakePool({punches:[punch(SASTI,'17817','2026-11-03 08:00:00','0'),punch(SASTI,'17817','2026-11-03 12:00:00','1'),punch(SASTI,'17817','2026-11-03 23:30:00','0')],
  corrections:[{site_id:SASTI.id,site:'Sasti OC',biometric_id:'17817',day:'2026-11-03',remark:'Second Out not taken by the machine',edited_by:'site.hr'}]});
 const answer=await ask(pool,'2026-11-03','2026-11-03');
 assert.deepEqual(answer.punches,[]);
 assert.deepEqual(pulseReads(answer).map(d=>[d.date,d.inTime,d.outTime,d.presentByHr]),[['2026-11-03','','',true]]);
});

// Owner, 29 Nov 2026: a half day, a device outage and "working hours missing" can be made P too, with the Directors' OTP.
test('a device-outage day HR made P is sent as present, though the person has no punch near it',async()=>{
 // The machine was down on 10 Nov; the person's last punches are of 3 Nov, outside what is read for 10 Nov.
 const pool=fakePool({punches:[punch(SASTI,'17817','2026-11-03 08:00:00','0'),punch(SASTI,'17817','2026-11-03 20:00:00','1')],
  corrections:[{site_id:SASTI.id,site:'Sasti OC',biometric_id:'17817',day:'2026-11-10',remark:'Machine down, register signed',edited_by:"office.hr (Directors' OTP)"}]});
 const answer=await ask(pool,'2026-11-10','2026-11-10');
 assert.deepEqual([answer.sites,answer.punches],[['Sasti OC'],[]]);
 assert.deepEqual(answer.corrections,[[0,'2026-11-10','CMLL17817','P','','','Machine down, register signed',"office.hr (Directors' OTP)"]]);
 assert.deepEqual(pulseReads(answer).map(d=>[d.caliberCode,d.date,d.presentByHr,d.site]),[['17817','2026-11-10',true,'Sasti OC']]);
});

test('Biometric Exception Master: a listed day is present with no punch asked, except on HR\'s holiday or leave',async()=>{
 const pool=fakePool({punches:[
   punch(SASTI,'2050','2026-11-01 09:00:00','0'),punch(SASTI,'2050','2026-11-01 18:00:00','1'),   // before the entry starts: as for everybody
   punch(SASTI,'2050','2026-11-02 09:00:00','0'),punch(SASTI,'2050','2026-11-02 13:00:00','1'),   // listed: four hours are still a present day
   punch(SASTI,'2050','2026-11-04 09:00:00','0'),punch(SASTI,'2050','2026-11-04 18:00:00','1')],  // on leave in HR Pulse, yet punched
  exceptions:[{number:'2050',employee_id:'CMLL2050',site_id:SASTI.id,site:'Sasti OC',from_date:'2026-11-02',to_date:'',added_by:'hr.head'},
   {number:'4100',employee_id:'CMPL4100',site_id:SASTI.id,site:'Sasti OC',from_date:'2026-11-03',to_date:'2026-11-03',added_by:'hr.head'}]});
 const asked=[];
 const calendar=async(db,codes,from,to,today)=>{asked.push([codes,from,to,today]);return {rows:[{code:'CMLL2050',days:[{date:'2026-11-04',calendar:'L'},{date:'2026-11-03',calendar:''}]}]};};
 const answer=await ask(pool,'2026-11-01','2026-11-04',{calendar});
 assert.deepEqual(asked,[[['CMLL2050','CMPL4100'],'2026-10-31','2026-11-04','2026-11-29']]);
 assert.deepEqual(answer.punches.map(p=>p[2]),['2026-11-01 09:00','2026-11-01 18:00','2026-11-04 09:00','2026-11-04 18:00']);
 assert.deepEqual(answer.corrections,[
  [0,'2026-11-02','CMLL2050','P','','',EXCEPTION_REASON,'hr.head'],
  [0,'2026-11-03','CMLL2050','P','','',EXCEPTION_REASON,'hr.head'],
  [0,'2026-11-03','CMPL4100','P','','',EXCEPTION_REASON,'hr.head']]);
 assert.deepEqual(pulseReads(answer).map(d=>[d.caliberCode,d.date,d.inTime,d.outTime,Boolean(d.presentByHr)]),[
  ['2050','2026-11-01','09:00','18:00',false],['2050','2026-11-02','','',true],['2050','2026-11-03','','',true],['2050','2026-11-04','09:00','18:00',false],
  ['4100','2026-11-03','','',true]]);
 // A day that has not come yet is never marked present.
 const early=await ask(pool,'2026-11-01','2026-11-04',{today:()=>'2026-11-02',calendar:async()=>({rows:[]})});
 assert.deepEqual(early.corrections.map(c=>[c[1],c[2]]),[['2026-11-02','CMLL2050']]);
});

test('NCL machines hold the A-Form No.: the Employee ID is sent, and an ID Employee Master cannot name is left out',async()=>{
 const pool=fakePool({machines:[machine(SASTI),machine(JAYANT)],punches:[
  punch(JAYANT,'AF019','2026-11-03 06:00:00','0'),punch(JAYANT,'AF019','2026-11-03 14:02:00','1'),
  punch(JAYANT,'555','2026-11-03 06:01:00','0'),punch(JAYANT,'555','2026-11-03 14:00:00','1'),
  punch(SASTI,'90121','2026-11-03 06:05:00','0'),punch(SASTI,'90121','2026-11-03 14:05:00','1')]});
 const answer=await ask(pool,'2026-11-03','2026-11-03');
 assert.deepEqual(answer.sites,['Jayant OC','Sasti OC']);
 // 555 at Jayant is an A-Form No. nobody holds: sent as it is, Pulse-II would read it as CMLL555, another person.
 assert.deepEqual(answer.punches,[['CMLL9019','AF019','2026-11-03 06:00',0,'0'],['','90121','2026-11-03 06:05',1,'0'],['CMLL9019','AF019','2026-11-03 14:02',0,'1'],['','90121','2026-11-03 14:05',1,'1']]);
 assert.deepEqual(answer.leftOut,[{site:'Jayant OC',ids:1,punches:2}]);
 // Jayant's IDs are looked up among Jayant's own Employee Master lines.
 const lookups=pool.asked.filter(a=>/FROM unnest\(\$1::text\[\]\) AS x\(id\)/.test(a.sql));
 assert.deepEqual(lookups.map(a=>[a.params[0],a.params.length===3?a.params[1]:'']).sort((a,b)=>a[1].localeCompare(b[1])),[[['90121'],''],[['AF019','555'],JAYANT.id]]);
});

test('an In → Out of more than 16 hours is one duty for HR: sent as that In and Out, since Pulse-II pairs up to 16 hours',async()=>{
 const pool=fakePool({punches:[punch(SASTI,'17817','2026-11-03 06:00:00','0'),punch(SASTI,'17817','2026-11-03 23:30:00','1')]});
 const answer=await ask(pool,'2026-11-03','2026-11-03');
 assert.deepEqual(answer.punches,[]);
 assert.deepEqual(answer.corrections,[[0,'2026-11-03','CMLL17817','','06:00','23:30',LONG_DUTY_REASON,RULE_BY]]);
 assert.deepEqual(pulseReads(answer).map(d=>[d.date,d.inTime,d.outTime]),[['2026-11-03','06:00','23:30']]);
});

test('a duty that Pulse-II would join to the punch before it is sent as its own In and Out',async()=>{
 // An In with no Out on the evening of 1 Nov, then a full duty on 2 Nov: a miss punch and a present day for HR.
 const pool=fakePool({punches:[punch(SASTI,'17817','2026-11-01 20:00:00','0'),punch(SASTI,'17817','2026-11-02 08:00:00','0'),punch(SASTI,'17817','2026-11-02 20:00:00','1')]});
 const answer=await ask(pool,'2026-11-01','2026-11-02');
 assert.deepEqual(answer.punches,[['CMLL17817','17817','2026-11-01 20:00',0,'0']]);
 assert.deepEqual(answer.corrections,[[0,'2026-11-02','CMLL17817','','08:00','20:00',OWN_DUTY_REASON,RULE_BY]]);
 assert.deepEqual(pulseReads(answer).map(d=>[d.date,d.inTime,d.outTime]),[['2026-11-01','20:00',''],['2026-11-02','08:00','20:00']]);
 // A duty that begins within three hours of the Out of a duty of more than 16 hours is kept as well.
 const after=personFeed({punches:[{at:'2026-11-03 06:00:00',key:'0'},{at:'2026-11-04 05:00:00',key:'1'},{at:'2026-11-04 07:00:00',key:'0'},{at:'2026-11-04 15:00:00',key:'1'}],wh:8,from:'2026-11-03',to:'2026-11-04'});
 assert.deepEqual(after,{punches:[],pins:[{date:'2026-11-03',inTime:'06:00',outTime:'05:00',reason:LONG_DUTY_REASON},{date:'2026-11-04',inTime:'07:00',outTime:'15:00',reason:OWN_DUTY_REASON}]});
});

test('the read is kept light: one read for the same dates within a minute, a refusal when the dates hold too many punches',async()=>{
 const rows=[punch(SASTI,'17817','2026-11-03 08:00:00','0'),punch(SASTI,'17817','2026-11-03 20:00:00','1'),punch(SASTI,'2050','2026-11-03 09:00:00','0')];
 let clock=1_000_000;
 const pool=fakePool({punches:rows}),api=feed(pool,{now:()=>clock});
 const reads=()=>pool.asked.filter(a=>a.sql===MIS_DAT_MACHINES_SQL).length;   // asked once in every read
 const [one,two]=await Promise.all([api.misBiometricPunches(KEY,{from:'2026-11-03',to:'2026-11-03'}),api.misBiometricPunches(KEY,{from:'2026-11-03',to:'2026-11-03'})]);
 assert.equal(reads(),1);assert.deepEqual(one,two);
 await api.misBiometricPunches(KEY,{from:'2026-11-02',to:'2026-11-03'});
 assert.equal(reads(),2,'other dates are read');
 clock+=61_000;
 await api.misBiometricPunches(KEY,{from:'2026-11-03',to:'2026-11-03'});
 assert.equal(reads(),3,'after a minute the dates are read again');
 await assert.rejects(ask(fakePool({punches:rows}),'2026-11-03','2026-11-03',{maxRows:2}),e=>e.status===413&&/fewer days/.test(e.message));
 // A read that failed is not kept: the next ask reads again.
 let fails=1;
 const shaky=fakePool({punches:rows}),real=shaky.query;
 shaky.query=async(sql,params)=>{if(sql===MIS_DAT_PUNCHES_SQL&&fails-->0)throw Error('database busy');return real(sql,params);};
 const again=feed(shaky);
 await assert.rejects(again.misBiometricPunches(KEY,{from:'2026-11-03',to:'2026-11-03'}),/database busy/);
 assert.equal((await again.misBiometricPunches(KEY,{from:'2026-11-03',to:'2026-11-03'})).punches.length,3);
});

test('a site is named as the Employee Master copy names it, which Pulse-II knows, whatever Site Master calls it',async()=>{
 // Site Master holds "Gauri Pauni OC" and "Dhoptala OC"; Pulse-II knows the two mines as "… OB 2nd" / "… OC (2nd)".
 const GAURI={id:'44444444-4444-4444-8444-444444444444',name:'Gauri Pauni OC',code:'WCL-GAURI'},DHOPTALA={id:'33333333-3333-4333-8333-333333333333',name:'Dhoptala OC',code:'WCL-DHOPTALA'};
 const OFFICE={id:'55555555-5555-4555-8555-555555555555',name:'HO',code:'CMLL-HO'};
 const pool=fakePool({machines:[machine(GAURI),machine(DHOPTALA),machine(OFFICE)],punches:[
   punch(GAURI,'17817','2026-11-03 08:00:00','0'),punch(GAURI,'17817','2026-11-03 20:00:00','1'),
   punch(DHOPTALA,'2050','2026-11-03 09:00:00','0'),punch(OFFICE,'2050','2026-11-04 09:00:00','0')],
  corrections:[{site_id:OFFICE.id,site:'HO',site_code:'CMLL-HO',biometric_id:'2050',day:'2026-11-04',remark:'Forgot to punch out',edited_by:'office.hr'}],
  exceptions:[{number:'4100',employee_id:'CMLL4100',site:'Gauri Pauni OC',site_code:'WCL-GAURI',from_date:'2026-11-03',to_date:'2026-11-03',added_by:'hr.head'}]});
 const answer=await ask(pool,'2026-11-03','2026-11-04');
 assert.deepEqual(answer.sites,['Gauri Pauni OB 2nd','Dhoptala OB 2nd','HO']);
 assert.deepEqual(answer.punches.map(p=>[p[1],p[2],p[3]]),[['17817','2026-11-03 08:00',0],['2050','2026-11-03 09:00',1],['17817','2026-11-03 20:00',0],['2050','2026-11-04 09:00',2]]);
 assert.deepEqual(answer.corrections.map(c=>[c[0],c[1],c[2]]),[[0,'2026-11-03','CMLL4100'],[2,'2026-11-04','CMLL2050']]);
 for(const sql of [MIS_DAT_MACHINES_SQL,MIS_DAT_CORRECTIONS_SQL,MIS_DAT_EXCEPTIONS_SQL])assert.match(sql,/coalesce\(s\.code,''\) AS site_code/);
});

// Owner, 30 Nov 2026: Majri OC was locked in HR Pulse while Pulse-II still held 15 single punches "to decide", so
// Roster 2 could not be made final. A locked day HR Pulse keeps as MP or A is sent as A, and its punches are not.
test('a locked single punch or absent day goes as A with who locked it, and its punch is not sent',async()=>{
 const lock=(id,date,status,manual='A')=>({site_id:SASTI.id,person_key:id,day:date,status,manual_mark:manual,locked_by:'anoop'});
 const pool=fakePool({punches:[
   punch(SASTI,'17817','2026-11-03 08:10:00','0'),                                                   // single punch, locked MP
   punch(SASTI,'17817','2026-11-04 08:00:00','0'),punch(SASTI,'17817','2026-11-04 20:00:00','1'),    // a duty, locked P: as before
   punch(SASTI,'2050','2026-11-03 19:00:00','1'),                                                     // single punch, not locked: as before
  ],
  locked:[lock('17817','2026-11-03','MP'),lock('17817','2026-11-04','P','P'),lock('2050','2026-11-04','A'),lock('99','2026-11-03','MP')]});
 const answer=await ask(pool,'2026-11-03','2026-11-04');
 assert.deepEqual(answer.punches,[['CMLL2050','2050','2026-11-03 19:00',0,'1'],['CMLL17817','17817','2026-11-04 08:00',0,'0'],['CMLL17817','17817','2026-11-04 20:00',0,'1']]);
 assert.deepEqual(answer.corrections,[[0,'2026-11-03','CMLL17817','A','','',LOCKED_ABSENT_REASON+': single punch, manual A','anoop']],
  'an A with no punch of its date (2050 on 4 Nov, an ID with no punch) adds nothing: Pulse-II has no day there anyway');
 assert.deepEqual(pool.asked.find(a=>a.sql===MIS_DAT_LOCKED_ABSENT_SQL).params,['2026-11-03','2026-11-04']);
 assert.ok(MIS_DAT_LOCKED_ABSENT_SQL.includes('FROM hr_dat_final f JOIN hr_dat_locks l ON l.site_id=f.site_id AND l.day=f.day')&&MIS_DAT_LOCKED_ABSENT_SQL.includes("f.status IN ('MP','A')"));
 // What Pulse-II shows: no single punch left on 3 Nov for 17817 (absent), 4 Nov present, 2050's open single punch stays.
 assert.deepEqual(pulseReads(answer).map(d=>[d.caliberCode,d.date,d.inTime,d.outTime]),[['17817','2026-11-04','08:00','20:00'],['2050','2026-11-03','','19:00']]);
});

// Owner, 3 Dec 2026 (Majri OC, 13247): a day locked A that has a duty sends that duty's In and Out on its A, so that
// Pulse-II's Final Attendance Roster can count an OB staff member who worked more than 1 hour; its punches stay unsent.
test('a locked A with a duty carries the duty In and Out, a locked MP does not',async()=>{
 const lock=(id,date,status)=>({site_id:SASTI.id,person_key:id,day:date,status,manual_mark:'',locked_by:'anoop'});
 const pool=fakePool({punches:[
   punch(SASTI,'17817','2026-11-02 09:00:00','0'),punch(SASTI,'17817','2026-11-02 11:30:00','1'),
   punch(SASTI,'17817','2026-11-03 08:10:00','0')],
  locked:[lock('17817','2026-11-02','A'),lock('17817','2026-11-03','MP')]});
 const answer=await ask(pool,'2026-11-02','2026-11-03');
 assert.deepEqual(answer.punches,[]);
 assert.deepEqual(answer.corrections.map(c=>c.slice(1,6)),[['2026-11-02','CMLL17817','A','09:00','11:30'],['2026-11-03','CMLL17817','A','','']]);
});

test('a site with no DAT machine, or a database without the two lists, still answers',async()=>{
 const none=await ask(fakePool({machines:[]}),'2026-11-03','2026-11-03');
 assert.deepEqual([none.sites,none.punches,none.corrections,none.leftOut],[[],[],[],[]]);
 const pool=fakePool({punches:[punch(SASTI,'17817','2026-11-03 08:00:00','0'),punch(SASTI,'17817','2026-11-03 20:00:00','1')],missing:['hr_dat_corrections','hr_biometric_exceptions','hr_dat_final']});
 const answer=await ask(pool,'2026-11-03','2026-11-03');
 assert.equal(answer.punches.length,2);assert.deepEqual(answer.corrections,[]);
 assert.match(MIS_DAT_MACHINES_SQL,/FROM hr_dat_machines m[\s\S]*LEFT JOIN hr_records s ON s\.id=m\.site_id AND s\.kind='sites'/);
 assert.match(MIS_DAT_EXCEPTIONS_SQL,/FROM hr_biometric_exceptions x[\s\S]*x\.from_date<=\$2::date AND \(x\.to_date IS NULL OR x\.to_date>=\$1::date\)/);
});

test('final attendance goes to Pulse-II in its own marks: PL paid leave as L, unpaid L as LWP', async () => {
 const {misFinalStatus} = await import('./mis-biometric-punches.mjs');
 assert.deepEqual(['PL', 'L', 'CO', 'P*', 'MP', 'DO', 'HM', 'P', 'OD', 'VTC', 'PH', 'A'].map(misFinalStatus), ['L', 'LWP', 'CO', 'P', 'A', 'A', 'A', 'P', 'OD', 'VTC', 'PH', 'A']);
});

test('roster change with one 8 AM punch (16 Dec 2026): Pulse-II gets the night and the day, the punch as Out and as In',()=>{
 const punches=[{at:'2026-12-13 20:00:00',key:'0'},{at:'2026-12-14 08:00:00',key:'1'},{at:'2026-12-14 20:00:00',key:'0'},{at:'2026-12-15 08:00:00',key:'1'},{at:'2026-12-15 20:00:00',key:'1'}];
 const made=personFeed({punches,wh:12,from:'2026-12-14',to:'2026-12-15'});
 // The Out of the night before is sent with the first date, as for every night duty.
 assert.deepEqual(made.punches,[{at:'2026-12-14 08:00',type:'1'},{at:'2026-12-14 20:00',type:'0'},{at:'2026-12-15 08:00',type:'1'},{at:'2026-12-15 08:00',type:'0'},{at:'2026-12-15 20:00',type:'1'}]);
 assert.deepEqual(pulseReads({sites:['Sasti OC'],punches:made.punches.map(p=>['CMLL17817','17817',p.at,0,p.type]),corrections:[]}).map(d=>[d.date,d.inTime,d.outTime]),
  [['2026-12-14','20:00','08:00'],['2026-12-15','08:00','20:00']]);
});

/* Machine ID map (owner, 16 Dec 2026, Majri OB): an A-Form No. on a WCL site's machine (2329) is read as the Employee ID
   2329 (another person); mapped, Pulse-II gets the new Employee ID, at that site only. */
const MAPPED={site_id:SASTI.id,match_key:'2329',employee_id:'e-CMLL16979',code:'CMLL16979',name:'ARSH SIDDIQI',designation:'AUTO ELECTRICIAN HELPER',department:'Maintenance',working_hours:'12'};
test('a mapped machine ID is sent as the new Employee ID; without the map it goes as the number it is',async()=>{
 const master={...MASTER,'2329':line('CMLL2329')};
 const punches=[punch(SASTI,'2329','2026-11-03 08:01:00','0'),punch(SASTI,'2329','2026-11-03 20:02:00','1')];
 const before=await ask(fakePool({punches,master}),'2026-11-03','2026-11-03');
 assert.deepEqual(before.punches.map(p=>p[0]),['CMLL2329','CMLL2329']);
 const after=await ask(fakePool({punches,master,maps:[MAPPED]}),'2026-11-03','2026-11-03');
 assert.deepEqual(after.punches.map(p=>[p[0],p[2]]),[['CMLL16979','2026-11-03 08:01'],['CMLL16979','2026-11-03 20:02']]);
 // Another site's map does not reach Sasti's machines.
 const elsewhere=await ask(fakePool({punches,master,maps:[{...MAPPED,site_id:JAYANT.id}]}),'2026-11-03','2026-11-03');
 assert.deepEqual(elsewhere.punches.map(p=>p[0]),['CMLL2329','CMLL2329']);
});
test('the old machine ID and the new one of the same person are one person in the feed',async()=>{
 const master={...MASTER,'16979':line('CMLL16979')};
 const punches=[punch(SASTI,'2329','2026-11-03 08:01:00','0'),punch(SASTI,'16979','2026-11-03 20:02:00','1')];
 const answer=await ask(fakePool({punches,master,maps:[{...MAPPED,employee_id:'e-CMLL16979'}]}),'2026-11-03','2026-11-03');
 assert.deepEqual(pulseReads(answer).map(d=>[d.code||d.employeeCode,d.date,d.inTime,d.outTime]).filter(d=>d[1]==='2026-11-03').map(d=>d.slice(1)),[['2026-11-03','08:01','20:02']]);
});
